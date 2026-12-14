/**
 * Conferência de donos (somente leitura) — FinManager
 *
 * Conta, por coleção, quantos documentos estão sem `userId`, quantos são
 * da conta alvo (--uid) e quantos são de outra conta. Não grava nada.
 *
 * Uso:
 *   node scripts/check-owner-fields.mjs --uid <UID_DA_CONTA>
 *
 * Credencial: GOOGLE_APPLICATION_CREDENTIALS (chave fora do repo).
 * Sai com código 2 se houver documento sem dono.
 */

import { existsSync, readFileSync } from "node:fs";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const COLLECTIONS = ["transactions", "products", "customers", "categories"];

function parseUid(argv) {
  const idx = argv.indexOf("--uid");
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  return process.env.OWNER_UID || null;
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

async function main() {
  const uid = parseUid(process.argv.slice(2));
  const db = initAdmin();
  let totalSemDono = 0;
  let problemas = 0;

  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    let semDono = 0;
    let doAlvo = 0;
    let deOutra = 0;
    snap.forEach((docSnap) => {
      const userId = docSnap.data().userId;
      if (!userId) semDono++;
      else if (uid && userId === uid) doAlvo++;
      else deOutra++;
    });
    totalSemDono += semDono;
    if (semDono > 0) problemas++;
    console.log(
      `${name.padEnd(14)} total=${snap.size}  sem dono=${semDono}` +
        (uid ? `  da conta alvo=${doAlvo}  de outra conta=${deOutra}` : "")
    );
  }

  if (totalSemDono === 0) {
    console.log("\n✅ Zero problemas: todos os documentos têm dono.");
  } else {
    console.log(
      `\n⚠️  ${totalSemDono} documento(s) sem dono em ${problemas} coleção(ões). Rode scripts/migrate-owner.mjs.`
    );
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error("Erro na conferência:", error.message);
  process.exit(1);
});
