import { describe, expect, it } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { OrderPayment } from "../domain/entities/OrderPayment";
import { MoneyTransfer } from "../domain/entities/MoneyTransfer";
import { computeDaySummary } from "../domain/services/cashClosing";
import {
  cardSettlements,
  computePlaceBalances,
  placeDayMovements,
  placeOfMethod,
  type MoneyEntries,
} from "../domain/services/moneyPlaces";
import { buildTimeline, filterTimeline } from "../domain/services/timeline";

const config = { cardFeePercentage: 4, cardSettlementDays: 1 };

const item = (valueCents: number) => [
  {
    productId: "p1",
    name: "Produto",
    productName: "Produto",
    quantity: 1,
    unitPriceCents: valueCents,
    unitCostCents: 0,
    subtotalCents: valueCents,
  },
];

function entries(overrides: Partial<MoneyEntries> = {}): MoneyEntries {
  return {
    transactions: [
      // Venda Pix R$ 100 em 10/12 → Conta
      new Transaction({
        id: "v1",
        type: "sale",
        valueCents: 10000,
        date: "2026-12-10",
        paymentMethod: "pix",
        description: "Venda Pix",
        items: item(10000),
      }),
      // Venda dinheiro R$ 50 em 10/12 → Gaveta
      new Transaction({
        id: "v2",
        type: "sale",
        valueCents: 5000,
        date: "2026-12-10",
        paymentMethod: "dinheiro",
        description: "Venda dinheiro",
        items: item(5000),
      }),
      // Venda cartão R$ 200 em 10/12 → Maquininha (taxa 4% → líquido 192)
      new Transaction({
        id: "v3",
        type: "sale",
        valueCents: 20000,
        date: "2026-12-10",
        paymentMethod: "cartao",
        description: "Venda cartão",
        items: item(20000),
      }),
      // Compra dinheiro R$ 30 em 10/12 → sai da Gaveta
      new Transaction({
        id: "c1",
        type: "purchase",
        valueCents: 3000,
        date: "2026-12-10",
        paymentMethod: "dinheiro",
        description: "Compra",
        items: item(3000),
      }),
      // Lançamento antigo sem forma clara → não informado
      new Transaction({
        id: "v4",
        type: "sale",
        valueCents: 1000,
        date: "2026-12-09",
        paymentMethod: "outro",
        description: "Venda antiga",
        items: item(1000),
      }),
    ],
    creditPayments: [],
    orderPayments: [
      // Sinal do pedido R$ 80 em dinheiro 10/12 → Gaveta
      new OrderPayment({
        id: "op1",
        orderId: "o1",
        orderTitle: "Pedido copos",
        customerName: "Cliente",
        amountCents: 8000,
        date: "2026-12-10",
        paymentMethod: "dinheiro",
        remainingAfterCents: 0,
        isDeposit: true,
        status: "active",
      }),
    ],
    moneyTransfers: [],
    ...overrides,
  };
}

describe("lugares do dinheiro", () => {
  it("deriva o lugar da forma de pagamento (regra dos lançamentos antigos)", () => {
    expect(placeOfMethod("dinheiro")).toBe("gaveta");
    expect(placeOfMethod("pix")).toBe("conta");
    expect(placeOfMethod("cartao")).toBe("maquininha");
    expect(placeOfMethod("outro")).toBe("nao_informado");
    expect(placeOfMethod(undefined)).toBe("nao_informado");
  });

  it("saldos por lugar sem movimentações somam o caixa de sempre", () => {
    const balances = computePlaceBalances(entries());
    // Gaveta: 50 + 80 (sinal) − 30 (compra) = 100
    expect(balances.gavetaCents).toBe(10000);
    // Conta: 100 (Pix)
    expect(balances.contaCents).toBe(10000);
    // Maquininha: 200 (bruto a cair)
    expect(balances.maquininhaCents).toBe(20000);
    // Não informado: 10
    expect(balances.naoInformadoCents).toBe(1000);
    expect(balances.totalCents).toBe(41000);
    expect(balances.settledFeesCents).toBe(0);
  });

  it("depósito move Gaveta → Conta sem virar recebimento novo", () => {
    const deposit = new MoneyTransfer({
      id: "t1",
      kind: "deposito",
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 6000,
      date: "2026-12-11",
      status: "active",
    });
    const balances = computePlaceBalances(entries({ moneyTransfers: [deposit] }));
    expect(balances.gavetaCents).toBe(4000);
    expect(balances.contaCents).toBe(16000);
    expect(balances.totalCents).toBe(41000);
  });

  it("liquidação da maquininha move o líquido e a taxa sai do total", () => {
    const settlement = new MoneyTransfer({
      id: "t2",
      kind: "liquidacao",
      fromPlace: "maquininha",
      toPlace: "conta",
      amountCents: 19200,
      feeCents: 800,
      date: "2026-12-11",
      sourceKind: "transaction",
      sourceId: "v3",
      status: "active",
    });
    const balances = computePlaceBalances(entries({ moneyTransfers: [settlement] }));
    expect(balances.maquininhaCents).toBe(0);
    expect(balances.contaCents).toBe(10000 + 19200);
    expect(balances.settledFeesCents).toBe(800);
    expect(balances.totalCents).toBe(41000 - 800);
  });

  it("previsão da maquininha: bruto, taxa, líquido e data (D+1)", () => {
    const [source] = cardSettlements(entries(), config);
    expect(source.sourceId).toBe("v3");
    expect(source.grossCents).toBe(20000);
    expect(source.feeCents).toBe(800);
    expect(source.netCents).toBe(19200);
    expect(source.expectedDateCivil).toBe("2026-12-11");
    expect(source.settled).toBe(false);
  });

  it("movimento do dia por lugar alimenta o fechamento", () => {
    const deposit = new MoneyTransfer({
      id: "t1",
      kind: "deposito",
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 6000,
      date: "2026-12-10",
      status: "active",
    });
    const day = placeDayMovements("2026-12-10", entries({ moneyTransfers: [deposit] }), config);
    // Gaveta: entradas 50+80, saídas 30, depósito 60 → esperado 40
    expect(day.gavetaExpectedCents).toBe(4000);
    // Conta: Pix 100 + depósito 60
    expect(day.contaNetCents).toBe(16000);
    // Maquininha: entrou 200 bruto; previsão cai dia 11
    expect(day.maquininhaInCents).toBe(20000);
    expect(day.maquininhaExpectedTodayCents).toBe(0);

    const nextDay = placeDayMovements("2026-12-11", entries(), config);
    expect(nextDay.maquininhaExpectedTodayCents).toBe(19200);
    expect(nextDay.expectedSettlementsToday).toHaveLength(1);
  });

  it("fechamento: esperado da gaveta só muda quando há depósito no dia", () => {
    const base = entries();
    const withoutTransfer = computeDaySummary("2026-12-10", base);
    // dinheiro: (50 + 80) − 30 = 100
    expect(withoutTransfer.expectedCashCents).toBe(10000);
    expect(withoutTransfer.totalInflowCents).toBe(43000);

    const deposit = new MoneyTransfer({
      id: "t1",
      kind: "deposito",
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 6000,
      date: "2026-12-10",
      status: "active",
    });
    const withTransfer = computeDaySummary("2026-12-10", {
      ...base,
      moneyTransfers: [deposit],
    });
    expect(withTransfer.expectedCashCents).toBe(4000);
    // Entradas/saídas do dia não mudam: depósito não é venda nova.
    expect(withTransfer.totalInflowCents).toBe(withoutTransfer.totalInflowCents);
    expect(withTransfer.totalOutflowCents).toBe(withoutTransfer.totalOutflowCents);

    // Liquidação: a taxa entra como saída do cartão e o líquido do
    // dia passa a bater com o saldo real (entradas − saídas − taxa).
    const settlement = new MoneyTransfer({
      id: "t2",
      kind: "liquidacao",
      fromPlace: "maquininha",
      toPlace: "conta",
      amountCents: 19200,
      feeCents: 800,
      date: "2026-12-10",
      sourceKind: "transaction",
      sourceId: "v3",
      status: "active",
    });
    const withSettlement = computeDaySummary("2026-12-10", {
      ...base,
      moneyTransfers: [settlement],
    });
    expect(withSettlement.totalInflowCents).toBe(withoutTransfer.totalInflowCents);
    expect(withSettlement.totalOutflowCents).toBe(
      withoutTransfer.totalOutflowCents + 800
    );
    expect(withSettlement.netCents).toBe(withoutTransfer.netCents - 800);
    expect(withSettlement.expectedCashCents).toBe(10000);
  });

  it("linha do tempo mostra o lugar e filtra por lugar", () => {
    const deposit = new MoneyTransfer({
      id: "t1",
      kind: "deposito",
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 6000,
      date: "2026-12-11",
      status: "active",
    });
    const base = entries({ moneyTransfers: [deposit] });
    const timeline = buildTimeline(
      base.transactions,
      base.creditPayments,
      base.orderPayments,
      [],
      base.moneyTransfers
    );
    const transfer = timeline.find((e) => e.kind === "transferencia");
    expect(transfer?.badgeLabel).toBe("Depósito");
    expect(transfer?.cashCents).toBe(0);
    expect(transfer?.place).toBe("conta");

    const gaveta = filterTimeline(timeline, "tudo", undefined, "gaveta");
    // O depósito aparece na Gaveta (origem) e na Conta (destino).
    expect(gaveta.map((e) => e.key).sort()).toEqual(
      ["order-payment-op1", "transfer-t1", "tx-c1", "tx-v2"].sort()
    );
    const conta = filterTimeline(timeline, "tudo", undefined, "conta");
    expect(conta.some((e) => e.kind === "transferencia")).toBe(true);
    expect(conta.some((e) => e.key === "tx-v1")).toBe(true);

    // Liquidação: a taxa sai do caixa e a linha aparece nos dois
    // lugares (saiu da maquininha, caiu na conta).
    const settlement = new MoneyTransfer({
      id: "t2",
      kind: "liquidacao",
      fromPlace: "maquininha",
      toPlace: "conta",
      amountCents: 19200,
      feeCents: 800,
      date: "2026-12-11",
      sourceKind: "transaction",
      sourceId: "v3",
      status: "active",
    });
    const withSettlement = buildTimeline(
      base.transactions,
      base.creditPayments,
      base.orderPayments,
      [],
      [settlement]
    );
    const liq = withSettlement.find((e) => e.kind === "transferencia");
    expect(liq?.badgeLabel).toBe("Maquininha caiu");
    expect(liq?.cashCents).toBe(-800);
    expect(liq?.place).toBe("maquininha");
    const maquininha = filterTimeline(withSettlement, "tudo", undefined, "maquininha");
    expect(maquininha.some((e) => e.kind === "transferencia")).toBe(true);
    const conta2 = filterTimeline(withSettlement, "tudo", undefined, "conta");
    expect(conta2.some((e) => e.kind === "transferencia")).toBe(true);
  });
});
