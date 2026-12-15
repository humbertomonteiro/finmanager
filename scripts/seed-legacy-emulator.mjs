/**
 * Seed LEGADO do emulador (formato pré-1B: reais com decimais).
 * Usado para testar a migração para centavos de ponta a ponta.
 * Uso: emuladores no ar; depois:
 *   node scripts/migrate-cents.mjs --emulator --uid <uid impresso>
 */
import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  setDoc,
} from "firebase/firestore";

const app = initializeApp({
  apiKey: "demo",
  authDomain: "demo-finmanager.firebaseapp.com",
  projectId: "demo-finmanager",
});
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);

const EMAIL = "loja-legado@exemplo.com";
const PASSWORD = "senha123";

let uid;
try {
  const cred = await createUserWithEmailAndPassword(auth, EMAIL, PASSWORD);
  uid = cred.user.uid;
} catch {
  const cred = await signInWithEmailAndPassword(auth, EMAIL, PASSWORD);
  uid = cred.user.uid;
}

const now = new Date().toISOString();
const products = [
  { id: "leg-prod-1", name: "Caderno pautado 96 folhas", code: 101, costPrice: 6.5, salePrice: 12, supplier: "Papelaria Central", stock: 48 },
  { id: "leg-prod-2", name: "Caneta esferográfica azul", code: 102, costPrice: 1.2, salePrice: 3, supplier: "Papelaria Central", stock: 120 },
  { id: "leg-prod-3", name: "Lápis de cor 12 cores", code: 103, costPrice: 9, salePrice: 18, supplier: "Distribuidora Escolar", stock: 8 },
];
for (const p of products) {
  await setDoc(doc(db, "products", p.id), { ...p, userId: uid, createdAt: now, updatedAt: now });
}

const transactions = [
  {
    // Venda comum legada.
    id: "leg-tx-1", type: "sale", value: 27, discount: 0, isPaid: true,
    items: [
      { productId: "leg-prod-1", name: "Caderno pautado 96 folhas", quantity: 2, unitPrice: 12 },
      { productId: "leg-prod-2", name: "Caneta esferográfica azul", quantity: 1, unitPrice: 3 },
    ],
    date: now, updatedAt: now,
  },
  {
    // Fiado legado COM acréscimo no total.
    id: "leg-tx-2", type: "credit_sale", value: 19.8, customerName: "Maria Souza",
    isPaid: false, markupApplied: true,
    items: [{ productId: "leg-prod-3", name: "Lápis de cor 12 cores", quantity: 1, unitPrice: 18 }],
    date: now, updatedAt: now,
  },
  {
    // Fiado legado SEM o acréscimo no total (bug antigo): deve ser corrigido.
    id: "leg-tx-3", type: "credit_sale", value: 12, customerName: "João Pereira",
    isPaid: false, markupApplied: false,
    items: [{ productId: "leg-prod-1", name: "Caderno pautado 96 folhas", quantity: 1, unitPrice: 12 }],
    date: now, updatedAt: now,
  },
  {
    // Serviço legado.
    id: "leg-tx-4", type: "service", value: 45, description: "Impressão colorida", isPaid: true,
    date: now, updatedAt: now,
  },
  {
    // Valor não exato em centavos (três casas): deve aparecer no dry-run.
    id: "leg-tx-5", type: "payment", value: 10.005, description: "Pagamento de fornecedor", isPaid: true,
    date: now, updatedAt: now,
  },
];
for (const t of transactions) {
  await setDoc(doc(db, "transactions", t.id), { ...t, userId: uid });
}

console.log(`Seed legado concluído para ${EMAIL}`);
console.log(`UID=${uid}`);
process.exit(0);
