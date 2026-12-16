/**
 * Migração para centavos — FinManager (Etapa 1B)
 *
 * Converte os documentos da conta (products e transactions) do formato
 * legado (dinheiro em reais com decimais) para centavos inteiros:
 *  - produtos: costPrice/salePrice/lastSalePrice -> *Cents;
 *  - transações: value/discount -> valueCents/discountCents, itens com
 *    unitPriceCents e snapshot de custo (estimado a partir do custo atual
 *    do produto nas vendas antigas), fiado com base + acréscimo de 10%
 *    conferidos, forma de pagamento padrão e datas civis (AAAA-MM-DD).
 *
 * Segurança (mesmo padrão da migração de dono da Etapa 1A):
 *  - Dry-run por padrão: conta e mostra o que mudaria, sem gravar nada.
 *    O dry-run lista valores que não são centavos exatos, fiados cujo
 *    total muda, snapshots de custo estimados e produtos não encontrados.
 *  - `--apply` exige `--backup <arquivo>` FORA do repositório; o backup
 *    JSON completo é gravado e conferido ANTES de qualquer escrita.
 *  - Idempotente: documentos já em centavos são ignorados.
 *  - `--check`: confere o formato (zero problemas = exit 0).
 *  - Só mexe nos documentos da conta informada (--uid); nunca imprime o
 *    conteúdo da credencial.
 *
 * Uso:
 *   node scripts/migrate-cents.mjs --uid <UID>                     (dry-run)
 *   node scripts/migrate-cents.mjs --uid <UID> --apply --backup D:/backups/finmanager-pre-centavos.json
 *   node scripts/migrate-cents.mjs --uid <UID> --check
 *
 * Credencial: --service-account <caminho>, ou as variáveis
 * GOOGLE_APPLICATION_CREDENTIALS / FIREBASE_SERVICE_ACCOUNT_PATH.
 * Para o emulador local: --emulator (sem credencial).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import {
  transformProduct,
  transformTransaction,
  checkProduct,
  checkTransaction,
} from "./cents-migration-core.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { apply: false, check: false, emulator: false, uid: null, backup: null, serviceAccount: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") args.apply = true;
    else if (a === "--check") args.check = true;
    else if (a === "--emulator") args.emulator = true;
    else if (a === "--uid") args.uid = argv[++i];
    else if (a === "--backup") args.backup = argv[++i];
    else if (a === "--service-account") args.serviceAccount = argv[++i];
    else {
      console.error(`Argumento desconhecido: ${a}`);
      process.exit(1);
    }
  }
  args.uid = args.uid || process.env.OWNER_UID || null;
  if (!args.uid) {
    console.error("Informe --uid <UID_DA_CONTA> (ou defina OWNER_UID).");
    process.exit(1);
  }
  if (args.apply && args.check) {
    console.error("Use --apply OU --check, não os dois.");
    process.exit(1);
  }
  return args;
}

function initAdmin(args) {
  if (getApps().length) return getFirestore();
  if (args.emulator) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
    initializeApp({ projectId: "demo-finmanager" });
    console.log("Projeto: demo-finmanager (emulador)");
    return getFirestore();
  }
  const credPath =
    args.serviceAccount ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!credPath) {
    console.error(
      "Defina --service-account <caminho> ou GOOGLE_APPLICATION_CREDENTIALS com a chave de conta de serviço (fora do repo)."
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

async function loadAccountDocs(db, uid) {
  const load = async (name) => {
    const snap = await db.collection(name).where("userId", "==", uid).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  };
  const products = await load("products");
  const transactions = await load("transactions");
  return { products, transactions };
}

function planMigration({ products, transactions }) {
  const productsById = new Map(products.map((p) => [p.id, p.data]));
  const plan = {
    productUpdates: [],
    transactionUpdates: [],
    productsScanned: products.length,
    transactionsScanned: transactions.length,
    nonExact: [],
    creditAdjustments: [],
    valueAdjustments: [],
    costBackfills: 0,
    missingProducts: new Set(),
    problems: [],
    warnings: [],
  };

  for (const product of products) {
    const result = transformProduct(product.data);
    if (!result) continue;
    for (const ne of result.report.nonExact) {
      plan.nonExact.push({ collection: "products", id: product.id, ...ne });
    }
    for (const problem of result.report.problems) {
      plan.problems.push({ collection: "products", id: product.id, problem });
    }
    if (result.set) plan.productUpdates.push({ id: product.id, ...result });
  }

  for (const tx of transactions) {
    const result = transformTransaction(tx.data, productsById);
    if (!result) continue;
    for (const ne of result.report.nonExact) {
      plan.nonExact.push({ collection: "transactions", id: tx.id, ...ne });
    }
    for (const problem of result.report.problems) {
      plan.problems.push({ collection: "transactions", id: tx.id, problem });
    }
    for (const warning of result.report.warnings) {
      plan.warnings.push({ collection: "transactions", id: tx.id, warning });
    }
    if (result.report.creditValueAdjusted) plan.creditAdjustments.push(tx.id);
    if (result.report.valueAdjusted) {
      plan.valueAdjustments.push({ id: tx.id, deltaCents: result.report.valueDeltaCents });
    }
    plan.costBackfills += result.report.costBackfills;
    for (const pid of result.report.missingProducts) plan.missingProducts.add(pid);
    if (result.set) plan.transactionUpdates.push({ id: tx.id, ...result });
  }

  return plan;
}

function printPlan(plan, mode) {
  console.log(`\n=== Migração para centavos (${mode}) ===`);
  console.log(`Produtos lidos: ${plan.productsScanned} · a migrar: ${plan.productUpdates.length}`);
  console.log(`Transações lidas: ${plan.transactionsScanned} · a migrar: ${plan.transactionUpdates.length}`);
  console.log(`Snapshots de custo estimados (vendas antigas): ${plan.costBackfills}`);
  console.log(`Fiados com total ajustado (base + 10%): ${plan.creditAdjustments.length}`);
  for (const id of plan.creditAdjustments) console.log(`  - fiado ajustado: transactions/${id}`);
  if (plan.valueAdjustments.length > 0) {
    console.log(`Valores ajustados para conferir com os itens (base = itens − desconto): ${plan.valueAdjustments.length}`);
    for (const va of plan.valueAdjustments) {
      console.log(`  - transactions/${va.id}: diferenca de ${va.deltaCents} centavos`);
    }
  }
  if (plan.nonExact.length > 0) {
    console.log(`Valores que não eram centavos exatos (arredondados half-up): ${plan.nonExact.length}`);
    for (const ne of plan.nonExact) {
      console.log(`  - ${ne.collection}/${ne.id} ${ne.field}: ${ne.from} -> ${ne.toCents} centavos`);
    }
  }
  if (plan.missingProducts.size > 0) {
    console.log(`Produtos referenciados e não encontrados: ${[...plan.missingProducts].join(", ")}`);
  }
  for (const w of plan.warnings) console.log(`  ! aviso ${w.collection}/${w.id}: ${w.warning}`);
  for (const p of plan.problems) console.log(`  ✗ problema ${p.collection}/${p.id}: ${p.problem}`);
}

function serializeForBackup(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serializeForBackup);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, serializeForBackup(v)])
    );
  }
  return value;
}

function writeAndVerifyBackup(backupPath, docs, uid) {
  const resolved = resolve(backupPath);
  if (resolved === repoRoot || resolved.startsWith(repoRoot + sep)) {
    console.error("O backup precisa ficar FORA do repositório.");
    process.exit(1);
  }
  mkdirSync(dirname(resolved), { recursive: true });
  const payload = {
    app: "finmanager",
    kind: "pre-cents-migration",
    uid,
    exportedAt: new Date().toISOString(),
    products: docs.products.map((d) => ({ id: d.id, data: serializeForBackup(d.data) })),
    transactions: docs.transactions.map((d) => ({ id: d.id, data: serializeForBackup(d.data) })),
  };
  writeFileSync(resolved, JSON.stringify(payload, null, 2), "utf8");
  const reread = JSON.parse(readFileSync(resolved, "utf8"));
  if (
    reread.products.length !== docs.products.length ||
    reread.transactions.length !== docs.transactions.length
  ) {
    console.error("Backup gravado não confere com a leitura. Nada foi alterado.");
    process.exit(1);
  }
  console.log(`Backup gravado e conferido: ${resolved}`);
  return resolved;
}

async function applyPlan(db, plan) {
  const updates = [
    ...plan.productUpdates.map((u) => ({ collection: "products", ...u })),
    ...plan.transactionUpdates.map((u) => ({ collection: "transactions", ...u })),
  ];
  const BATCH_LIMIT = 400;
  for (let i = 0; i < updates.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const update of updates.slice(i, i + BATCH_LIMIT)) {
      const payload = { ...update.set, updatedAt: new Date().toISOString() };
      for (const field of update.remove) payload[field] = FieldValue.delete();
      batch.update(db.collection(update.collection).doc(update.id), payload);
    }
    await batch.commit();
    console.log(`Lote aplicado: ${Math.min(i + BATCH_LIMIT, updates.length)}/${updates.length}`);
  }
}

function runCheck(docs) {
  const productsById = new Map(docs.products.map((p) => [p.id, p.data]));
  const problems = [];
  const warnings = [];
  for (const product of docs.products) {
    for (const problem of checkProduct(product.data)) {
      problems.push(`products/${product.id}: ${problem}`);
    }
  }
  for (const tx of docs.transactions) {
    const result = checkTransaction(tx.data, productsById);
    for (const problem of result.problems) problems.push(`transactions/${tx.id}: ${problem}`);
    for (const warning of result.warnings) warnings.push(`transactions/${tx.id}: ${warning}`);
  }
  console.log(`\n=== Conferência pós-migração ===`);
  console.log(`Produtos: ${docs.products.length} · Transações: ${docs.transactions.length}`);
  for (const warning of warnings) console.log(`  ! aviso ${warning}`);
  if (problems.length === 0) {
    console.log("Zero problemas. Todos os documentos estão em centavos.");
    return 0;
  }
  for (const problem of problems) console.log(`  ✗ ${problem}`);
  console.log(`${problems.length} problema(s) encontrado(s).`);
  return 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const db = initAdmin(args);
  const docs = await loadAccountDocs(db, args.uid);

  if (args.check) {
    process.exit(runCheck(docs));
  }

  const plan = planMigration(docs);
  printPlan(plan, args.apply ? "apply" : "dry-run");

  if (plan.problems.length > 0) {
    console.log("\nHá problemas que impedem a migração segura. Corrija os documentos listados e rode de novo.");
    process.exit(1);
  }

  if (!args.apply) {
    console.log("\nDry-run: nada foi gravado. Para aplicar: --apply --backup <arquivo fora do repo>.");
    return;
  }

  if (!args.backup) {
    console.error("--apply exige --backup <arquivo fora do repo>.");
    process.exit(1);
  }
  writeAndVerifyBackup(args.backup, docs, args.uid);
  await applyPlan(db, plan);

  const after = await loadAccountDocs(db, args.uid);
  const code = runCheck(after);
  if (code !== 0) {
    console.log("\nA migração foi aplicada, mas a conferência encontrou problemas. Veja acima; o backup está salvo.");
  }
  process.exit(code);
}

main().catch((error) => {
  console.error(`Erro: ${error.message}`);
  process.exit(1);
});
