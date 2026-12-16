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
const todayCivil = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Fortaleza",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const products = [
  { id: "seed-prod-1", name: "Caderno pautado 96 folhas", code: 101, costPriceCents: 650, salePriceCents: 1200, supplier: "Papelaria Central", stock: 48 },
  { id: "seed-prod-2", name: "Caneta esferográfica azul", code: 102, costPriceCents: 120, salePriceCents: 300, supplier: "Papelaria Central", stock: 120 },
  { id: "seed-prod-3", name: "Lápis de cor 12 cores", code: 103, costPriceCents: 900, salePriceCents: 1800, supplier: "Distribuidora Escolar", stock: 8 },
  { id: "seed-prod-4", name: "Papel A4 500 folhas", code: 104, costPriceCents: 2200, salePriceCents: 3500, supplier: "Distribuidora Escolar", stock: 15 },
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
    id: "seed-tx-1", type: "sale", valueCents: 2700, baseValueCents: 2700, discountCents: 0,
    markupCents: 0, markupApplied: false, isPaid: true, paymentMethod: "pix",
    items: [
      { productId: "seed-prod-1", name: "Caderno pautado 96 folhas", quantity: 2, unitPriceCents: 1200, unitCostCents: 650 },
      { productId: "seed-prod-2", name: "Caneta esferográfica azul", quantity: 1, unitPriceCents: 300, unitCostCents: 120 },
    ],
    date: todayCivil, updatedAt: now,
  },
  {
    id: "seed-tx-2", type: "service", valueCents: 4500, baseValueCents: 4500, discountCents: 0,
    markupCents: 0, markupApplied: false, serviceCostCents: 1500,
    description: "Impressão colorida — trabalho escolar", isPaid: true, paymentMethod: "dinheiro",
    date: todayCivil, updatedAt: now,
  },
  {
    id: "seed-tx-3", type: "credit_sale", valueCents: 1980, baseValueCents: 1800,
    discountCents: 0, markupCents: 180, customerName: "Maria Souza", customerId: "seed-cust-1",
    isPaid: false, markupApplied: true, paymentMethod: "fiado",
    items: [{ productId: "seed-prod-3", name: "Lápis de cor 12 cores", quantity: 1, unitPriceCents: 1800, unitCostCents: 900 }],
    date: todayCivil, updatedAt: now,
  },
  {
    id: "seed-tx-4", type: "purchase", valueCents: 13000, baseValueCents: 13000, discountCents: 0,
    markupCents: 0, markupApplied: false, description: "Compra de cadernos", isPaid: true, paymentMethod: "pix",
    items: [{ productId: "seed-prod-1", name: "Caderno pautado 96 folhas", quantity: 20, unitPriceCents: 650, unitCostCents: 650 }],
    date: todayCivil, updatedAt: now,
  },
];
for (const t of transactions) {
  await setDoc(doc(db, "transactions", t.id), { ...t, userId: uid });
}

console.log(`Seed concluído para ${EMAIL} (uid ${uid}): ${products.length} produtos, ${customers.length} clientes, ${transactions.length} transações.`);
console.log(`Acesse com VITE_FIREBASE_USE_EMULATOR=1 npm run dev e entre com ${EMAIL} / ${PASSWORD}`);
process.exit(0);
