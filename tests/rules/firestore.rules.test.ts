import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, deleteField } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let testEnv: RulesTestEnvironment;

const product = (userId: string) => ({
  name: "Caderno pautado",
  code: 1,
  costPrice: 5,
  salePrice: 10,
  supplier: "Papelaria Central",
  stock: 20,
  userId,
});

const transaction = (userId: string) => ({
  type: "sale",
  value: 25,
  userId,
  date: "2026-12-14T12:00:00.000Z",
  items: [{ productId: "p1", name: "Caderno", quantity: 1, unitPrice: 25 }],
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-finmanager",
    firestore: {
      rules: readFileSync(resolve("firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe("firestore.rules — dono-only", () => {
  it("dono cria, lê, atualiza e apaga o próprio produto", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "products", "p1"), product("dono-1")));
    await assertSucceeds(getDoc(doc(db, "products", "p1")));
    await assertSucceeds(
      updateDoc(doc(db, "products", "p1"), { stock: 19 })
    );
    await assertSucceeds(deleteDoc(doc(db, "products", "p1")));
  });

  it("outra conta não lê, não altera e não apaga", async () => {
    const dono = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(dono, "products", "p1"), product("dono-1")));

    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "products", "p1")));
    await assertFails(updateDoc(doc(outra, "products", "p1"), { stock: 0 }));
    await assertFails(deleteDoc(doc(outra, "products", "p1")));
  });

  it("anônimo não acessa nada", async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, "products", "p1")));
    await assertFails(setDoc(doc(anon, "products", "p1"), product("dono-1")));
  });

  it("escrita sem dono ou com dono alheio é recusada", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const semDono = { ...product("dono-1") } as Record<string, unknown>;
    delete semDono.userId;
    await assertFails(setDoc(doc(db, "products", "p2"), semDono));
    await assertFails(setDoc(doc(db, "products", "p3"), product("outra")));
  });

  it("dono não pode transferir o documento para outra conta", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "products", "p1"), product("dono-1")));
    await assertFails(updateDoc(doc(db, "products", "p1"), { userId: "outra" }));
  });

  it("validação: preço negativo e tipo de transação inválido são recusados", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertFails(
      setDoc(doc(db, "products", "p1"), { ...product("dono-1"), salePrice: -1 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "t1"), {
        ...transaction("dono-1"),
        type: "tipo-inventado",
      })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "t2"), { ...transaction("dono-1"), value: -5 })
    );
  });

  it("transação válida do dono é aceita; cliente de outra conta, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(
      setDoc(doc(db, "transactions", "t1"), transaction("dono-1"))
    );
    await assertSucceeds(
      setDoc(doc(db, "customers", "c1"), { name: "Maria", userId: "dono-1" })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "customers", "c1")));
    await assertFails(getDoc(doc(outra, "transactions", "t1")));
  });

  it("coleção desconhecida é negada por padrão", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertFails(
      setDoc(doc(db, "colecao-inventada", "x1"), { userId: "dono-1" })
    );
  });

  it("produto em centavos inteiros é aceito; centavo quebrado ou negativo, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const centsProduct = {
      name: "Caderno pautado",
      costPriceCents: 500,
      salePriceCents: 1000,
      stock: 20,
      userId: "dono-1",
    };
    await assertSucceeds(setDoc(doc(db, "products", "pc1"), centsProduct));
    await assertFails(
      setDoc(doc(db, "products", "pc2"), { ...centsProduct, salePriceCents: 10.5 })
    );
    await assertFails(
      setDoc(doc(db, "products", "pc3"), { ...centsProduct, costPriceCents: -1 })
    );
  });

  it("transação em centavos com forma de pagamento é aceita; forma inválida, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const centsTx = {
      type: "credit_sale",
      valueCents: 2750,
      baseValueCents: 2500,
      markupCents: 250,
      markupApplied: true,
      discountCents: 0,
      paymentMethod: "fiado",
      isPaid: false,
      userId: "dono-1",
      date: "2026-12-14",
      items: [
        { productId: "p1", name: "Caderno", quantity: 1, unitPriceCents: 2500, unitCostCents: 500 },
      ],
    };
    await assertSucceeds(setDoc(doc(db, "transactions", "tc1"), centsTx));
    await assertFails(
      setDoc(doc(db, "transactions", "tc2"), { ...centsTx, paymentMethod: "cheque" })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "tc3"), { ...centsTx, valueCents: 27.5 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "tc4"), { ...centsTx, valueCents: 0 })
    );
    // Ajuste de estoque pode ter valor zero.
    await assertSucceeds(
      setDoc(doc(db, "transactions", "tc5"), {
        type: "adjustment",
        valueCents: 0,
        baseValueCents: 0,
        paymentMethod: "nao_informado",
        userId: "dono-1",
        date: "2026-12-14",
        items: [{ productId: "p1", name: "Caderno", quantity: -1, unitPriceCents: 0 }],
      })
    );
  });

  it("fiado com vencimento, recebido parcial e percentual é aceito; abusos, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const fiadoTx = {
      type: "credit_sale",
      valueCents: 11000,
      baseValueCents: 10000,
      markupCents: 1000,
      markupApplied: true,
      markupPercentage: 10,
      paidAmountCents: 4000,
      creditPaymentIds: ["pay1"],
      dueDate: "2026-12-31",
      lastPaymentAt: "2026-12-12",
      paymentMethod: "pix",
      isPaid: false,
      userId: "dono-1",
      date: "2026-12-10",
      customerName: "Maria Souza",
    };
    await assertSucceeds(setDoc(doc(db, "transactions", "tf1"), fiadoTx));
    await assertFails(
      setDoc(doc(db, "transactions", "tf2"), { ...fiadoTx, paidAmountCents: -1 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "tf3"), { ...fiadoTx, markupPercentage: 150 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "tf4"), { ...fiadoTx, dueDate: 20261231 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "tf5"), {
        ...fiadoTx,
        creditPaymentIds: Array.from({ length: 501 }, (_, i) => `p${i}`),
      })
    );
  });

  it("pagamento de fiado: dono grava e desfaz; outra conta não toca", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const payment = {
      userId: "dono-1",
      customerName: "Maria Souza",
      amountCents: 980,
      date: "2026-12-15",
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: "tf1",
          amountCents: 980,
          description: "2× Caderno",
          remainingAfterCents: 1000,
        },
      ],
      remainingAfterCents: 1000,
      status: "active",
      createdAt: "2026-12-15T12:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "creditPayments", "pay1"), payment));
    await assertSucceeds(
      updateDoc(doc(db, "creditPayments", "pay1"), {
        status: "reversed",
        reversedAt: "2026-12-15T13:00:00.000Z",
      })
    );
    await assertFails(
      setDoc(doc(db, "creditPayments", "pay2"), { ...payment, amountCents: 0 })
    );
    await assertFails(
      setDoc(doc(db, "creditPayments", "pay3"), { ...payment, allocations: [] })
    );
    await assertFails(
      setDoc(doc(db, "creditPayments", "pay4"), {
        ...payment,
        paymentMethod: "fiado",
      })
    );
    await assertFails(
      setDoc(doc(db, "creditPayments", "pay5"), { ...payment, status: "pendente" })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "creditPayments", "pay1")));
    await assertFails(deleteDoc(doc(outra, "creditPayments", "pay1")));
    await assertSucceeds(deleteDoc(doc(db, "creditPayments", "pay1")));
  });

  it("cobrança de WhatsApp registrada é dono-only e validada", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const charge = {
      userId: "dono-1",
      customerName: "Maria Souza",
      sentAt: "2026-12-15T12:00:00.000Z",
      templateKind: "gentle",
      totalCents: 11000,
      dueDate: "2026-12-31",
      phone: "5585999990001",
    };
    await assertSucceeds(setDoc(doc(db, "fiadoCharges", "ch1"), charge));
    await assertFails(
      setDoc(doc(db, "fiadoCharges", "ch2"), { ...charge, templateKind: "ameaca" })
    );
    await assertFails(
      setDoc(doc(db, "fiadoCharges", "ch3"), { ...charge, totalCents: -5 })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "fiadoCharges", "ch1")));
  });

  it("configurações vivem em settings/{uid}: leitura inicial e dono-only", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const settings = {
      userId: "dono-1",
      shopName: "Lojinha da Escola",
      pixKey: "loja@exemplo.com",
      creditMarkupPercentage: 10,
      gentleTemplate: "Olá, {nome}!",
      overdueTemplate: "Olá, {nome}! Venceu.",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    // Primeira leitura (documento ainda não existe) não pode dar erro de permissão.
    await assertSucceeds(getDoc(doc(db, "settings", "dono-1")));
    await assertSucceeds(setDoc(doc(db, "settings", "dono-1"), settings));
    await assertSucceeds(getDoc(doc(db, "settings", "dono-1")));
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        creditMarkupPercentage: 101,
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), { ...settings, gentleTemplate: "" })
    );
    // ID diferente do uid não grava, mesmo com userId próprio no corpo.
    await assertFails(setDoc(doc(db, "settings", "outro-id"), settings));
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "settings", "dono-1")));
    await assertFails(setDoc(doc(outra, "settings", "dono-1"), settings));
    await assertSucceeds(deleteDoc(doc(db, "settings", "dono-1")));
  });

  it("pedido da gráfica: dono grava e avança; outra conta não toca", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const order = {
      userId: "dono-1",
      customerId: "c1",
      customerName: "Maria Souza",
      title: "20 copos personalizados",
      items: [
        { description: "Copo personalizado", quantity: 20, unitPriceCents: 1000 },
      ],
      totalCents: 20000,
      costCents: 8000,
      paidAmountCents: 0,
      paymentIds: [],
      deliveryDate: "2026-12-20",
      status: "novo",
      createdAt: "2026-12-15T12:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "orders", "ord1"), order));
    // O recebido só anda junto do pagamento no mesmo lote (é assim que
    // o app registra sinal/saldo); edição direta do recebido, não.
    await assertFails(
      updateDoc(doc(db, "orders", "ord1"), { paidAmountCents: 10000 })
    );
    const depositBatch = writeBatch(db);
    depositBatch.set(doc(db, "orderPayments", "opay1"), {
      userId: "dono-1",
      orderId: "ord1",
      customerId: "c1",
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados",
      amountCents: 10000,
      date: "2026-12-15",
      paymentMethod: "pix",
      remainingAfterCents: 10000,
      isDeposit: true,
      status: "active",
      createdAt: "2026-12-15T12:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    });
    depositBatch.update(doc(db, "orders", "ord1"), {
      status: "em_producao",
      paidAmountCents: 10000,
      paymentIds: ["opay1"],
      lastPaymentAt: "2026-12-15",
      cashMovementDate: "2026-12-15",
      cashMovementPaymentId: "opay1",
    });
    await assertSucceeds(depositBatch.commit());
    const settleBatch = writeBatch(db);
    settleBatch.set(doc(db, "orderPayments", "opay2"), {
      userId: "dono-1",
      orderId: "ord1",
      customerId: "c1",
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados",
      amountCents: 10000,
      date: "2026-12-20",
      paymentMethod: "pix",
      remainingAfterCents: 0,
      isDeposit: false,
      status: "active",
      createdAt: "2026-12-20T12:00:00.000Z",
      updatedAt: "2026-12-20T12:00:00.000Z",
    });
    settleBatch.update(doc(db, "orders", "ord1"), {
      paidAmountCents: 20000,
      paymentIds: ["opay1", "opay2"],
      lastPaymentAt: "2026-12-20",
      cashMovementDate: "2026-12-20",
      cashMovementPaymentId: "opay2",
    });
    await assertSucceeds(settleBatch.commit());
    await assertSucceeds(
      updateDoc(doc(db, "orders", "ord1"), {
        status: "entregue",
        deliveredAt: "2026-12-20",
        lastReadyNoticeAt: "2026-12-19T12:00:00.000Z",
      })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord2"), { ...order, status: "voando" })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord3"), { ...order, paidAmountCents: 20001 })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord4"), { ...order, totalCents: 0 })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord5"), { ...order, deliveryDate: "20/12/2026" })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord6"), { ...order, items: "não é lista" })
    );
    await assertFails(
      setDoc(doc(db, "orders", "ord7"), {
        ...order,
        paymentIds: Array.from({ length: 501 }, (_, i) => `p${i}`),
      })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "orders", "ord1")));
    await assertFails(setDoc(doc(outra, "orders", "ord8"), order));
    await assertFails(deleteDoc(doc(outra, "orders", "ord1")));
    await assertSucceeds(deleteDoc(doc(db, "orders", "ord1")));
  });

  it("pagamento de pedido: dono grava e desfaz; inválido e alheio, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const payment = {
      userId: "dono-1",
      orderId: "ord1",
      customerId: "c1",
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados",
      amountCents: 10000,
      date: "2026-12-15",
      paymentMethod: "pix",
      remainingAfterCents: 10000,
      isDeposit: true,
      status: "active",
      createdAt: "2026-12-15T12:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "orderPayments", "opay1"), payment));
    await assertSucceeds(
      updateDoc(doc(db, "orderPayments", "opay1"), {
        status: "reversed",
        reversedAt: "2026-12-15T13:00:00.000Z",
      })
    );
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay2"), { ...payment, amountCents: 0 })
    );
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay3"), { ...payment, amountCents: 10.5 })
    );
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay4"), {
        ...payment,
        paymentMethod: "cheque",
      })
    );
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay5"), { ...payment, status: "pago" })
    );
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay6"), { ...payment, isDeposit: "sim" })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "orderPayments", "opay1")));
    await assertFails(deleteDoc(doc(outra, "orderPayments", "opay1")));
    await assertSucceeds(deleteDoc(doc(db, "orderPayments", "opay1")));
  });

  it("movimentações entre lugares são validadas e dono-only", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const deposit = {
      userId: "dono-1",
      kind: "deposito",
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 6000,
      feeCents: 0,
      date: "2026-12-15",
      status: "active",
      createdAt: "2026-12-15T12:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "moneyTransfers", "mt1"), deposit));
    await assertSucceeds(
      setDoc(doc(db, "moneyTransfers", "mt2"), {
        ...deposit,
        kind: "liquidacao",
        fromPlace: "maquininha",
        amountCents: 19200,
        feeCents: 800,
        sourceKind: "transaction",
        sourceId: "v3",
      })
    );
    await assertFails(
      setDoc(doc(db, "moneyTransfers", "mt3"), { ...deposit, toPlace: "gaveta" })
    );
    await assertFails(
      setDoc(doc(db, "moneyTransfers", "mt4"), { ...deposit, feeCents: 100 })
    );
    await assertFails(
      setDoc(doc(db, "moneyTransfers", "mt5"), { ...deposit, amountCents: 0 })
    );
    await assertFails(
      setDoc(doc(db, "moneyTransfers", "mt6"), { ...deposit, kind: "saque" })
    );
    // Ajuste inicial dos lugares: válido sem taxa; com taxa, não.
    await assertSucceeds(
      setDoc(doc(db, "moneyTransfers", "mt7"), {
        ...deposit,
        kind: "ajuste_inicial",
        fromPlace: "conta",
        toPlace: "gaveta",
        note: "Ajuste inicial dos lugares",
      })
    );
    await assertFails(
      setDoc(doc(db, "moneyTransfers", "mt8"), {
        ...deposit,
        kind: "ajuste_inicial",
        fromPlace: "conta",
        toPlace: "gaveta",
        feeCents: 100,
      })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "moneyTransfers", "mt1")));
    await assertFails(
      setDoc(doc(outra, "moneyTransfers", "mt9"), {
        ...deposit,
        kind: "ajuste_inicial",
        fromPlace: "conta",
        toPlace: "maquininha",
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, "moneyTransfers", "mt1"), {
        status: "reversed",
        reversedAt: "2026-12-15T13:00:00.000Z",
      })
    );
  });

  it("mensagem de pedido pronto nas configurações é validada", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const settings = {
      userId: "dono-1",
      shopName: "Lojinha da Escola",
      pixKey: "loja@exemplo.com",
      creditMarkupPercentage: 10,
      gentleTemplate: "Olá, {nome}!",
      overdueTemplate: "Olá, {nome}! Venceu.",
      orderReadyTemplate:
        "Olá, {nome}! Seu pedido ({pedido}) está pronto. {saldo} {pix}",
      updatedAt: "2026-12-15T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "settings", "dono-1"), settings));
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        orderReadyTemplate: "x".repeat(2001),
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        orderReadyTemplate: "",
      })
    );
  });

  it("campos de precificação nas configurações são validados", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const settings = {
      userId: "dono-1",
      shopName: "Lojinha da Escola",
      pixKey: "loja@exemplo.com",
      creditMarkupPercentage: 10,
      gentleTemplate: "Olá, {nome}!",
      overdueTemplate: "Olá, {nome}! Venceu.",
      orderReadyTemplate:
        "Olá, {nome}! Seu pedido ({pedido}) está pronto. {saldo} {pix}",
      desiredMarginPercentage: 30,
      hourlyRateCents: 2500,
      monthlyFixedCostsCents: 80000,
      averageMonthlyRevenueCents: 533333,
      cardFeePercentage: 4,
      taxPercentage: 0,
      updatedAt: "2026-12-18T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "settings", "dono-1"), settings));
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        desiredMarginPercentage: 96,
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        hourlyRateCents: -1,
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        cardFeePercentage: 31,
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        monthlyFixedCostsCents: 10.5,
      })
    );
  });
});

describe("firestore.rules — fechamento de caixa e trava do dia", () => {
  const methods = ["pix", "dinheiro", "cartao", "outro", "nao_informado"] as const;
  const sources = [
    "vendas",
    "servicos",
    "fiados",
    "pedidos_sinais",
    "pedidos_saldos",
    "aportes",
  ] as const;

  const totals = (dinheiroServicos: number, entriesCount: number) => {
    const byMethodSource = Object.fromEntries(
      methods.map((m) => [
        m,
        Object.fromEntries(
          sources.map((s) => [
            s,
            m === "dinheiro" && s === "servicos" ? dinheiroServicos : 0,
          ])
        ),
      ])
    );
    return {
      inflowByMethod: { pix: 0, dinheiro: dinheiroServicos, cartao: 0, outro: 0, nao_informado: 0 },
      outflowByMethod: { pix: 0, dinheiro: 0, cartao: 0, outro: 0, nao_informado: 0 },
      netByMethod: { pix: 0, dinheiro: dinheiroServicos, cartao: 0, outro: 0, nao_informado: 0 },
      inflowBySource: {
        vendas: 0,
        servicos: dinheiroServicos,
        fiados: 0,
        pedidos_sinais: 0,
        pedidos_saldos: 0,
        aportes: 0,
      },
      inflowByMethodSource: byMethodSource,
      totalInflowCents: dinheiroServicos,
      operationalInflowCents: dinheiroServicos,
      totalOutflowCents: 0,
      netCents: dinheiroServicos,
      expectedCashCents: dinheiroServicos,
      fiadoSoldCents: 0,
      fiadoSoldCount: 0,
      entriesCount,
    };
  };

  const closingDoc = (extra: Record<string, unknown> = {}) => ({
    userId: "dono-1",
    date: "2026-12-10",
    totals: totals(5000, 1),
    expectedCashCents: 5000,
    countedCashCents: 5000,
    differenceCents: 0,
    closedAt: "2026-12-10T20:00:00.000Z",
    corrected: false,
    correctionIds: [],
    corrections: [],
    createdAt: "2026-12-10T20:00:00.000Z",
    updatedAt: "2026-12-10T20:00:00.000Z",
    ...extra,
  });

  const lockDoc = (extra: Record<string, unknown> = {}) => ({
    userId: "dono-1",
    lockedThrough: "2026-12-10",
    updatedAt: "2026-12-10T20:00:00.000Z",
    ...extra,
  });

  const serviceTx = (date: string, extra: Record<string, unknown> = {}) => ({
    type: "service",
    valueCents: 5000,
    baseValueCents: 5000,
    discountCents: 0,
    markupCents: 0,
    markupApplied: false,
    paymentMethod: "dinheiro",
    isPaid: true,
    userId: "dono-1",
    date,
    description: "Serviço",
    items: [],
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    ...extra,
  });

  const fiadoSale = (extra: Record<string, unknown> = {}) => ({
    type: "credit_service",
    valueCents: 10000,
    baseValueCents: 10000,
    discountCents: 0,
    markupCents: 0,
    markupApplied: true,
    markupPercentage: 0,
    paidAmountCents: 0,
    creditPaymentIds: [],
    allocationTransactionIds: [],
    dueDate: "2026-12-31",
    lastPaymentAt: "",
    paymentMethod: "fiado",
    isPaid: false,
    userId: "dono-1",
    date: "2026-12-10",
    customerName: "Maria Souza",
    description: "Serviço fiado",
    items: [],
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    ...extra,
  });

  async function closeDay10(db: Parameters<typeof doc>[0]) {
    const batch = writeBatch(db);
    batch.set(doc(db, "cashClosings", "dono-1__2026-12-10"), closingDoc());
    batch.set(doc(db, "cashClosingLocks", "dono-1"), lockDoc());
    await assertSucceeds(batch.commit());
  }

  const correctionDoc = (
    id: string,
    targetIds: string[],
    extra: Record<string, unknown> = {}
  ) => ({
    userId: "dono-1",
    closingDate: "2026-12-10",
    affectedClosingIds: ["dono-1__2026-12-10"],
    affectedDates: ["2026-12-10"],
    targetIds,
    targetCollections: ["transactions"],
    action: "transaction_created",
    summary: "Lançamento criado em dia fechado",
    changes: [{ label: "Lançamento criado", before: "—", after: "Serviço" }],
    reason: "venda esquecida da manhã",
    createdAt: "2026-12-11T09:00:00.000Z",
    ...extra,
    id,
  });

  const correctedClosing = (
    correctionIds: string[],
    dinheiroServicos: number,
    entriesCount: number
  ) => ({
    totals: totals(dinheiroServicos, entriesCount),
    expectedCashCents: dinheiroServicos,
    differenceCents: 5000 - dinheiroServicos,
    corrected: true,
    correctionIds,
    corrections: correctionIds.map((id) => ({
      id,
      action: "transaction_created",
      summary: "Lançamento criado em dia fechado",
      reason: "venda esquecida da manhã",
      changes: [{ label: "Lançamento criado", before: "—", after: "Serviço" }],
      createdAt: "2026-12-11T09:00:00.000Z",
    })),
    lastCorrectionId: correctionIds[correctionIds.length - 1],
    updatedAt: "2026-12-11T09:00:00.000Z",
  });

  it("fecha o dia gravando fechamento e trava juntos; validações seguram", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    // Sem a trava no mesmo lote, não fecha.
    await assertFails(
      setDoc(doc(db, "cashClosings", "dono-1__2026-12-10"), closingDoc())
    );
    // Aritmética errada não passa.
    const badBatch = writeBatch(db);
    badBatch.set(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      closingDoc({ differenceCents: 100 })
    );
    badBatch.set(doc(db, "cashClosingLocks", "dono-1"), lockDoc());
    await assertFails(badBatch.commit());
    // Diferença sem observação não passa.
    const noNoteBatch = writeBatch(db);
    noNoteBatch.set(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      closingDoc({ countedCashCents: 4500, differenceCents: -500 })
    );
    noNoteBatch.set(doc(db, "cashClosingLocks", "dono-1"), lockDoc());
    await assertFails(noNoteBatch.commit());
    // ID fora do padrão dono__data não passa.
    const badIdBatch = writeBatch(db);
    badIdBatch.set(doc(db, "cashClosings", "qualquer-id"), closingDoc());
    badIdBatch.set(doc(db, "cashClosingLocks", "dono-1"), lockDoc());
    await assertFails(badIdBatch.commit());

    await closeDay10(db);
    await assertSucceeds(getDoc(doc(db, "cashClosings", "dono-1__2026-12-10")));
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "cashClosings", "dono-1__2026-12-10")));
    await assertFails(getDoc(doc(outra, "cashClosingLocks", "dono-1")));
  });

  it("ler dia ainda não fechado e trava inexistente passa para a própria conta", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(getDoc(doc(db, "cashClosings", "dono-1__2026-12-10")));
    await assertSucceeds(getDoc(doc(db, "cashClosingLocks", "dono-1")));
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "cashClosings", "dono-1__2026-12-10")));
    await assertFails(getDoc(doc(outra, "cashClosingLocks", "dono-1")));
  });

  it("escrita direta em dia fechado é recusada; em dia aberto, passa", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "t1"), serviceTx("2026-12-10")));
    await closeDay10(db);

    await assertFails(setDoc(doc(db, "transactions", "t2"), serviceTx("2026-12-10")));
    await assertFails(setDoc(doc(db, "transactions", "t3"), serviceTx("2026-12-09")));
    await assertSucceeds(setDoc(doc(db, "transactions", "t4"), serviceTx("2026-12-12")));
    await assertFails(updateDoc(doc(db, "transactions", "t1"), { valueCents: 6000 }));
    await assertFails(updateDoc(doc(db, "transactions", "t1"), { date: "2026-12-12" }));
    await assertFails(deleteDoc(doc(db, "transactions", "t1")));
    // Marcador de correção sem o lote de correção também não passa.
    await assertFails(
      setDoc(
        doc(db, "transactions", "t5"),
        serviceTx("2026-12-10", { cashClosingCorrectionId: "corr-fantasma" })
      )
    );
  });

  it("correção completa (documento + fechamento + trava + marcador) passa", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await closeDay10(db);

    const batch = writeBatch(db);
    batch.set(
      doc(db, "cashClosingCorrections", "corr-1"),
      correctionDoc("corr-1", ["t-novo"])
    );
    batch.update(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      correctedClosing(["corr-1"], 6000, 2)
    );
    batch.update(doc(db, "cashClosingLocks", "dono-1"), {
      lastCorrectionId: "corr-1",
      updatedAt: "2026-12-11T09:00:00.000Z",
    });
    batch.set(
      doc(db, "transactions", "t-novo"),
      serviceTx("2026-12-10", {
        valueCents: 1000,
        baseValueCents: 1000,
        cashClosingCorrectionId: "corr-1",
      })
    );
    await assertSucceeds(batch.commit());

    // Excluir em dia fechado só com nova correção no lote.
    await assertFails(deleteDoc(doc(db, "transactions", "t-novo")));
    const deleteBatch = writeBatch(db);
    deleteBatch.set(
      doc(db, "cashClosingCorrections", "corr-2"),
      correctionDoc("corr-2", ["t-novo"], { action: "transaction_deleted" })
    );
    deleteBatch.update(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      correctedClosing(["corr-1", "corr-2"], 5000, 1)
    );
    deleteBatch.update(doc(db, "cashClosingLocks", "dono-1"), {
      lastCorrectionId: "corr-2",
      updatedAt: "2026-12-11T10:00:00.000Z",
    });
    deleteBatch.delete(doc(db, "transactions", "t-novo"));
    await assertSucceeds(deleteBatch.commit());

    // Correção não se edita depois.
    await assertFails(
      updateDoc(doc(db, "cashClosingCorrections", "corr-1"), { reason: "outro motivo" })
    );
  });

  it("pagamento em dia aberto baixa fiado de dia fechado; abuso, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "fiado-1"), fiadoSale()));
    await closeDay10(db);

    const payment = {
      userId: "dono-1",
      customerName: "Maria Souza",
      amountCents: 1000,
      date: "2026-12-12",
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: "fiado-1",
          amountCents: 1000,
          description: "Serviço fiado",
          remainingAfterCents: 9000,
        },
      ],
      allocationTransactionIds: ["fiado-1"],
      remainingAfterCents: 9000,
      status: "active",
      createdAt: "2026-12-12T12:00:00.000Z",
      updatedAt: "2026-12-12T12:00:00.000Z",
    };
    const saleUpdate = {
      paidAmountCents: 1000,
      creditPaymentIds: ["pay-1"],
      allocationTransactionIds: ["fiado-1"],
      isPaid: false,
      lastPaymentAt: "2026-12-12",
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "pay-1",
      updatedAt: "2026-12-12T12:00:00.000Z",
    };
    const batch = writeBatch(db);
    batch.set(doc(db, "creditPayments", "pay-1"), payment);
    batch.update(doc(db, "transactions", "fiado-1"), saleUpdate);
    await assertSucceeds(batch.commit());

    // Mudar o valor da venda junto não é alocação: recusado.
    const abuseBatch = writeBatch(db);
    abuseBatch.set(doc(db, "creditPayments", "pay-2"), {
      ...payment,
      amountCents: 500,
      allocations: [
        {
          transactionId: "fiado-1",
          amountCents: 500,
          description: "Serviço fiado",
          remainingAfterCents: 8500,
        },
      ],
      remainingAfterCents: 8500,
    });
    abuseBatch.update(doc(db, "transactions", "fiado-1"), {
      ...saleUpdate,
      paidAmountCents: 1500,
      creditPaymentIds: ["pay-1", "pay-2"],
      cashMovementPaymentId: "pay-2",
      valueCents: 5000,
    });
    await assertFails(abuseBatch.commit());

    // Pagamento datado no dia fechado não entra nem como alocação.
    await assertFails(
      setDoc(doc(db, "creditPayments", "pay-3"), { ...payment, date: "2026-12-10" })
    );

    // Desfazer o pagamento de dia aberto restaura a venda.
    const undoBatch = writeBatch(db);
    undoBatch.update(doc(db, "creditPayments", "pay-1"), {
      status: "reversed",
      reversedAt: "2026-12-12T13:00:00.000Z",
      updatedAt: "2026-12-12T13:00:00.000Z",
    });
    undoBatch.update(doc(db, "transactions", "fiado-1"), {
      paidAmountCents: 0,
      creditPaymentIds: [],
      allocationTransactionIds: ["fiado-1"],
      isPaid: false,
      lastPaymentAt: "",
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "pay-1",
      updatedAt: "2026-12-12T13:00:00.000Z",
    });
    await assertSucceeds(undoBatch.commit());
  });

  it("receber direto (quitar) em dia aberto passa; parcial ou em dia fechado, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "fiado-1"), fiadoSale()));
    await closeDay10(db);

    await assertFails(
      updateDoc(doc(db, "transactions", "fiado-1"), {
        paidAmountCents: 5000,
        isPaid: false,
        paymentMethod: "dinheiro",
        lastPaymentAt: "2026-12-12",
        cashMovementDate: "2026-12-12",
        cashMovementPaymentId: "fiado-1",
      })
    );
    await assertFails(
      updateDoc(doc(db, "transactions", "fiado-1"), {
        paidAmountCents: 10000,
        isPaid: true,
        paymentMethod: "dinheiro",
        lastPaymentAt: "2026-12-10",
        cashMovementDate: "2026-12-10",
        cashMovementPaymentId: "fiado-1",
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, "transactions", "fiado-1"), {
        paidAmountCents: 10000,
        isPaid: true,
        paymentMethod: "dinheiro",
        lastPaymentAt: "2026-12-12",
        cashMovementDate: "2026-12-12",
        cashMovementPaymentId: "fiado-1",
        updatedAt: "2026-12-12T12:00:00.000Z",
      })
    );
  });

  it("receber fiado antigo (documento legado) em dia fechado: baixa parcial passa, reescrita normalizada não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    // Venda antiga migrada: valor já com acréscimo, mas base igual ao
    // valor, acréscimo zerado/desligado e item com campo legado. A
    // entidade do app deriva base/acréscimo dos itens ao reler; se a
    // baixa reescrever o documento inteiro com os valores derivados,
    // a regra de alocação enxerga mudança nos campos de dinheiro de
    // um dia fechado e nega o recebimento (permission-denied real).
    const legacySale = {
      userId: "dono-1",
      type: "credit_sale",
      valueCents: 715,
      baseValueCents: 715,
      discountCents: 0,
      markupCents: 0,
      markupApplied: false,
      items: [
        {
          productId: "p1",
          name: "Lápis",
          quantity: 1,
          unitPriceCents: 650,
          unitPrice: 6.5,
          unitCostCents: 300,
          unitCostEstimated: true,
        },
      ],
      date: "2026-12-10",
      dueDate: "2026-12-31",
      paymentMethod: "fiado",
      isPaid: false,
      paidAmountCents: 0,
      creditPaymentIds: [],
      description: "",
      customerName: "Cliente Antigo",
      customerId: "cli-1",
      moneyPlace: "conta",
      placeAssignedAt: "2026-12-10T12:00:00.000Z",
      createdAt: "2026-12-10T12:00:00.000Z",
      updatedAt: "2026-12-10T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "transactions", "fiado-legado"), legacySale));
    await closeDay10(db);

    const payment = {
      userId: "dono-1",
      customerName: "Cliente Antigo",
      customerId: "cli-1",
      amountCents: 715,
      date: "2026-12-12",
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: "fiado-legado",
          amountCents: 715,
          description: "1× Lápis",
          remainingAfterCents: 0,
        },
      ],
      allocationTransactionIds: ["fiado-legado"],
      remainingAfterCents: 0,
      status: "active",
      createdAt: "2026-12-12T12:00:00.000Z",
      updatedAt: "2026-12-12T12:00:00.000Z",
    };

    // Reescrita do documento inteiro com base/acréscimo derivados:
    // é o lote que a produção negava.
    const rewriteBatch = writeBatch(db);
    rewriteBatch.set(doc(db, "creditPayments", "pay-legado"), payment);
    rewriteBatch.set(doc(db, "transactions", "fiado-legado"), {
      userId: "dono-1",
      type: "credit_sale",
      valueCents: 715,
      baseValueCents: 650,
      discountCents: 0,
      items: [
        {
          productId: "p1",
          name: "Lápis",
          quantity: 1,
          unitPriceCents: 650,
          unitCostCents: 300,
          unitCostEstimated: true,
        },
      ],
      date: "2026-12-10",
      updatedAt: "2026-12-12T12:00:00.000Z",
      paymentMethod: "pix",
      isPaid: true,
      paidAmountCents: 715,
      creditPaymentIds: ["pay-legado"],
      markupApplied: true,
      markupCents: 65,
      description: "",
      customerName: "Cliente Antigo",
      customerId: "cli-1",
      paidAt: "2026-12-12",
      dueDate: "2026-12-31",
      lastPaymentAt: "2026-12-12",
      markupPercentage: 10,
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "pay-legado",
    });
    await assertFails(rewriteBatch.commit());

    // Baixa parcial: só os campos do recebimento andam; o documento
    // legado fica intacto nos campos de dinheiro.
    const batch = writeBatch(db);
    batch.set(doc(db, "creditPayments", "pay-legado"), payment);
    batch.update(doc(db, "transactions", "fiado-legado"), {
      paidAmountCents: 715,
      isPaid: true,
      paidAt: "2026-12-12",
      lastPaymentAt: "2026-12-12",
      paymentMethod: "pix",
      creditPaymentIds: ["pay-legado"],
      moneyPlace: deleteField(),
      placeAssignedAt: deleteField(),
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "pay-legado",
      updatedAt: "2026-12-12T12:00:00.000Z",
    });
    await assertSucceeds(batch.commit());

    // Desfazer também é baixa parcial e restaura o saldo.
    const undoBatch = writeBatch(db);
    undoBatch.update(doc(db, "creditPayments", "pay-legado"), {
      status: "reversed",
      reversedAt: "2026-12-12T13:00:00.000Z",
      updatedAt: "2026-12-12T13:00:00.000Z",
    });
    undoBatch.update(doc(db, "transactions", "fiado-legado"), {
      paidAmountCents: 0,
      isPaid: false,
      paidAt: deleteField(),
      lastPaymentAt: deleteField(),
      paymentMethod: "fiado",
      creditPaymentIds: [],
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "pay-legado",
      updatedAt: "2026-12-12T13:00:00.000Z",
    });
    await assertSucceeds(undoBatch.commit());
  });

  it("trava não anda para trás, não avança sem fechamento e só sai no reset", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await closeDay10(db);

    await assertFails(
      updateDoc(doc(db, "cashClosingLocks", "dono-1"), {
        lockedThrough: "2026-12-09",
      })
    );
    await assertFails(
      updateDoc(doc(db, "cashClosingLocks", "dono-1"), {
        lockedThrough: "2026-12-11",
      })
    );
    await assertFails(deleteDoc(doc(db, "cashClosingLocks", "dono-1")));
    await assertFails(deleteDoc(doc(db, "cashClosings", "dono-1__2026-12-10")));

    const advance = writeBatch(db);
    advance.set(
      doc(db, "cashClosings", "dono-1__2026-12-11"),
      closingDoc({ date: "2026-12-11", closedAt: "2026-12-11T20:00:00.000Z" })
    );
    advance.update(doc(db, "cashClosingLocks", "dono-1"), {
      lockedThrough: "2026-12-11",
      updatedAt: "2026-12-11T20:00:00.000Z",
    });
    await assertSucceeds(advance.commit());

    // Reset (zona de perigo): trava, fechamentos e correções saem juntos.
    const reset = writeBatch(db);
    reset.delete(doc(db, "cashClosingLocks", "dono-1"));
    reset.delete(doc(db, "cashClosings", "dono-1__2026-12-10"));
    reset.delete(doc(db, "cashClosings", "dono-1__2026-12-11"));
    await assertSucceeds(reset.commit());
    await assertSucceeds(setDoc(doc(db, "transactions", "t9"), serviceTx("2026-12-10")));
  });

  it("pedido entregue em dia fechado: pagamento em dia aberto baixa; entrega retroativa, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const order = {
      userId: "dono-1",
      customerName: "Maria Souza",
      title: "20 copos personalizados",
      items: [{ description: "Copo personalizado", quantity: 20, unitPriceCents: 1000 }],
      totalCents: 20000,
      paidAmountCents: 10000,
      paymentIds: ["opay-0"],
      deliveryDate: "2026-12-20",
      status: "entregue",
      deliveredAt: "2026-12-10",
      createdAt: "2026-12-05T12:00:00.000Z",
      updatedAt: "2026-12-10T12:00:00.000Z",
    };
    await assertSucceeds(setDoc(doc(db, "orders", "ord-1"), order));
    await closeDay10(db);

    const batch = writeBatch(db);
    batch.set(doc(db, "orderPayments", "opay-1"), {
      userId: "dono-1",
      orderId: "ord-1",
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados",
      amountCents: 10000,
      date: "2026-12-12",
      paymentMethod: "pix",
      remainingAfterCents: 0,
      isDeposit: false,
      status: "active",
      createdAt: "2026-12-12T12:00:00.000Z",
      updatedAt: "2026-12-12T12:00:00.000Z",
    });
    batch.update(doc(db, "orders", "ord-1"), {
      paidAmountCents: 20000,
      paymentIds: ["opay-0", "opay-1"],
      lastPaymentAt: "2026-12-12",
      cashMovementDate: "2026-12-12",
      cashMovementPaymentId: "opay-1",
      updatedAt: "2026-12-12T12:00:00.000Z",
    });
    await assertSucceeds(batch.commit());

    // Mudar a data de entrega para o dia fechado não passa.
    await assertFails(
      updateDoc(doc(db, "orders", "ord-1"), { deliveredAt: "2026-12-09" })
    );
    // Pagamento de pedido datado no dia fechado não passa.
    await assertFails(
      setDoc(doc(db, "orderPayments", "opay-2"), {
        userId: "dono-1",
        orderId: "ord-1",
        customerName: "Maria Souza",
        orderTitle: "20 copos personalizados",
        amountCents: 1000,
        date: "2026-12-10",
        paymentMethod: "pix",
        remainingAfterCents: 0,
        isDeposit: false,
        status: "active",
        createdAt: "2026-12-12T12:00:00.000Z",
        updatedAt: "2026-12-12T12:00:00.000Z",
      })
    );
  });

  it("pagamentos de fiado e de pedido em dia fechado só entram como correção completa", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "fiado-1"), fiadoSale()));
    await assertSucceeds(
      setDoc(doc(db, "orders", "ord-1"), {
        userId: "dono-1",
        customerName: "Maria Souza",
        title: "20 copos personalizados",
        items: [
          { description: "Copo personalizado", quantity: 20, unitPriceCents: 1000 },
        ],
        totalCents: 20000,
        paidAmountCents: 10000,
        paymentIds: ["opay-0"],
        deliveryDate: "2026-12-20",
        status: "em_producao",
        createdAt: "2026-12-05T12:00:00.000Z",
        updatedAt: "2026-12-10T12:00:00.000Z",
      })
    );
    await closeDay10(db);

    // Mexer no recebido do pedido sem pagamento no lote nem correção: não.
    await assertFails(
      updateDoc(doc(db, "orders", "ord-1"), { paidAmountCents: 15000 })
    );
    // Edição sem dinheiro (título) continua livre.
    await assertSucceeds(
      updateDoc(doc(db, "orders", "ord-1"), { title: "20 copos azuis" })
    );

    // Fiado: pagamento datado no dia fechado, só com a correção completa.
    const creditPayment = {
      userId: "dono-1",
      customerName: "Maria Souza",
      amountCents: 4000,
      date: "2026-12-10",
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: "fiado-1",
          amountCents: 4000,
          description: "Serviço fiado",
          remainingAfterCents: 6000,
        },
      ],
      allocationTransactionIds: ["fiado-1"],
      remainingAfterCents: 6000,
      status: "active",
      createdAt: "2026-12-11T09:00:00.000Z",
      updatedAt: "2026-12-11T09:00:00.000Z",
    };
    await assertFails(setDoc(doc(db, "creditPayments", "cpay-1"), creditPayment));

    const fiadoBatch = writeBatch(db);
    fiadoBatch.set(doc(db, "creditPayments", "cpay-1"), {
      ...creditPayment,
      cashClosingCorrectionId: "corr-1",
    });
    fiadoBatch.update(doc(db, "transactions", "fiado-1"), {
      paidAmountCents: 4000,
      creditPaymentIds: ["cpay-1"],
      allocationTransactionIds: ["fiado-1"],
      isPaid: false,
      lastPaymentAt: "2026-12-10",
      cashClosingCorrectionId: "corr-1",
      updatedAt: "2026-12-11T09:00:00.000Z",
    });
    fiadoBatch.set(
      doc(db, "cashClosingCorrections", "corr-1"),
      correctionDoc("corr-1", ["cpay-1", "fiado-1"], {
        targetCollections: ["creditPayments", "transactions"],
        action: "pagamento_fiado_registrado",
        summary: "Pagamento de fiado registrado em dia fechado",
      })
    );
    // Pix não passa pela gaveta: esperado continua 5000.
    fiadoBatch.update(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      correctedClosing(["corr-1"], 5000, 2)
    );
    fiadoBatch.update(doc(db, "cashClosingLocks", "dono-1"), {
      lastCorrectionId: "corr-1",
      updatedAt: "2026-12-11T09:00:00.000Z",
    });
    await assertSucceeds(fiadoBatch.commit());

    // Pedido: saldo em dinheiro datado no dia fechado, idem.
    const orderPayment = {
      userId: "dono-1",
      orderId: "ord-1",
      customerName: "Maria Souza",
      orderTitle: "20 copos azuis",
      amountCents: 10000,
      date: "2026-12-10",
      paymentMethod: "dinheiro",
      remainingAfterCents: 0,
      isDeposit: false,
      status: "active",
      createdAt: "2026-12-11T10:00:00.000Z",
      updatedAt: "2026-12-11T10:00:00.000Z",
    };
    await assertFails(setDoc(doc(db, "orderPayments", "opay-1"), orderPayment));

    const orderBatch = writeBatch(db);
    orderBatch.set(doc(db, "orderPayments", "opay-1"), {
      ...orderPayment,
      cashClosingCorrectionId: "corr-2",
    });
    orderBatch.update(doc(db, "orders", "ord-1"), {
      paidAmountCents: 20000,
      paymentIds: ["opay-0", "opay-1"],
      lastPaymentAt: "2026-12-10",
      cashClosingCorrectionId: "corr-2",
      updatedAt: "2026-12-11T10:00:00.000Z",
    });
    orderBatch.set(
      doc(db, "cashClosingCorrections", "corr-2"),
      correctionDoc("corr-2", ["opay-1", "ord-1"], {
        targetCollections: ["orderPayments", "orders"],
        action: "pagamento_pedido_registrado",
        summary: "Saldo de pedido registrado em dia fechado",
      })
    );
    // Saldo em dinheiro: esperado 5000 → 15000 (contado 5000, diferença
    // coberta pela correção registrada).
    orderBatch.update(
      doc(db, "cashClosings", "dono-1__2026-12-10"),
      correctedClosing(["corr-1", "corr-2"], 15000, 3)
    );
    orderBatch.update(doc(db, "cashClosingLocks", "dono-1"), {
      lastCorrectionId: "corr-2",
      updatedAt: "2026-12-11T10:00:00.000Z",
    });
    await assertSucceeds(orderBatch.commit());
  });
});

describe("firestore.rules — organizar lugares (moneyPlace)", () => {
  const txDoc = (extra: Record<string, unknown> = {}) => ({
    type: "service",
    valueCents: 5000,
    baseValueCents: 5000,
    discountCents: 0,
    markupCents: 0,
    markupApplied: false,
    paymentMethod: "nao_informado",
    isPaid: true,
    userId: "dono-1",
    date: "2026-12-10",
    description: "Serviço pix",
    items: [],
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    ...extra,
  });

  const creditPaymentDoc = (extra: Record<string, unknown> = {}) => ({
    userId: "dono-1",
    customerName: "Maria",
    amountCents: 3000,
    date: "2026-12-10",
    paymentMethod: "outro",
    allocations: [
      {
        transactionId: "v1",
        amountCents: 3000,
        description: "Caderno",
        remainingAfterCents: 0,
      },
    ],
    allocationTransactionIds: ["v1"],
    remainingAfterCents: 0,
    status: "active",
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    ...extra,
  });

  const orderPaymentDoc = (extra: Record<string, unknown> = {}) => ({
    userId: "dono-1",
    orderId: "ord-1",
    customerName: "Ana",
    orderTitle: "Convites",
    amountCents: 4000,
    date: "2026-12-10",
    paymentMethod: "outro",
    remainingAfterCents: 0,
    isDeposit: true,
    status: "active",
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    ...extra,
  });

  const totals = {
    inflowByMethod: { pix: 0, dinheiro: 0, cartao: 0, outro: 0, nao_informado: 5000 },
    outflowByMethod: { pix: 0, dinheiro: 0, cartao: 0, outro: 0, nao_informado: 0 },
    netByMethod: { pix: 0, dinheiro: 0, cartao: 0, outro: 0, nao_informado: 5000 },
    inflowBySource: {
      vendas: 0,
      servicos: 5000,
      fiados: 0,
      pedidos_sinais: 0,
      pedidos_saldos: 0,
      aportes: 0,
    },
    inflowByMethodSource: {},
    totalInflowCents: 5000,
    operationalInflowCents: 5000,
    totalOutflowCents: 0,
    netCents: 5000,
    expectedCashCents: 0,
    fiadoSoldCents: 0,
    fiadoSoldCount: 0,
    entriesCount: 1,
  };

  async function closeDay10(db: Parameters<typeof doc>[0]) {
    const batch = writeBatch(db);
    batch.set(doc(db, "cashClosings", "dono-1__2026-12-10"), {
      userId: "dono-1",
      date: "2026-12-10",
      totals,
      expectedCashCents: 0,
      countedCashCents: 0,
      differenceCents: 0,
      closedAt: "2026-12-10T20:00:00.000Z",
      corrected: false,
      correctionIds: [],
      corrections: [],
      createdAt: "2026-12-10T20:00:00.000Z",
      updatedAt: "2026-12-10T20:00:00.000Z",
    });
    batch.set(doc(db, "cashClosingLocks", "dono-1"), {
      userId: "dono-1",
      lockedThrough: "2026-12-10",
      updatedAt: "2026-12-10T20:00:00.000Z",
    });
    await assertSucceeds(batch.commit());
  }

  it("aceita moneyPlace válido e recusa lugar inventado", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(
      setDoc(doc(db, "transactions", "t1"), txDoc({ moneyPlace: "conta" }))
    );
    await assertFails(
      setDoc(doc(db, "transactions", "t2"), txDoc({ moneyPlace: "cofre" }))
    );
    await assertSucceeds(
      setDoc(
        doc(db, "creditPayments", "cp1"),
        creditPaymentDoc({ moneyPlace: "gaveta" })
      )
    );
    await assertFails(
      setDoc(
        doc(db, "orderPayments", "op1"),
        orderPaymentDoc({ moneyPlace: 42 })
      )
    );
  });

  it("classificar lugar em dia fechado passa sem correção; mudar valor, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "t1"), txDoc()));
    await assertSucceeds(setDoc(doc(db, "creditPayments", "cp1"), creditPaymentDoc()));
    await assertSucceeds(setDoc(doc(db, "orderPayments", "op1"), orderPaymentDoc()));
    await closeDay10(db);

    // Só a classificação muda: passa nos três documentos do dia fechado.
    await assertSucceeds(
      updateDoc(doc(db, "transactions", "t1"), {
        moneyPlace: "conta",
        placeAssignedAt: "2026-12-18T10:00:00.000Z",
        updatedAt: "2026-12-18T10:00:00.000Z",
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, "creditPayments", "cp1"), {
        moneyPlace: "gaveta",
        placeAssignedAt: "2026-12-18T10:00:00.000Z",
        updatedAt: "2026-12-18T10:00:00.000Z",
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, "orderPayments", "op1"), {
        moneyPlace: "maquininha",
        placeAssignedAt: "2026-12-18T10:00:00.000Z",
        updatedAt: "2026-12-18T10:00:00.000Z",
      })
    );

    // Desfazer (remover a classificação) também é só classificação.
    await assertSucceeds(
      updateDoc(doc(db, "transactions", "t1"), {
        moneyPlace: deleteField(),
        placeAssignedAt: deleteField(),
        updatedAt: "2026-12-18T10:01:00.000Z",
      })
    );

    // Qualquer outra mudança em dia fechado continua travada.
    await assertFails(
      updateDoc(doc(db, "transactions", "t1"), { valueCents: 6000 })
    );
    await assertFails(
      updateDoc(doc(db, "transactions", "t1"), {
        moneyPlace: "conta",
        description: "Outra descrição",
      })
    );
    await assertFails(
      updateDoc(doc(db, "transactions", "t1"), { moneyPlace: "cofre" })
    );
    await assertFails(
      updateDoc(doc(db, "creditPayments", "cp1"), { amountCents: 9999 })
    );

    // O fechamento gravado não foi tocado.
    const closing = await getDoc(doc(db, "cashClosings", "dono-1__2026-12-10"));
    await assertSucceeds(Promise.resolve(closing));
    if (closing.data()?.corrected !== false) {
      throw new Error("fechamento não deveria ter sido corrigido");
    }
  });

  it("outra conta não classifica lugar alheio", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "transactions", "t1"), txDoc()));
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(
      updateDoc(doc(outra, "transactions", "t1"), { moneyPlace: "conta" })
    );
  });

  it("placeRules nas configurações: lista válida passa, gigante não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const settings = {
      userId: "dono-1",
      shopName: "Loja",
      pixKey: "loja@exemplo.com",
      creditMarkupPercentage: 10,
      gentleTemplate: "Olá, {nome}!",
      overdueTemplate: "Olá, {nome}! Venceu.",
      updatedAt: "2026-12-18T10:00:00.000Z",
    };
    await assertSucceeds(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        placeRules: [{ keyword: "pix", place: "conta" }],
      })
    );
    await assertFails(
      setDoc(doc(db, "settings", "dono-1"), {
        ...settings,
        placeRules: Array.from({ length: 51 }, (_, i) => ({
          keyword: `regra-${i}`,
          place: "conta",
        })),
      })
    );
  });
});
