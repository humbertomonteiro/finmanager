/**
 * Seed de "Organizar lugares" no emulador (dados fictícios, nunca produção).
 * Pré-requisitos: emuladores no ar com o projeto loja-formando-futuros.
 *
 * Cria a usuária de exemplo e um histórico realista de ~180 movimentos
 * (setembro a dezembro de 2026), a maioria sem forma clara
 * (nao_informado/outro), com descrições misturadas (pix, cartão,
 * dinheiro, boleto e sem pista), fiados legados pagos, pagamentos de
 * fiado e de pedidos. Fecha o dia 10/11/2026 (fechamento + trava) com
 * lançamentos sem lugar dentro dele, para a organização em dia fechado
 * ser exercitada de verdade.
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
  writeBatch,
} from "firebase/firestore";
import { writeFileSync } from "node:fs";

const app = initializeApp({
  apiKey: "dummy-api-key",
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
const iso = (civil) => `${civil}T12:00:00.000Z`;

// Gerador determinístico para o cenário ser reproduzível.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);
const pick = (list) => list[Math.floor(rand() * list.length)];
const cents = (min, max) => Math.round(min + rand() * (max - min)) * 100;

function civilAdd(civil, days) {
  const date = new Date(`${civil}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function endOfMonth(civil) {
  const [y, m] = civil.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// ── Configurações e produtos ──────────────────────────────────────────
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
  cardSettlementDays: 1,
  taxPercentage: 0,
  placeRules: [],
  updatedAt: now,
});

const products = [
  { id: "prod-caderno", name: "Caderno pautado", code: 101, costPriceCents: 1000, salePriceCents: 1800 },
  { id: "prod-caneta", name: "Caneta azul", code: 102, costPriceCents: 200, salePriceCents: 500 },
  { id: "prod-lapis", name: "Lápis de cor", code: 103, costPriceCents: 1200, salePriceCents: 2200 },
  { id: "prod-papel", name: "Papel sulfite A4", code: 104, costPriceCents: 1500, salePriceCents: 2500 },
];
for (const product of products) {
  await setDoc(doc(db, "products", product.id), {
    userId: uid,
    name: product.name,
    code: product.code,
    costPriceCents: product.costPriceCents,
    salePriceCents: product.salePriceCents,
    supplier: "Papelaria Central",
    stock: 50,
    createdAt: now,
    updatedAt: now,
  });
}

// ── Lançamentos ───────────────────────────────────────────────────────
const transactions = [];
const creditPayments = [];
const orders = [];
const orderPayments = [];
let txSeq = 0;

function baseTx(type, date, valueCents, paymentMethod, description, extra = {}) {
  txSeq += 1;
  return {
    id: `tx-${String(txSeq).padStart(4, "0")}`,
    userId: uid,
    type,
    valueCents,
    baseValueCents: valueCents,
    discountCents: 0,
    items: [],
    date,
    updatedAt: iso(date),
    paymentMethod,
    isPaid: true,
    paidAmountCents: valueCents,
    creditPaymentIds: [],
    markupApplied: false,
    markupCents: 0,
    description,
    ...extra,
  };
}

function saleTx(date, valueCents, paymentMethod, description) {
  const product = pick(products);
  return baseTx("sale", date, valueCents, paymentMethod, description, {
    items: [
      {
        productId: product.id,
        name: product.name,
        quantity: 1,
        unitPriceCents: valueCents,
        unitCostCents: product.costPriceCents,
      },
    ],
  });
}

const PIX_DESCRIPTIONS = [
  "Cliente pagou no pix",
  "Recebido por transferência",
  "Pix da mãe do aluno",
  "Caiu por TED",
  "Transferência do cliente",
];
const CARD_DESCRIPTIONS = [
  "Venda no cartão",
  "Passou na maquininha",
  "Cartão de crédito",
  "Pagou no débito",
  "Cartao da cliente",
];
const CASH_DESCRIPTIONS = [
  "Pagou em dinheiro",
  "Recebido em espécie",
  "Dinheiro vivo no balcão",
  "Pagou em especie",
];
const BOLETO_DESCRIPTIONS = [
  "Boleto do fornecedor",
  "Boleto de papel sulfite",
  "Boleto da gráfica",
];
const PLAIN_SALE_DESCRIPTIONS = [
  "Venda da tarde",
  "Caderno e caneta",
  "Material escolar",
  "Venda balcão",
  "Kit de desenho",
];
const PLAIN_SERVICE_DESCRIPTIONS = [
  "Serviço de impressão",
  "Cópias coloridas",
  "Encadernação",
  "Plastificação de documentos",
];
const PLAIN_OUT_DESCRIPTIONS = [
  "Compra de papel",
  "Pagamento do aluguel",
  "Material de escritório",
  "Papelaria Central",
  "Energia da loja",
];

// Histórico de 01/09 a 17/12/2026.
const startCivil = "2026-09-01";
for (let dayOffset = 0; dayOffset <= 107; dayOffset += 1) {
  const date = civilAdd(startCivil, dayOffset);
  const perDay = 1 + Math.floor(rand() * 2); // 1–2 lançamentos por dia
  for (let i = 0; i < perDay; i += 1) {
    const roll = rand();
    const value = cents(8, 120);
    if (roll < 0.52) {
      // Venda: maioria sem forma, com descrições misturadas
      const kind = rand();
      if (kind < 0.22) {
        transactions.push(saleTx(date, value, "nao_informado", pick(PIX_DESCRIPTIONS)));
      } else if (kind < 0.4) {
        transactions.push(saleTx(date, value, "outro", pick(CARD_DESCRIPTIONS)));
      } else if (kind < 0.55) {
        transactions.push(saleTx(date, value, "nao_informado", pick(CASH_DESCRIPTIONS)));
      } else if (kind < 0.8) {
        transactions.push(
          saleTx(date, value, rand() < 0.5 ? "nao_informado" : "outro", pick(PLAIN_SALE_DESCRIPTIONS))
        );
      } else {
        // Já organizado pela forma
        transactions.push(saleTx(date, value, pick(["pix", "dinheiro", "cartao"]), "Venda balcão"));
      }
    } else if (roll < 0.68) {
      const kind = rand();
      const description =
        kind < 0.3 ? pick(PIX_DESCRIPTIONS) : kind < 0.5 ? pick(CASH_DESCRIPTIONS) : pick(PLAIN_SERVICE_DESCRIPTIONS);
      transactions.push(
        baseTx("service", date, value, rand() < 0.7 ? "nao_informado" : "outro", description)
      );
    } else if (roll < 0.86) {
      const kind = rand();
      const description = kind < 0.4 ? pick(BOLETO_DESCRIPTIONS) : pick(PLAIN_OUT_DESCRIPTIONS);
      const type = rand() < 0.5 ? "purchase" : "payment";
      const tx = baseTx(type, date, value, rand() < 0.7 ? "nao_informado" : "outro", description);
      if (type === "purchase") {
        const product = pick(products);
        tx.items = [
          {
            productId: product.id,
            name: product.name,
            quantity: 1,
            unitPriceCents: value,
            unitCostCents: value,
          },
        ];
      }
      transactions.push(tx);
    } else if (roll < 0.93) {
      transactions.push(
        baseTx("payment", date, value, pick(["pix", "dinheiro"]), pick(PLAIN_OUT_DESCRIPTIONS))
      );
    } else {
      transactions.push(saleTx(date, value, pick(["pix", "dinheiro", "cartao"]), "Venda balcão"));
    }
  }
}

// Dia fechado (10/11/2026): garante lançamentos sem lugar dentro dele.
const CLOSED_DAY = "2026-11-10";
transactions.push(saleTx(CLOSED_DAY, 6000, "dinheiro", "Venda em dinheiro do dia"));
transactions.push(saleTx(CLOSED_DAY, 9000, "pix", "Venda pix do dia"));
transactions.push(saleTx(CLOSED_DAY, 4500, "nao_informado", "Cliente pagou no pix"));
transactions.push(baseTx("payment", CLOSED_DAY, 3000, "nao_informado", "Boleto do fornecedor"));
transactions.push(saleTx(CLOSED_DAY, 2500, "nao_informado", "Venda da tarde"));

// Fiados legados pagos (sem registro de pagamento): organizados pela venda.
const legacyCustomers = ["Maria Souza", "João Pereira", "Ana Lima", "Carlos Dias", "Fernanda Reis", "Paulo Melo"];
legacyCustomers.forEach((customerName, index) => {
  const saleDate = civilAdd("2026-10-03", index * 4);
  const cashDate = civilAdd(saleDate, 18);
  const base = cents(20, 80);
  const markup = Math.round((base * 10) / 100);
  const value = base + markup;
  const product = pick(products);
  transactions.push(
    baseTx("credit_sale", saleDate, value, "nao_informado", index % 2 === 0 ? "Fiado antigo pix" : "Fiado antigo", {
      baseValueCents: base,
      items: [
        {
          productId: product.id,
          name: product.name,
          quantity: 1,
          unitPriceCents: base,
          unitCostCents: product.costPriceCents,
        },
      ],
      customerName,
      isPaid: true,
      paidAmountCents: value,
      paidAt: cashDate,
      lastPaymentAt: cashDate,
      dueDate: endOfMonth(saleDate),
      markupApplied: true,
      markupCents: markup,
      markupPercentage: 10,
    })
  );
});

// Fiados com pagamento registrado (pagamento "outro", sem lugar).
["Beatriz Alves", "Rafael Costa", "Juliana Prado"].forEach((customerName, index) => {
  const saleDate = civilAdd("2026-11-05", index * 6);
  const payDate = civilAdd(saleDate, 9);
  const base = cents(30, 90);
  const markup = Math.round((base * 10) / 100);
  const value = base + markup;
  const paid = Math.round(value / 2);
  const product = pick(products);
  const sale = baseTx("credit_sale", saleDate, value, "outro", "Fiado da loja", {
    baseValueCents: base,
    items: [
      {
        productId: product.id,
        name: product.name,
        quantity: 1,
        unitPriceCents: base,
        unitCostCents: product.costPriceCents,
      },
    ],
    customerName,
    isPaid: false,
    paidAmountCents: paid,
    lastPaymentAt: payDate,
    dueDate: endOfMonth(saleDate),
    markupApplied: true,
    markupCents: markup,
    markupPercentage: 10,
  });
  const paymentId = `cp-${index + 1}`;
  sale.creditPaymentIds = [paymentId];
  transactions.push(sale);
  creditPayments.push({
    id: paymentId,
    userId: uid,
    customerName,
    amountCents: paid,
    date: payDate,
    paymentMethod: index === 0 ? "pix" : "outro",
    allocations: [
      {
        transactionId: sale.id,
        amountCents: paid,
        description: product.name,
        remainingAfterCents: value - paid,
      },
    ],
    allocationTransactionIds: [sale.id],
    remainingAfterCents: value - paid,
    status: "active",
    createdAt: iso(payDate),
    updatedAt: iso(payDate),
  });
});

// Fiados em aberto (não são movimento de dinheiro).
["Lucas Ferreira", "Mariana Gomes"].forEach((customerName, index) => {
  const saleDate = civilAdd("2026-12-02", index * 3);
  const base = cents(25, 60);
  const markup = Math.round((base * 10) / 100);
  const product = pick(products);
  transactions.push(
    baseTx("credit_sale", saleDate, base + markup, "fiado", "Fiado em aberto", {
      baseValueCents: base,
      items: [
        {
          productId: product.id,
          name: product.name,
          quantity: 1,
          unitPriceCents: base,
          unitCostCents: product.costPriceCents,
        },
      ],
      customerName,
      isPaid: false,
      paidAmountCents: 0,
      dueDate: endOfMonth(saleDate),
      markupApplied: true,
      markupCents: markup,
      markupPercentage: 10,
    })
  );
});

// Pedidos da gráfica com pagamentos (maioria "outro").
const orderSeeds = [
  { title: "Convites de formatura", customerName: "Ana Lima" },
  { title: "Banner da feira", customerName: "Carlos Dias" },
  { title: "Cartões de visita", customerName: "Fernanda Reis" },
  { title: "Apostilas do curso", customerName: "Paulo Melo" },
  { title: "Etiquetas personalizadas", customerName: "Maria Souza" },
];
orderSeeds.forEach((seed, index) => {
  const orderId = `ped-${index + 1}`;
  const total = cents(80, 240);
  const deposit = Math.round(total / 2);
  const balance = total - deposit;
  const depositDate = civilAdd("2026-10-20", index * 7);
  const balanceDate = civilAdd(depositDate, 6);
  const depositId = `op-${index + 1}a`;
  const balanceId = `op-${index + 1}b`;
  orders.push({
    id: orderId,
    userId: uid,
    customerName: seed.customerName,
    title: seed.title,
    items: [{ description: seed.title, quantity: 1, unitPriceCents: total }],
    totalCents: total,
    deliveryDate: civilAdd(balanceDate, 3),
    status: "entregue",
    paidAmountCents: total,
    paymentIds: [depositId, balanceId],
    lastPaymentAt: balanceDate,
    deliveredAt: civilAdd(balanceDate, 2),
    createdAt: iso(depositDate),
    updatedAt: iso(balanceDate),
  });
  orderPayments.push({
    id: depositId,
    userId: uid,
    orderId,
    customerName: seed.customerName,
    orderTitle: seed.title,
    amountCents: deposit,
    date: depositDate,
    paymentMethod: index === 0 ? "pix" : "outro",
    remainingAfterCents: balance,
    isDeposit: true,
    status: "active",
    createdAt: iso(depositDate),
    updatedAt: iso(depositDate),
  });
  orderPayments.push({
    id: balanceId,
    userId: uid,
    orderId,
    customerName: seed.customerName,
    orderTitle: seed.title,
    amountCents: balance,
    date: balanceDate,
    paymentMethod: index === 1 ? "dinheiro" : "outro",
    remainingAfterCents: 0,
    isDeposit: false,
    status: "active",
    createdAt: iso(balanceDate),
    updatedAt: iso(balanceDate),
  });
});

// ── Gravação (antes da trava existir) ─────────────────────────────────
async function writeAll(collectionName, docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    for (const item of docs.slice(i, i + 400)) {
      const { id, ...data } = item;
      batch.set(doc(db, collectionName, id), data);
    }
    await batch.commit();
  }
  console.log(`${collectionName}: ${docs.length} documentos`);
}

await writeAll("transactions", transactions);
await writeAll("creditPayments", creditPayments);
await writeAll("orders", orders);
await writeAll("orderPayments", orderPayments);

// ── Fechamento do dia 10/11/2026 ──────────────────────────────────────
// Totais espelham computeDaySummary/placeDayMovements do app para o dia.
function cashMethod(method) {
  return ["pix", "dinheiro", "cartao", "outro"].includes(method) ? method : "nao_informado";
}
function placeOf(method) {
  return method === "dinheiro" ? "gaveta" : method === "pix" ? "conta" : method === "cartao" ? "maquininha" : "nao_informado";
}

const METHODS = ["pix", "dinheiro", "cartao", "outro", "nao_informado"];
const SOURCES = ["vendas", "servicos", "fiados", "pedidos_sinais", "pedidos_saldos", "aportes"];
const zeroMethods = () => Object.fromEntries(METHODS.map((m) => [m, 0]));
const zeroSources = () => Object.fromEntries(SOURCES.map((s) => [s, 0]));

const totals = {
  inflowByMethod: zeroMethods(),
  inflowBySource: zeroSources(),
  inflowByMethodSource: Object.fromEntries(METHODS.map((m) => [m, zeroSources()])),
  outflowByMethod: zeroMethods(),
  netByMethod: zeroMethods(),
  totalInflowCents: 0,
  operationalInflowCents: 0,
  aportesCents: 0,
  totalOutflowCents: 0,
  netCents: 0,
  expectedCashCents: 0,
  fiadoSoldCents: 0,
  fiadoSoldCount: 0,
  fiadoSoldRemainingCents: 0,
  entriesCount: 0,
};
let contaIn = 0;
let contaOut = 0;

function addInflow(method, source, value) {
  const m = cashMethod(method);
  totals.inflowByMethod[m] += value;
  totals.inflowBySource[source] += value;
  totals.inflowByMethodSource[m][source] += value;
  if (placeOf(method) === "conta") contaIn += value;
}

for (const t of transactions) {
  if (t.date !== CLOSED_DAY || t.type === "adjustment") continue;
  totals.entriesCount += 1;
  if (t.type === "sale") addInflow(t.paymentMethod, "vendas", t.valueCents);
  else if (t.type === "service") addInflow(t.paymentMethod, "servicos", t.valueCents);
  else if (t.type === "aporte") addInflow(t.paymentMethod, "aportes", t.valueCents);
  else if (t.type === "purchase" || t.type === "payment") {
    totals.outflowByMethod[cashMethod(t.paymentMethod)] += t.valueCents;
    if (placeOf(t.paymentMethod) === "conta") contaOut += t.valueCents;
  } else if (t.type === "credit_sale" || t.type === "credit_service") {
    totals.fiadoSoldCents += t.valueCents;
    totals.fiadoSoldCount += 1;
    totals.fiadoSoldRemainingCents += Math.max(t.valueCents - t.paidAmountCents, 0);
  }
}
const allocated = new Map();
for (const p of creditPayments) {
  if (p.status !== "active") continue;
  if (p.date === CLOSED_DAY) {
    totals.entriesCount += 1;
    addInflow(p.paymentMethod, "fiados", p.amountCents);
  }
  for (const a of p.allocations) {
    allocated.set(a.transactionId, (allocated.get(a.transactionId) ?? 0) + a.amountCents);
  }
}
for (const t of transactions) {
  if (t.type !== "credit_sale" && t.type !== "credit_service") continue;
  const legacyPaid = t.paidAmountCents - (allocated.get(t.id) ?? 0);
  if (legacyPaid <= 0) continue;
  const cashDate = t.lastPaymentAt ?? t.paidAt ?? t.date;
  if (cashDate === CLOSED_DAY) addInflow(t.paymentMethod, "fiados", legacyPaid);
}
for (const p of orderPayments) {
  if (p.status !== "active" || p.date !== CLOSED_DAY) continue;
  totals.entriesCount += 1;
  addInflow(p.paymentMethod, p.isDeposit ? "pedidos_sinais" : "pedidos_saldos", p.amountCents);
}
for (const m of METHODS) {
  totals.netByMethod[m] = totals.inflowByMethod[m] - totals.outflowByMethod[m];
  totals.totalInflowCents += totals.inflowByMethod[m];
  totals.totalOutflowCents += totals.outflowByMethod[m];
}
totals.aportesCents = totals.inflowBySource.aportes;
totals.operationalInflowCents = totals.totalInflowCents - totals.aportesCents;
totals.netCents = totals.totalInflowCents - totals.totalOutflowCents;
totals.expectedCashCents = totals.netByMethod.dinheiro;
const accountExpectedCents = contaIn - contaOut;

const closingId = `${uid}__${CLOSED_DAY}`;
const closingBatch = writeBatch(db);
closingBatch.set(doc(db, "cashClosings", closingId), {
  userId: uid,
  date: CLOSED_DAY,
  totals,
  expectedCashCents: totals.expectedCashCents,
  countedCashCents: totals.expectedCashCents,
  differenceCents: 0,
  accountExpectedCents,
  countedAccountCents: accountExpectedCents,
  accountDifferenceCents: 0,
  closedAt: `${CLOSED_DAY}T23:00:00.000Z`,
  corrected: false,
  correctionIds: [],
  corrections: [],
  createdAt: `${CLOSED_DAY}T23:00:00.000Z`,
  updatedAt: `${CLOSED_DAY}T23:00:00.000Z`,
});
closingBatch.set(doc(db, "cashClosingLocks", uid), {
  userId: uid,
  lockedThrough: CLOSED_DAY,
  updatedAt: `${CLOSED_DAY}T23:00:00.000Z`,
});
await closingBatch.commit();
console.log(`Dia ${CLOSED_DAY} fechado (esperado na gaveta ${totals.expectedCashCents}, conta ${accountExpectedCents}).`);

// ── Resumo esperado para a verificação ────────────────────────────────
function movementCount() {
  let count = 0;
  for (const t of transactions) {
    if (["sale", "service", "aporte", "purchase", "payment"].includes(t.type)) count += 1;
  }
  const alloc = new Map();
  for (const p of creditPayments) {
    if (p.status !== "active") continue;
    count += 1;
    for (const a of p.allocations) alloc.set(a.transactionId, (alloc.get(a.transactionId) ?? 0) + a.amountCents);
  }
  for (const t of transactions) {
    if (t.type !== "credit_sale" && t.type !== "credit_service") continue;
    if (t.paidAmountCents - (alloc.get(t.id) ?? 0) > 0) count += 1;
  }
  for (const p of orderPayments) if (p.status === "active") count += 1;
  return count;
}

const summary = {
  uid,
  email: EMAIL,
  closedDay: CLOSED_DAY,
  closingId,
  movements: movementCount(),
  transactions: transactions.length,
  creditPayments: creditPayments.length,
  orderPayments: orderPayments.length,
};
writeFileSync("/tmp/organizar-seed.json", JSON.stringify(summary, null, 2));
console.log("Resumo:", JSON.stringify(summary));
console.log("Seed de organizar lugares concluído.");

process.exit(0);
