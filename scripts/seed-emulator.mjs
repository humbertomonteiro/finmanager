/**
 * Seed do emulador — FinManager (dados fictícios, nunca produção)
 *
 * Cria a usuária fictícia e dados de exemplo nos emuladores locais.
 * Uso: npm run emulators (em outro terminal) e depois npm run seed:emulator
 */

import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  collection,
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

const EMAIL = "loja@exemplo.com";
const PASSWORD = "senha123";

let uid;
try {
  const cred = await createUserWithEmailAndPassword(auth, EMAIL, PASSWORD);
  uid = cred.user.uid;
  console.log(`Usuária criada: ${EMAIL}`);
} catch {
  const cred = await signInWithEmailAndPassword(auth, EMAIL, PASSWORD);
  uid = cred.user.uid;
  console.log(`Usuária já existia: ${EMAIL}`);
}

const now = new Date().toISOString();
const products = [
  { id: "seed-prod-1", name: "Caderno pautado 96 folhas", code: 101, costPrice: 6.5, salePrice: 12, supplier: "Papelaria Central", stock: 48 },
  { id: "seed-prod-2", name: "Caneta esferográfica azul", code: 102, costPrice: 1.2, salePrice: 3, supplier: "Papelaria Central", stock: 120 },
  { id: "seed-prod-3", name: "Lápis de cor 12 cores", code: 103, costPrice: 9, salePrice: 18, supplier: "Distribuidora Escolar", stock: 8 },
  { id: "seed-prod-4", name: "Papel A4 500 folhas", code: 104, costPrice: 22, salePrice: 35, supplier: "Distribuidora Escolar", stock: 15 },
];
for (const p of products) {
  await setDoc(doc(db, "products", p.id), { ...p, userId: uid, createdAt: now, updatedAt: now });
}

const customers = [
  { id: "seed-cust-1", name: "Maria Souza", phone: "85999990001", notes: "Mãe de aluno do reforço" },
  { id: "seed-cust-2", name: "João Pereira", phone: "85999990002", notes: "" },
];
for (const c of customers) {
  await setDoc(doc(db, "customers", c.id), { ...c, userId: uid, createdAt: now, updatedAt: now });
}

const transactions = [
  {
    id: "seed-tx-1", type: "sale", value: 27, discount: 0, isPaid: true,
    items: [
      { productId: "seed-prod-1", name: "Caderno pautado 96 folhas", quantity: 2, unitPrice: 12 },
      { productId: "seed-prod-2", name: "Caneta esferográfica azul", quantity: 1, unitPrice: 3 },
    ],
    date: now, updatedAt: now,
  },
  {
    id: "seed-tx-2", type: "service", value: 45, description: "Impressão colorida — trabalho escolar", isPaid: true,
    date: now, updatedAt: now,
  },
  {
    id: "seed-tx-3", type: "credit_sale", value: 19.8, customerName: "Maria Souza", customerId: "seed-cust-1",
    isPaid: false, markupApplied: true,
    items: [{ productId: "seed-prod-3", name: "Lápis de cor 12 cores", quantity: 1, unitPrice: 18 }],
    date: now, updatedAt: now,
  },
  {
    id: "seed-tx-4", type: "purchase", value: 130, description: "Compra de cadernos", isPaid: true,
    items: [{ productId: "seed-prod-1", name: "Caderno pautado 96 folhas", quantity: 20, unitPrice: 6.5 }],
    date: now, updatedAt: now,
  },
];
for (const t of transactions) {
  await setDoc(doc(db, "transactions", t.id), { ...t, userId: uid });
}

console.log(`Seed concluído para ${EMAIL} (uid ${uid}): ${products.length} produtos, ${customers.length} clientes, ${transactions.length} transações.`);
console.log(`Acesse com VITE_FIREBASE_USE_EMULATOR=1 npm run dev e entre com ${EMAIL} / ${PASSWORD}`);
process.exit(0);
