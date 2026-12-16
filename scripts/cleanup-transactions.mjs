/**
 * Reverte fiados pagos numa data para "não pago" — FinManager
 *
 * Versão endurecida (Etapa 1A): usa o Firebase Admin SDK com credencial
 * de conta de serviço (fora do repo), escopo obrigatório por dono (--uid)
 * e dry-run por padrão. A versão antiga usava o SDK cliente sem login —
 * ela foi substituída porque, com as regras novas, não funcionaria (e
 * porque escrever em produção sem autenticação é exatamente o risco que
 * a Etapa 1A fecha).
 *
 * Uso:
 *   node scripts/cleanup-transactions.mjs --uid <UID> [AAAA-MM-DD]          (dry-run)
 *   node scripts/cleanup-transactions.mjs --uid <UID> [AAAA-MM-DD] --apply  (aplica, com confirmação)
 *
 * Credencial: GOOGLE_APPLICATION_CREDENTIALS (chave fora do repo).
 * Data padrão: 2026-04-12.
 */

import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

function parseArgs(argv) {
  const args = { uid: null, date: "2026-04-12", apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") args.apply = true;
    else if (a === "--uid") args.uid = argv[++i];
    else if (/^\d{4}-\d{2}-\d{2}$/.test(a)) args.date = a;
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
  if (!credPath || !existsSync(credPath)) {
    console.error(
      "Defina GOOGLE_APPLICATION_CREDENTIALS com o caminho da chave de conta de serviço (fora do repo)."
    );
    process.exit(1);
  }
  const serviceAccount = JSON.parse(readFileSync(credPath, "utf8"));
  initializeApp({ credential: cert(serviceAccount) });
  console.log(`Projeto: ${serviceAccount.project_id}`);
  return getFirestore();
}

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((res) => rl.question(question, res));
  rl.close();
  return answer.trim().toLowerCase() === "sim";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.uid) {
    console.error("Informe --uid <UID_DA_CONTA> (escopo obrigatório por dono).");
    process.exit(1);
  }

  const db = initAdmin();
  console.log(`\n🔍 Buscando fiados da conta pagos em ${args.date}...\n`);

  const snap = await db
    .collection("transactions")
    .where("userId", "==", args.uid)
    .get();

  const toRevert = snap.docs.filter((docSnap) => {
    const data = docSnap.data();
    const isFiado = data.type === "credit_sale" || data.type === "credit_service";
    const paidAtStr = typeof data.paidAt === "string" ? data.paidAt : "";
    return isFiado && data.isPaid && paidAtStr.startsWith(args.date);
  });

  if (toRevert.length === 0) {
    console.log(`✅ Nenhum fiado pago em ${args.date} encontrado para esta conta.`);
    return;
  }

  console.log(`⚠️  ${toRevert.length} fiado(s) seriam revertidos para NÃO PAGO:\n`);
  toRevert.forEach((docSnap, i) => {
    const d = docSnap.data();
    const valor =
      typeof d.valueCents === "number"
        ? `R$ ${(d.valueCents / 100).toFixed(2)}`
        : typeof d.value === "number"
          ? `R$ ${d.value.toFixed(2)} (legado)`
          : "?";
    const client = d.customerName || d.description || "—";
    console.log(`  ${i + 1}. ${String(client).padEnd(20)} ${valor.padStart(12)}  pago em: ${d.paidAt}`);
  });

  if (!args.apply) {
    console.log("\nDry-run: nada foi alterado. Para aplicar, repita com --apply.");
    return;
  }

  const ok = await confirm("\nDigite 'sim' para confirmar a reversão: ");
  if (!ok) {
    console.log("\n❌ Operação cancelada.");
    return;
  }

  let done = 0;
  for (let i = 0; i < toRevert.length; i += 400) {
    const batch = db.batch();
    for (const docSnap of toRevert.slice(i, i + 400)) {
      batch.update(docSnap.ref, {
        isPaid: false,
        paidAt: FieldValue.delete(),
        updatedAt: new Date().toISOString(),
      });
    }
    await batch.commit();
    done += Math.min(400, toRevert.length - i);
  }
  console.log(`\n✅ ${done} fiado(s) revertidos para NÃO PAGO.`);
}

main().catch((error) => {
  console.error("Erro:", error.message);
  process.exit(1);
});
