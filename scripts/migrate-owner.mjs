/**
 * Migração de dono (userId) — FinManager
 *
 * Atribui o campo `userId` aos documentos antigos (sem dono) das coleções
 * transactions, products, customers e categories, para a conta informada.
 *
 * Segurança:
 *  - Dry-run por padrão: só conta e mostra, não grava nada.
 *  - `--apply` exige `--backup <arquivo>` FORA do repositório; o backup
 *    JSON completo é gravado e conferido ANTES de qualquer escrita.
 *  - Idempotente: documentos que já têm userId são ignorados (os de outra
 *    conta são apenas reportados, nunca alterados).
 *  - `--check`: confere o resultado (zero documentos sem dono).
 *  - Nunca imprime o conteúdo da credencial.
 *
 * Uso:
 *   node scripts/migrate-owner.mjs --uid <UID_DA_CONTA>                (dry-run)
 *   node scripts/migrate-owner.mjs --uid <UID> --apply --backup D:/backups/finmanager-pre-dono.json
 *   node scripts/migrate-owner.mjs --uid <UID> --check
 *
 * Credencial: defina GOOGLE_APPLICATION_CREDENTIALS apontando para a chave
 * de conta de serviço (fora do repo) ou FIREBASE_SERVICE_ACCOUNT_PATH.
 * O UID pode vir de --uid ou da variável OWNER_UID.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const COLLECTIONS = ["transactions", "products", "customers", "categories"];
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { apply: false, check: false, uid: null, backup: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") args.apply = true;
    else if (a === "--check") args.check = true;
    else if (a === "--uid") args.uid = argv[++i];
    else if (a === "--backup") args.backup = argv[++i];
    else {
      console.error(`Argumento desconhecido: ${a}`);
      process.exit(1);
    }
  }
  args.uid = args.uid || process.env.OWNER_UID || null;
  return args;
}

function initAdmin() {
  if (getApps().length) return getFirestore();
  const credPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!credPath) {
    console.error(
      "Defina GOOGLE_APPLICATION_CREDENTIALS com o caminho da chave de conta de serviço (fora do repo)."
    );
    process.exit(1);
  }
  if (!existsSync(credPath)) {
    console.error(`Arquivo de credencial não encontrado: ${credPath}`);
    process.exit(1);
  }
  const serviceAccount = JSON.parse(readFileSync(credPath, "utf8"));
  initializeApp({ credential: cert(serviceAccount) });
  console.log(`Projeto: ${serviceAccount.project_id}`);
  return getFirestore();
}

async function scan(db, uid) {
  const report = {};
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    let semDono = 0;
    let doAlvo = 0;
    let deOutraConta = 0;
    const semDonoIds = [];
    snap.forEach((docSnap) => {
      const userId = docSnap.data().userId;
      if (!userId) {
        semDono++;
        semDonoIds.push(docSnap.id);
      } else if (userId === uid) doAlvo++;
      else deOutraConta++;
    });
    report[name] = { total: snap.size, semDono, doAlvo, deOutraConta, semDonoIds };
  }
  return report;
}

function printReport(report, title) {
  console.log(`\n${title}`);
  let totalSemDono = 0;
  for (const name of COLLECTIONS) {
    const r = report[name];
    totalSemDono += r.semDono;
    console.log(
      `  ${name.padEnd(14)} total=${r.total}  sem dono=${r.semDono}  da conta alvo=${r.doAlvo}  de outra conta=${r.deOutraConta}`
    );
  }
  console.log(`  Total sem dono: ${totalSemDono}`);
  return totalSemDono;
}

async function writeBackup(db, backupPath) {
  const resolved = resolve(backupPath);
  if (resolved === repoRoot || resolved.startsWith(repoRoot + sep)) {
    console.error(
      "O backup precisa ficar FORA do repositório. Escolha outro caminho (ex.: D:/backups/...)."
    );
    process.exit(1);
  }
  const data = { exportedAt: new Date().toISOString(), collections: {} };
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    data.collections[name] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }
  mkdirSync(dirname(resolved), { recursive: true });
  writeFileSync(resolved, JSON.stringify(data, null, 2), "utf8");
  // Confere que o arquivo foi gravado e é legível antes de escrever no banco.
  const check = JSON.parse(readFileSync(resolved, "utf8"));
  const total = COLLECTIONS.reduce(
    (sum, name) => sum + (check.collections[name]?.length ?? 0),
    0
  );
  console.log(`Backup gravado e conferido: ${resolved} (${total} documentos)`);
}

async function applyMigration(db, uid, report) {
  let updated = 0;
  for (const name of COLLECTIONS) {
    const ids = report[name].semDonoIds;
    for (let i = 0; i < ids.length; i += 400) {
      const batch = db.batch();
      for (const id of ids.slice(i, i + 400)) {
        batch.update(db.collection(name).doc(id), { userId: uid });
      }
      await batch.commit();
      updated += Math.min(400, ids.length - i);
    }
    if (ids.length) console.log(`  ${name}: ${ids.length} documento(s) atualizados`);
  }
  console.log(`Total atualizado: ${updated}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.uid) {
    console.error("Informe o UID da conta: --uid <UID> ou variável OWNER_UID.");
    console.error("O UID aparece no console do Firebase em Authentication → Users.");
    process.exit(1);
  }

  const db = initAdmin();
  const report = await scan(db, args.uid);

  if (args.check) {
    const restantes = printReport(report, "Conferência de donos:");
    if (restantes === 0) {
      console.log("\n✅ Nenhum documento sem dono. Migração completa.");
    } else {
      console.log("\n⚠️  Ainda há documentos sem dono. Rode a migração com --apply.");
      process.exitCode = 2;
    }
    return;
  }

  if (!args.apply) {
    const pendentes = printReport(report, "Dry-run (nada será gravado):");
    if (pendentes === 0) {
      console.log("\n✅ Nada a migrar: todos os documentos já têm dono.");
    } else {
      console.log(
        "\nPara aplicar: node scripts/migrate-owner.mjs --uid <UID> --apply --backup <caminho-fora-do-repo>"
      );
    }
    return;
  }

  if (!args.backup) {
    console.error("--apply exige --backup <arquivo> (fora do repositório).");
    process.exit(1);
  }

  printReport(report, "Antes da migração:");
  await writeBackup(db, args.backup);
  await applyMigration(db, args.uid, report);
  const after = await scan(db, args.uid);
  const restantes = printReport(after, "Depois da migração:");
  if (restantes === 0) {
    console.log("\n✅ Migração concluída. Agora publique as regras: firebase deploy --only firestore:rules,firestore:indexes");
  } else {
    console.log("\n⚠️  Restaram documentos sem dono; investigue antes de publicar as regras.");
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error("Erro na migração:", error.message);
  process.exit(1);
});
