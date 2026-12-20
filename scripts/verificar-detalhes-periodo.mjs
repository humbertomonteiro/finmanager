/**
 * Verificação "Detalhes do período: despesas resumidas + zebra" no emulador.
 * Pré-requisitos: emuladores no ar (projeto loja-formando-futuros) e
 * `npm run dev` com VITE_FIREBASE_USE_EMULATOR=1 na 5173.
 *
 * Cenário semeado (mês corrente, valores em centavos):
 *  - venda pix 27000, venda cartão 12000, serviço 45000
 *  - fiado 19800 com recebimento parcial de 10000
 *  - pedido entregue 30000 (sinal 10000 + saldo 20000)
 *  - compra 13000, despesas 8500 + 3200, taxa da maquininha 480
 *  - aporte 20000
 * Esperado (caixa do mês):
 *  recebido 123400 · despesas 25180 (24700 + 480) · líquido 98220
 *  saldo com aportes 118220 (bate com Métricas de Transações)
 *
 * Uso: MODE=antes|depois node scripts/verificar-detalhes-periodo.mjs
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
  deleteDoc,
  doc,
  getFirestore,
  setDoc,
} from "firebase/firestore";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const MODE = process.env.MODE || "depois";
const EXE =
  process.env.CHROMIUM_PATH ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell`;
const BASE = process.env.APP_URL || "http://127.0.0.1:5173";
const OUT = new URL("../../screenshots-detalhes-periodo/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const failures = [];
function check(name, condition, detail = "") {
  if (condition) console.log(`✓ ${name}`);
  else {
    console.log(`✗ ${name} ${detail}`);
    failures.push(name);
  }
}

// ── Seed ──────────────────────────────────────────────────────────────
const app = initializeApp({
  apiKey: "fake-api-key",
  authDomain: "loja-formando-futuros.firebaseapp.com",
  projectId: "loja-formando-futuros",
});
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);

const EMAIL = "detalhes@exemplo.com";
const PASSWORD = "senha123";
let uid;
try {
  uid = (await createUserWithEmailAndPassword(auth, EMAIL, PASSWORD)).user.uid;
} catch {
  uid = (await signInWithEmailAndPassword(auth, EMAIL, PASSWORD)).user.uid;
}

const now = new Date().toISOString();
const todayCivil = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Fortaleza",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
function daysAgo(n) {
  const [y, m, d] = todayCivil.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

// Limpa o cenário anterior (ids dp-*) para o seed ser repetível.
const seedIds = {
  products: ["dp-prod-1"],
  customers: ["dp-cust-1"],
  transactions: [
    "dp-tx-sale", "dp-tx-card", "dp-tx-service", "dp-tx-fiado",
    "dp-tx-purchase", "dp-tx-rent", "dp-tx-clean", "dp-tx-aporte",
  ],
  creditPayments: ["dp-creditpay-1"],
  orders: ["dp-order-1"],
  orderPayments: ["dp-orderpay-1", "dp-orderpay-2"],
  moneyTransfers: ["dp-transfer-1"],
};
for (const [col, ids] of Object.entries(seedIds)) {
  for (const id of ids) await deleteDoc(doc(db, col, id)).catch(() => {});
}
{

  const tx = (id, data) =>
    setDoc(doc(db, "transactions", id), {
      userId: uid,
      discountCents: 0,
      markupCents: 0,
      markupApplied: false,
      paidAmountCents: 0,
      creditPaymentIds: [],
      updatedAt: now,
      ...data,
    });

  await setDoc(doc(db, "products", "dp-prod-1"), {
    userId: uid, name: "Caderno pautado 96 folhas", code: 101,
    costPriceCents: 650, salePriceCents: 1200, supplier: "Papelaria Central",
    stock: 48, createdAt: now, updatedAt: now,
  });
  await setDoc(doc(db, "customers", "dp-cust-1"), {
    userId: uid, name: "Maria Souza", phone: "85999990001", notes: "",
    createdAt: now, updatedAt: now,
  });

  await tx("dp-tx-sale", {
    type: "sale", valueCents: 26400, baseValueCents: 26400, isPaid: true,
    paymentMethod: "pix", date: daysAgo(3),
    items: [{ productId: "dp-prod-1", name: "Caderno pautado 96 folhas", quantity: 22, unitPriceCents: 1200, unitCostCents: 650 }],
  });
  await tx("dp-tx-card", {
    type: "sale", valueCents: 12000, baseValueCents: 12000, isPaid: true,
    paymentMethod: "cartao", date: daysAgo(3),
    items: [{ productId: "dp-prod-1", name: "Caderno pautado 96 folhas", quantity: 10, unitPriceCents: 1200, unitCostCents: 650 }],
  });
  await tx("dp-tx-service", {
    type: "service", valueCents: 45000, baseValueCents: 45000, serviceCostCents: 15000,
    description: "Impressão colorida — trabalho escolar", isPaid: true,
    paymentMethod: "dinheiro", date: daysAgo(2),
  });
  await tx("dp-tx-fiado", {
    type: "credit_sale", valueCents: 19800, baseValueCents: 18000, markupCents: 1800,
    markupApplied: true, customerName: "Maria Souza", customerId: "dp-cust-1",
    isPaid: false, paidAmountCents: 10000, lastPaymentAt: daysAgo(1),
    creditPaymentIds: ["dp-creditpay-1"], paymentMethod: "fiado", date: daysAgo(10),
    items: [{ productId: "dp-prod-1", name: "Caderno pautado 96 folhas", quantity: 15, unitPriceCents: 1200, unitCostCents: 650 }],
  });
  await tx("dp-tx-purchase", {
    type: "purchase", valueCents: 13000, baseValueCents: 13000, isPaid: true,
    description: "Compra de cadernos", paymentMethod: "pix", date: daysAgo(4),
    items: [{ productId: "dp-prod-1", name: "Caderno pautado 96 folhas", quantity: 20, unitPriceCents: 650, unitCostCents: 650 }],
  });
  await tx("dp-tx-rent", {
    type: "payment", valueCents: 8500, baseValueCents: 8500, isPaid: true,
    description: "Aluguel da sala", paymentMethod: "dinheiro", date: daysAgo(1),
  });
  await tx("dp-tx-clean", {
    type: "payment", valueCents: 3200, baseValueCents: 3200, isPaid: true,
    description: "Material de limpeza", paymentMethod: "pix", date: daysAgo(6),
  });
  await tx("dp-tx-aporte", {
    type: "aporte", valueCents: 20000, baseValueCents: 20000, isPaid: true,
    description: "Aporte para estoque", paymentMethod: "pix", date: daysAgo(7),
  });

  await setDoc(doc(db, "creditPayments", "dp-creditpay-1"), {
    userId: uid, customerId: "dp-cust-1", customerName: "Maria Souza",
    amountCents: 10000, date: daysAgo(1), paymentMethod: "pix",
    allocations: [{ transactionId: "dp-tx-fiado", amountCents: 10000, description: "Caderno pautado 96 folhas" }],
    remainingAfterCents: 9800, status: "active", createdAt: now, updatedAt: now,
  });

  await setDoc(doc(db, "orders", "dp-order-1"), {
    userId: uid, customerId: "dp-cust-1", customerName: "Maria Souza",
    title: "Convites de formatura", items: [], totalCents: 30000, costCents: 12000,
    deliveryDate: daysAgo(2), status: "entregue", paidAmountCents: 30000,
    paymentIds: ["dp-orderpay-1", "dp-orderpay-2"], lastPaymentAt: daysAgo(2),
    deliveredAt: daysAgo(2), createdAt: now, updatedAt: now,
  });
  await setDoc(doc(db, "orderPayments", "dp-orderpay-1"), {
    userId: uid, orderId: "dp-order-1", customerId: "dp-cust-1", customerName: "Maria Souza",
    orderTitle: "Convites de formatura", amountCents: 10000, date: daysAgo(5),
    paymentMethod: "pix", remainingAfterCents: 20000, isDeposit: true,
    status: "active", createdAt: now, updatedAt: now,
  });
  await setDoc(doc(db, "orderPayments", "dp-orderpay-2"), {
    userId: uid, orderId: "dp-order-1", customerId: "dp-cust-1", customerName: "Maria Souza",
    orderTitle: "Convites de formatura", amountCents: 20000, date: daysAgo(2),
    paymentMethod: "pix", remainingAfterCents: 0, isDeposit: false,
    status: "active", createdAt: now, updatedAt: now,
  });

  await setDoc(doc(db, "moneyTransfers", "dp-transfer-1"), {
    userId: uid, kind: "liquidacao", fromPlace: "maquininha", toPlace: "conta",
    amountCents: 11520, feeCents: 480, date: daysAgo(1), status: "active",
    sourceKind: "transaction", sourceId: "dp-tx-card",
    createdAt: now, updatedAt: now,
  });

  console.log("Seed do cenário de detalhes aplicado.");
}

// ── Navegação e conferências ──────────────────────────────────────────
const browser = await chromium.launch({ executablePath: EXE });

async function openDetails(viewport, shotName) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on("dialog", async (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.locator("#auth-email").fill(EMAIL);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Detalhes do período", { timeout: 20000 });
  await page.waitForTimeout(1500);
  const head = page.getByRole("button", { name: /Detalhes do período/ }).first();
  await head.scrollIntoViewIfNeeded();
  await head.click();
  await page.waitForTimeout(800);
  const section = page.locator("section", { hasText: "Detalhes do período" }).first();
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await section.screenshot({ path: `${OUT}${shotName}` });
  if (shotName.includes("desktop")) {
    await page.screenshot({ path: `${OUT}${MODE}-full.png`, fullPage: true });
  }
  const text = (await section.innerText()).replace(/ /g, " ");
  await context.close();
  return text;
}

const desktopText = await openDetails({ width: 1366, height: 900 }, `${MODE}-desktop.png`);
const mobileText = await openDetails({ width: 390, height: 844 }, `${MODE}-mobile.png`);

console.log(`\n--- Texto da seção (${MODE}, desktop) ---\n${desktopText}\n---`);

if (MODE === "depois") {
  check("mostra o bloco de receitas e despesas", desktopText.toLowerCase().includes("receitas e despesas do período"));
  check("recebido do período R$ 1.234,00", desktopText.includes("1.234,00"));
  check("despesas do período R$ 251,80", desktopText.includes("251,80"));
  check("quebra: compras de mercadoria R$ 130,00", desktopText.includes("Compras de mercadoria") && desktopText.includes("130,00"));
  check("quebra: pagamentos e outras despesas R$ 117,00", desktopText.includes("Pagamentos e outras despesas") && desktopText.includes("117,00"));
  check("quebra: taxas da maquininha R$ 4,80", desktopText.includes("Taxas da maquininha") && desktopText.includes("4,80"));
  check("líquido do período R$ 982,20 visível", desktopText.includes("Líquido do período") && desktopText.includes("982,20"));
  check("saldo com aportes R$ 1.182,20", desktopText.includes("1.182,20"));
  check("mobile mostra despesas e líquido", mobileText.includes("251,80") && mobileText.includes("982,20"));

  // Fecha com as Métricas de Transações (mesmos números).
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  page.on("dialog", async (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.locator("#auth-email").fill(EMAIL);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForSelector("text=Detalhes do período", { timeout: 20000 });
  await page.getByRole("button", { name: "Transações" }).first().click();
  await page.waitForTimeout(1500);
  const body = (await page.locator("body").innerText()).replace(/ /g, " ");
  check("Métricas: Saídas R$ 251,80 (fecha com Detalhes)", body.includes("251,80"));
  check("Métricas: Saldo do período R$ 1.182,20 (fecha com Detalhes)", body.includes("1.182,20"));
  await page.screenshot({ path: `${OUT}depois-metricas.png` });
  await context.close();
}

await browser.close();
if (failures.length > 0) {
  console.log(`\n${failures.length} falha(s): ${failures.join("; ")}`);
  process.exit(1);
}
console.log("\nVerificação concluída sem falhas.");
process.exit(0);
