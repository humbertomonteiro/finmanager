import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from "firebase/firestore";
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
    await assertSucceeds(
      updateDoc(doc(db, "orders", "ord1"), {
        status: "em_producao",
        paidAmountCents: 10000,
        paymentIds: ["opay1"],
        lastPaymentAt: "2026-12-15",
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, "orders", "ord1"), {
        status: "entregue",
        paidAmountCents: 20000,
        paymentIds: ["opay1", "opay2"],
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
});
