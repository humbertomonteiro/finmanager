import { describe, expect, it } from "vitest";
import { CreditPayment } from "../domain/entities/CreditPayment";
import { GraphicOrder } from "../domain/entities/GraphicOrder";
import { OrderPayment } from "../domain/entities/OrderPayment";
import { Transaction } from "../domain/entities/Transaction";
import { computeDaySummary } from "../domain/services/cashClosing";
import { summarizeTransactions } from "../domain/services/FinancialSummary";
import {
  buildTimeline,
  filterTimeline,
  timelineTotals,
} from "../domain/services/timeline";

/**
 * Cenário da auditoria de 2026-12-18:
 * - 10/12 venda à vista R$ 100 (Pix); fiado R$ 200; compra R$ 50 (dinheiro)
 * - 10/12 pedido de R$ 300 com sinal de R$ 100 (dinheiro)
 * - 12/12 fiado recebido R$ 200 (Pix)
 * - 15/12 saldo do pedido R$ 200 (Pix) e entrega
 * Caixa real: entradas R$ 600, saídas R$ 50, saldo R$ 550.
 * Vendido (competência): R$ 600.
 */

function buildScenario() {
  const sale = new Transaction({
    id: "tx-sale",
    type: "sale",
    valueCents: 10000,
    items: [
      { productId: "p1", name: "Caderno", quantity: 1, unitPriceCents: 10000, unitCostCents: 6000 },
    ],
    date: "2026-12-10",
    paymentMethod: "pix",
  });
  const creditSale = new Transaction({
    id: "tx-credit",
    type: "credit_sale",
    valueCents: 20000,
    baseValueCents: 20000,
    markupCents: 0,
    markupApplied: false,
    markupPercentage: 0,
    items: [
      { productId: "p2", name: "Mochila", quantity: 1, unitPriceCents: 20000, unitCostCents: 12000 },
    ],
    customerName: "Maria",
    date: "2026-12-10",
    isPaid: true,
    paidAt: "2026-12-12",
    paymentMethod: "pix",
  });
  const purchase = new Transaction({
    id: "tx-purchase",
    type: "purchase",
    valueCents: 5000,
    items: [
      { productId: "p1", name: "Caderno", quantity: 10, unitPriceCents: 500, unitCostCents: 500 },
    ],
    date: "2026-12-10",
    paymentMethod: "dinheiro",
  });
  const transactions = [sale, creditSale, purchase];

  const creditPayment = new CreditPayment({
    id: "cp-1",
    customerName: "Maria",
    amountCents: 20000,
    date: "2026-12-12",
    paymentMethod: "pix",
    allocations: [{ transactionId: "tx-credit", description: "Mochila", amountCents: 20000, remainingAfterCents: 0 }],
    remainingAfterCents: 0,
    status: "active",
  });

  const order = new GraphicOrder({
    id: "order-1",
    customerName: "João",
    title: "20 copos personalizados",
    items: [],
    totalCents: 30000,
    costCents: 12000,
    deliveryDate: "2026-12-15",
    status: "entregue",
    paidAmountCents: 30000,
    paymentIds: ["op-1", "op-2"],
    lastPaymentAt: "2026-12-15",
    deliveredAt: "2026-12-15",
    createdAt: new Date("2026-12-10T12:00:00Z"),
  });
  const deposit = new OrderPayment({
    id: "op-1",
    orderId: "order-1",
    customerName: "João",
    orderTitle: "20 copos personalizados",
    amountCents: 10000,
    date: "2026-12-10",
    paymentMethod: "dinheiro",
    remainingAfterCents: 20000,
    isDeposit: true,
    status: "active",
  });
  const balance = new OrderPayment({
    id: "op-2",
    orderId: "order-1",
    customerName: "João",
    orderTitle: "20 copos personalizados",
    amountCents: 20000,
    date: "2026-12-15",
    paymentMethod: "pix",
    remainingAfterCents: 0,
    isDeposit: false,
    status: "active",
  });

  return {
    transactions,
    creditPayments: [creditPayment],
    orders: [order],
    orderPayments: [deposit, balance],
  };
}

describe("linha do tempo unificada (pedidos nas transações)", () => {
  it("mostra sinal e saldo do pedido como linhas próprias, com selo e ligação", () => {
    const { transactions, creditPayments, orders, orderPayments } = buildScenario();
    const timeline = buildTimeline(transactions, creditPayments, orderPayments, orders);

    const orderEntries = timeline.filter((e) => e.kind === "pedido");
    expect(orderEntries).toHaveLength(2);
    expect(orderEntries.map((e) => e.badgeLabel).sort()).toEqual([
      "Pedido — pagamento",
      "Pedido — sinal",
    ]);
    const depositEntry = orderEntries.find((e) => e.badgeLabel === "Pedido — sinal");
    expect(depositEntry?.dateCivil).toBe("2026-12-10");
    expect(depositEntry?.cashCents).toBe(10000);
    expect(depositEntry?.orderId).toBe("order-1");
    expect(depositEntry?.remainingCents).toBe(20000);

    // Fiado: venda no dia 10 sem caixa; recebimento no dia 12 com caixa.
    const creditSaleEntry = timeline.find((e) => e.kind === "fiado");
    expect(creditSaleEntry?.dateCivil).toBe("2026-12-10");
    expect(creditSaleEntry?.cashCents).toBe(0);
    const creditReceived = timeline.find((e) => e.kind === "fiado_recebido");
    expect(creditReceived?.dateCivil).toBe("2026-12-12");
    expect(creditReceived?.cashCents).toBe(20000);
  });

  it("totais de caixa batem com o resumo financeiro e com o fechamento", () => {
    const { transactions, creditPayments, orders, orderPayments } = buildScenario();
    const timeline = buildTimeline(transactions, creditPayments, orderPayments, orders);
    const totals = timelineTotals(timeline);

    expect(totals.receivedCents).toBe(60000);
    expect(totals.outflowCents).toBe(5000);
    expect(totals.balanceCents).toBe(55000);

    const summary = summarizeTransactions(
      transactions,
      { startCivil: "2026-12-01", endCivil: "2026-12-31" },
      creditPayments,
      orders,
      orderPayments
    );
    expect(summary.cashInflowCents).toBe(60000);
    expect(summary.cashOrderReceivedCents).toBe(30000);
    // Vendido: pedido conta o total na entrega, sem duplicar os pagamentos.
    expect(summary.accrualRevenueCents).toBe(60000);
    expect(summary.orderAccrualCents).toBe(30000);

    // Fechamento inalterado: dia 10 e dia 15 com os mesmos totais de sempre.
    const entries = { transactions, creditPayments, orderPayments };
    const day10 = computeDaySummary("2026-12-10", entries);
    expect(day10.totalInflowCents).toBe(20000);
    expect(day10.totalOutflowCents).toBe(5000);
    expect(day10.expectedCashCents).toBe(5000);
    const day15 = computeDaySummary("2026-12-15", entries);
    expect(day15.totalInflowCents).toBe(20000);

    // A soma de caixa da linha do tempo é idêntica, dia a dia.
    for (const day of ["2026-12-10", "2026-12-12", "2026-12-15"]) {
      const dayEntries = timeline.filter((e) => e.dateCivil === day);
      const dayTotals = timelineTotals(dayEntries);
      const closing = computeDaySummary(day, entries);
      expect(dayTotals.receivedCents).toBe(closing.totalInflowCents);
      expect(dayTotals.outflowCents).toBe(closing.totalOutflowCents);
    }
  });

  it("filtros por tipo separam cada fluxo com totais próprios", () => {
    const { transactions, creditPayments, orders, orderPayments } = buildScenario();
    const timeline = buildTimeline(transactions, creditPayments, orderPayments, orders);

    const pedidos = filterTimeline(timeline, "pedidos");
    expect(pedidos).toHaveLength(2);
    expect(timelineTotals(pedidos).receivedCents).toBe(30000);

    const fiados = filterTimeline(timeline, "fiados");
    expect(fiados.map((e) => e.kind).sort()).toEqual(["fiado", "fiado_recebido"]);
    expect(timelineTotals(fiados).receivedCents).toBe(20000);

    const vendas = filterTimeline(timeline, "vendas");
    expect(vendas).toHaveLength(2); // venda à vista + venda fiado
    expect(timelineTotals(vendas).receivedCents).toBe(10000);

    const saidas = filterTimeline(timeline, "saidas");
    expect(saidas).toHaveLength(1);
    expect(timelineTotals(saidas).outflowCents).toBe(5000);
  });

  it("pagamento de pedido desfeito some da linha do tempo e dos totais", () => {
    const { transactions, creditPayments, orders, orderPayments } = buildScenario();
    orderPayments[0].markReversed();
    const timeline = buildTimeline(transactions, creditPayments, orderPayments, orders);
    expect(timeline.filter((e) => e.kind === "pedido")).toHaveLength(1);
    expect(timelineTotals(timeline).receivedCents).toBe(50000);
  });
});
