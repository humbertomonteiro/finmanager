/**
 * Seed de precificação no emulador (dados fictícios, nunca produção).
 * Pré-requisitos: emuladores no ar com o projeto loja-formando-futuros.
 * Cria a usuária de exemplo, configurações de precificação preenchidas
 * e produtos com margens variadas (boa, apertada e sem lucro).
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
  authDomain: "loja-formando-futuros.firebaseapp.com",
  projectId: "loja-formando-futuros",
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

await setDoc(doc(db, "settings", uid), {
  userId: uid,
  shopName: "Lojinha da Escola",
  pixKey: "loja@exemplo.com",
  creditMarkupPercentage: 10,
  gentleTemplate: "Olá, {nome}! Lembrete do fiado: {total} vence em {vencimento}. {pix}",
  overdueTemplate: "Olá, {nome}! Seu fiado venceu em {vencimento}: {total}. {pix}",
  orderReadyTemplate: "Olá, {nome}! Seu pedido ({pedido}) está pronto. {saldo} {pix}",
  desiredMarginPercentage: 30,
  hourlyRateCents: 2500,
  monthlyFixedCostsCents: 80000,
  averageMonthlyRevenueCents: 533333,
  cardFeePercentage: 4,
  taxPercentage: 0,
  updatedAt: now,
});
console.log("Configurações de precificação gravadas (hora R$ 25, contas R$ 800, faturamento ~R$ 5.333).");

const products = [
  { name: "Caderno pautado 96 folhas", code: 101, costPriceCents: 1000, salePriceCents: 1100, stock: 24 },
  { name: "Caneta azul", code: 102, costPriceCents: 200, salePriceCents: 500, stock: 80 },
  { name: "Borracha branca", code: 103, costPriceCents: 100, salePriceCents: 100, stock: 40 },
  { name: "Lápis de cor 12 cores", code: 104, costPriceCents: 1200, salePriceCents: 1890, stock: 15 },
  { name: "Mochila escolar", code: 105, costPriceCents: 4500, salePriceCents: 5990, stock: 6 },
  { name: "Garrafa térmica 500ml", code: 106, costPriceCents: 1800, salePriceCents: 3990, stock: 12 },
];

for (const [index, product] of products.entries()) {
  await setDoc(doc(collection(db, "products"), `precificacao-${index + 1}`), {
    userId: uid,
    name: product.name,
    code: product.code,
    costPriceCents: product.costPriceCents,
    salePriceCents: product.salePriceCents,
    supplier: "Distribuidora Exemplo",
    stock: product.stock,
    createdAt: now,
    updatedAt: now,
  });
}
console.log(`${products.length} produtos gravados.`);
process.exit(0);
