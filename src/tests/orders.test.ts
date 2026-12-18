import { describe, expect, it } from "vitest";
import {
  GraphicOrder,
  createGraphicOrder,
  type GraphicOrderProps,
} from "../domain/entities/GraphicOrder";
import { OrderPayment } from "../domain/entities/OrderPayment";
import {
  assertOrderEditable,
  deliveryLabel,
  deliveryUrgency,
  matchesOrderFilter,
  ordersDueThisWeek,
  searchOrders,
  sortOrdersQueue,
  summarizeOrders,
} from "../domain/services/orders";
import { buildOrderReadyMessage } from "../domain/services/whatsapp";
import { buildReceiptText, orderPaymentReceiptData } from "../domain/services/receipt";
import { summarizeTransactions } from "../domain/services/FinancialSummary";
import { DEFAULT_ORDER_READY_TEMPLATE } from "../domain/entities/ShopSettings";

const CREATED = new Date("2026-12-01T12:00:00Z");

function makeOrder(overrides: Partial<GraphicOrderProps> = {}): GraphicOrder {
  return new GraphicOrder({
    id: "ord-1",
    userId: "dono-1",
    customerId: "cust-1",
    customerName: "Maria Souza",
    title: "20 copos personalizados — aniversário",
    items: [{ description: "Copo personalizado", quantity: 20, unitPriceCents: 1000 }],
    totalCents: 20000,
    deliveryDate: "2026-12-12",
    status: "novo",
    paidAmountCents: 0,
    paymentIds: [],
    createdAt: CREATED,
    updatedAt: CREATED,
    ...overrides,
  });
}

function pay(order: GraphicOrder, amountCents: number, date = "2026-12-02", id = "pay-1") {
  order.applyPayment(amountCents, id, date);
}

describe("pedidos da gráfica — regras da usuária", () => {
  it("pedido novo nasce aguardando sinal, sem produção liberada", () => {
    const order = createGraphicOrder({
      customerId: "cust-1",
      customerName: "Maria Souza",
      title: "20 copos personalizados",
      totalCents: 20000,
      deliveryDate: "2026-12-12",
    });
    expect(order.status).toBe("novo");
    expect(order.isWaitingDeposit).toBe(true);
    expect(order.canStartProduction()).toBe(false);
    expect(() => order.startProduction()).toThrow(/Registre o sinal/);
  });

  it("sinal de valor livre libera a produção e move para em produção", () => {
    const order = makeOrder();
    pay(order, 3750); // valor livre, não é 50% nem percentual fixo
    expect(order.status).toBe("em_producao");
    expect(order.paidAmountCents).toBe(3750);
    expect(order.remainingCents).toBe(16250);
    expect(order.lastPaymentAtCivil).toBe("2026-12-02");
  });

  it("aguardando sinal também só produz depois do sinal", () => {
    const order = makeOrder();
    order.markAwaitingDeposit();
    expect(order.status).toBe("aguardando_sinal");
    expect(() => order.startProduction()).toThrow(/Registre o sinal/);
    pay(order, 10000);
    expect(order.status).toBe("em_producao");
  });

  it("entrega é bloqueada com saldo aberto e mostra quanto falta", () => {
    const order = makeOrder();
    pay(order, 10000);
    order.markReady();
    expect(order.canDeliver()).toBe(false);
    expect(() => order.deliver("2026-12-10")).toThrow(/Faltam R\$\s100,00/);
    expect(order.status).toBe("pronto");
  });

  it("entrega exige pronto antes e total recebido", () => {
    const order = makeOrder();
    pay(order, 20000);
    expect(order.isFullyPaid).toBe(true);
    expect(() => order.deliver("2026-12-10")).toThrow(/pronto antes/);
    order.markReady();
    expect(order.canDeliver()).toBe(true);
    order.deliver("2026-12-10");
    expect(order.status).toBe("entregue");
    expect(order.deliveredAtCivil).toBe("2026-12-10");
  });

  it("cancelar retém o sinal e não devolve nada sozinho", () => {
    const order = makeOrder();
    pay(order, 10000);
    order.cancel("2026-12-05");
    expect(order.status).toBe("cancelado");
    expect(order.paidAmountCents).toBe(10000);
    expect(order.paymentIds).toEqual(["pay-1"]);
    expect(order.cancelledAtCivil).toBe("2026-12-05");
    expect(() => order.applyPayment(100, "pay-2", "2026-12-05")).toThrow(
      /cancelado não recebe/
    );
  });

  it("pedido entregue não cancela nem recebe pagamento", () => {
    const order = makeOrder();
    pay(order, 20000);
    order.markReady();
    order.deliver("2026-12-10");
    expect(() => order.cancel("2026-12-11")).toThrow(/entregue não pode ser cancelado/);
    expect(() => order.applyPayment(100, "pay-2", "2026-12-11")).toThrow(
      /já entregue não recebe/
    );
  });

  it("pagamento acima do saldo, antes da criação ou no futuro é recusado", () => {
    const order = makeOrder();
    expect(() => pay(order, 20001)).toThrow(/maior que o saldo/);
    expect(() => pay(order, 100, "2026-11-30")).toThrow(/anterior à criação/);
    expect(() => pay(order, 100, "2999-01-01")).toThrow(/não pode estar no futuro/);
    expect(order.paidAmountCents).toBe(0);
  });

  it("desfazer o único pagamento volta para aguardando sinal", () => {
    const order = makeOrder();
    pay(order, 10000);
    order.markReady();
    order.revertPayment(10000, "pay-1", []);
    expect(order.paidAmountCents).toBe(0);
    expect(order.status).toBe("aguardando_sinal");
    expect(order.paymentIds).toEqual([]);
    expect(order.lastPaymentAtCivil).toBeUndefined();
  });

  it("desfazer pagamento de pedido entregue é recusado", () => {
    const order = makeOrder();
    pay(order, 20000);
    order.markReady();
    order.deliver("2026-12-10");
    expect(() => order.revertPayment(20000, "pay-1", [])).toThrow(/já entregue/);
  });

  it("desfazer em pedido cancelado mantém o cancelamento", () => {
    const order = makeOrder();
    pay(order, 10000);
    order.cancel("2026-12-05");
    order.revertPayment(10000, "pay-1", []);
    expect(order.status).toBe("cancelado");
    expect(order.paidAmountCents).toBe(0);
  });

  it("edição: total abaixo do recebido e pedido fechado são recusados", () => {
    const order = makeOrder();
    pay(order, 10000);
    expect(() => assertOrderEditable(order, 9999)).toThrow(/abaixo do valor já recebido/);
    expect(() => assertOrderEditable(order, 10000)).not.toThrow();
    const delivered = makeOrder({ status: "entregue", paidAmountCents: 20000, deliveredAt: "2026-12-10" });
    expect(() => assertOrderEditable(delivered, 20000)).toThrow(/entregue não pode ser editado/);
  });

  it("invariantes: produção sem sinal e entregue com saldo não constroem", () => {
    expect(() => makeOrder({ status: "em_producao" })).toThrow(/precisa de sinal/);
    expect(() =>
      makeOrder({ status: "entregue", paidAmountCents: 10000, deliveredAt: "2026-12-10" })
    ).toThrow(/valor total recebido/);
    expect(() => makeOrder({ paidAmountCents: 20001 })).toThrow(/não pode passar do total/);
  });
});

describe("fila de produção — selos, ordem e busca", () => {
  const today = "2026-12-31";

  it("selos de entrega nas bordas do calendário (virada de ano)", () => {
    const overdue = makeOrder({ id: "a", deliveryDate: "2026-12-30" });
    const dueToday = makeOrder({ id: "b", deliveryDate: "2026-12-31" });
    const tomorrow = makeOrder({ id: "c", deliveryDate: "2027-01-01" });
    const upcoming = makeOrder({ id: "d", deliveryDate: "2027-01-05" });
    expect(deliveryUrgency(overdue, today)).toBe("overdue");
    expect(deliveryLabel(overdue, today)).toBe("Atrasado há 1 dia");
    expect(deliveryUrgency(dueToday, today)).toBe("today");
    expect(deliveryLabel(dueToday, today)).toBe("Entrega hoje");
    expect(deliveryUrgency(tomorrow, today)).toBe("tomorrow");
    expect(deliveryLabel(tomorrow, today)).toBe("Entrega amanhã");
    expect(deliveryUrgency(upcoming, today)).toBe("upcoming");
    expect(deliveryLabel(upcoming, today)).toBe("Entrega em 5 dias");
    const delivered = makeOrder({
      id: "e",
      deliveryDate: "2026-12-01",
      status: "entregue",
      paidAmountCents: 20000,
      deliveredAt: "2026-12-01",
    });
    expect(deliveryUrgency(delivered, today)).toBe("done");
  });

  it("fila ordena por entrega e joga fechados para o fim", () => {
    const late = makeOrder({ id: "late", deliveryDate: "2027-01-10" });
    const soon = makeOrder({ id: "soon", deliveryDate: "2026-12-31" });
    const done = makeOrder({
      id: "done",
      deliveryDate: "2026-12-01",
      status: "entregue",
      paidAmountCents: 20000,
      deliveredAt: "2026-12-01",
    });
    const queue = sortOrdersQueue([late, done, soon]);
    expect(queue.map((o) => o.id)).toEqual(["soon", "late", "done"]);
  });

  it("filtro aguardando sinal inclui novo e aguardando_sinal", () => {
    expect(matchesOrderFilter(makeOrder({ status: "novo" }), "aguardando_sinal")).toBe(true);
    expect(
      matchesOrderFilter(makeOrder({ status: "aguardando_sinal" }), "aguardando_sinal")
    ).toBe(true);
    expect(
      matchesOrderFilter(
        makeOrder({ status: "em_producao", paidAmountCents: 100 }),
        "aguardando_sinal"
      )
    ).toBe(false);
  });

  it("busca sem acento por cliente e descrição", () => {
    const order = makeOrder({ customerName: "João Pereira", title: "Canecas de aniversário" });
    expect(searchOrders([order], "joao")).toHaveLength(1);
    expect(searchOrders([order], "aniversario")).toHaveLength(1);
    expect(searchOrders([order], "maria")).toHaveLength(0);
  });

  it("resumo: a receber, semana, atrasados e fila", () => {
    const orders = [
      makeOrder({ id: "1", deliveryDate: "2026-12-31", status: "em_producao", paidAmountCents: 5000 }),
      makeOrder({ id: "2", deliveryDate: "2027-01-06", status: "pronto", paidAmountCents: 20000 }),
      makeOrder({ id: "3", deliveryDate: "2026-12-20", status: "aguardando_sinal" }),
      makeOrder({
        id: "4",
        deliveryDate: "2026-12-31",
        status: "cancelado",
        paidAmountCents: 8000,
        cancelledAt: "2026-12-15",
      }),
      makeOrder({
        id: "5",
        deliveryDate: "2027-01-02",
        status: "entregue",
        paidAmountCents: 20000,
        deliveredAt: "2026-12-30",
      }),
    ];
    const summary = summarizeOrders(orders, today);
    expect(summary.receivableCents).toBe(15000 + 20000);
    expect(summary.receivableCount).toBe(2);
    expect(summary.dueThisWeekCount).toBe(2); // 31/12 e 06/01 (hoje + 6)
    expect(summary.overdueCount).toBe(1);
    expect(summary.inProductionCount).toBe(1);
    expect(summary.readyCount).toBe(1);
    expect(summary.waitingDepositCount).toBe(1);
    // "Em andamento" = aguardando sinal + em produção + prontos (sem
    // entregues nem cancelados).
    expect(summary.inProgressCount).toBe(3);
    expect(ordersDueThisWeek(orders, today).map((o) => o.id)).toEqual(["1", "2"]);
  });
});

describe("WhatsApp e recibo do pedido", () => {
  it("pedido pronto com saldo traz valor e Pix; quitado, só anuncia", () => {
    const withBalance = buildOrderReadyMessage({
      template: DEFAULT_ORDER_READY_TEMPLATE,
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados — aniversário",
      remainingCents: 10000,
      pixKey: "loja@exemplo.com",
    });
    expect(withBalance).toContain("Olá, Maria!");
    expect(withBalance).toContain("20 copos personalizados");
    expect(withBalance).toMatch(/Saldo a pagar na retirada: R\$\s100,00/);
    expect(withBalance).toContain("Chave Pix para pagamento: loja@exemplo.com");

    const settled = buildOrderReadyMessage({
      template: DEFAULT_ORDER_READY_TEMPLATE,
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados — aniversário",
      remainingCents: 0,
      pixKey: "loja@exemplo.com",
    });
    expect(settled).toContain("Está tudo pago, é só retirar.");
    expect(settled).not.toContain("Chave Pix");
    expect(settled).not.toContain("Saldo a pagar");
  });

  it("recibo do sinal e do saldo usam o componente compartilhado", () => {
    const order = makeOrder();
    const deposit = new OrderPayment({
      id: "pay-1",
      orderId: "ord-1",
      customerId: "cust-1",
      customerName: "Maria Souza",
      orderTitle: order.title,
      amountCents: 10000,
      date: "2026-12-02",
      paymentMethod: "pix",
      remainingAfterCents: 10000,
      isDeposit: true,
      status: "active",
    });
    const depositText = buildReceiptText(
      orderPaymentReceiptData(deposit, order, "Lojinha da Escola")
    );
    expect(depositText).toContain("*Recibo de sinal*");
    expect(depositText).toMatch(/R\$\s100,00/);
    expect(depositText).toMatch(/Saldo restante do pedido: R\$\s100,00/);
    expect(depositText).toContain("Copo personalizado × 20");

    const balance = new OrderPayment({
      id: "pay-2",
      orderId: "ord-1",
      customerId: "cust-1",
      customerName: "Maria Souza",
      orderTitle: order.title,
      amountCents: 10000,
      date: "2026-12-10",
      paymentMethod: "dinheiro",
      remainingAfterCents: 0,
      isDeposit: false,
      status: "active",
    });
    const balanceText = buildReceiptText(orderPaymentReceiptData(balance, order));
    expect(balanceText).toContain("*Recibo de pagamento*");
    expect(balanceText).toContain("Conta quitada. Obrigado!");
  });
});

describe("números honestos dos pedidos", () => {
  function orderPayment(
    overrides: Partial<ConstructorParameters<typeof OrderPayment>[0]> = {}
  ): OrderPayment {
    return new OrderPayment({
      id: "pay-1",
      orderId: "ord-1",
      customerName: "Maria Souza",
      orderTitle: "20 copos personalizados — aniversário",
      amountCents: 10000,
      date: "2026-12-02",
      paymentMethod: "pix",
      remainingAfterCents: 10000,
      isDeposit: true,
      status: "active",
      ...overrides,
    });
  }

  it("competência na entrega, caixa em cada pagamento", () => {
    const order = makeOrder({
      status: "entregue",
      paidAmountCents: 20000,
      paymentIds: ["pay-1", "pay-2"],
      deliveredAt: "2026-12-10",
      costCents: 8000,
    });
    const payments = [
      orderPayment(),
      orderPayment({
        id: "pay-2",
        amountCents: 10000,
        date: "2026-12-10",
        remainingAfterCents: 0,
        isDeposit: false,
      }),
    ];
    const december = summarizeTransactions([], { startCivil: "2026-12-01", endCivil: "2026-12-31" }, [], [order], payments);
    expect(december.orderAccrualCents).toBe(20000);
    expect(december.accrualRevenueCents).toBe(20000);
    expect(december.cashOrderReceivedCents).toBe(20000);
    expect(december.cashInflowCents).toBe(20000);
    expect(december.orderGrossProfitCents).toBe(12000);
    expect(december.orderCount).toBe(1);
    expect(december.orderTicketCents).toBe(20000);
    expect(december.orderReceivableCents).toBe(0);

    // Antes da entrega: caixa já tem o sinal, competência ainda não.
    const beforeDelivery = summarizeTransactions([], { startCivil: "2026-12-01", endCivil: "2026-12-05" }, [], [order], payments);
    expect(beforeDelivery.orderAccrualCents).toBe(0);
    expect(beforeDelivery.cashOrderReceivedCents).toBe(10000);
  });

  it("cancelado reconhece o sinal retido no cancelamento; sem custo fica fora do lucro", () => {
    const order = makeOrder({
      status: "cancelado",
      paidAmountCents: 10000,
      paymentIds: ["pay-1"],
      cancelledAt: "2026-12-05",
    });
    const summary = summarizeTransactions([], undefined, [], [order], [orderPayment()]);
    expect(summary.orderRetainedCents).toBe(10000);
    expect(summary.accrualRevenueCents).toBe(10000);
    expect(summary.cashOrderReceivedCents).toBe(10000);
    expect(summary.orderGrossProfitCents).toBe(0);
    expect(summary.ordersWithoutCost).toBe(1);
    expect(summary.orderReceivableCents).toBe(0);
  });

  it("pedido aberto entra no a receber; pagamento desfeito sai do caixa", () => {
    const order = makeOrder({
      status: "em_producao",
      paidAmountCents: 10000,
      paymentIds: ["pay-1"],
    });
    const reversed = orderPayment({ status: "reversed" });
    const summary = summarizeTransactions([], undefined, [], [order], [reversed]);
    expect(summary.orderReceivableCents).toBe(10000);
    expect(summary.orderReceivableCount).toBe(1);
    expect(summary.cashOrderReceivedCents).toBe(0);
    expect(summary.orderAccrualCents).toBe(0);
  });
});
