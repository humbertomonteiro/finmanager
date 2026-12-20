import { describe, expect, it } from "vitest";
import { CreditPayment } from "../domain/entities/CreditPayment";
import { Transaction } from "../domain/entities/Transaction";
import {
  periodExpensesCents,
  periodNetCents,
  summarizeTransactions,
} from "../domain/services/FinancialSummary";

const saleItem = (quantity: number, unitPriceCents: number, unitCostCents?: number) => ({
  productId: "p1",
  name: "Caderno",
  quantity,
  unitPriceCents,
  unitCostCents,
});

function buildTransactions(): Transaction[] {
  return [
    // Venda à vista em dezembro: 2 × R$ 12, custo da época R$ 6,50.
    new Transaction({
      type: "sale",
      valueCents: 2400,
      items: [saleItem(2, 1200, 650)],
      date: "2026-12-10",
      paymentMethod: "pix",
    }),
    // Fiado vendido em novembro, recebido em dezembro.
    new Transaction({
      type: "credit_sale",
      valueCents: 1980,
      baseValueCents: 1800,
      markupCents: 180,
      markupApplied: true,
      items: [{ productId: "p3", name: "Lápis de cor", quantity: 1, unitPriceCents: 1800, unitCostCents: 900 }],
      customerName: "Maria",
      date: "2026-11-20",
      isPaid: true,
      paidAt: "2026-12-05",
      paymentMethod: "pix",
    }),
    // Fiado ainda pendente.
    new Transaction({
      type: "credit_sale",
      valueCents: 1320,
      baseValueCents: 1200,
      markupCents: 120,
      markupApplied: true,
      items: [saleItem(1, 1200, 650)],
      customerName: "João",
      date: "2026-12-11",
    }),
    // Serviço com custo informado.
    new Transaction({
      type: "service",
      valueCents: 4500,
      serviceCostCents: 1500,
      description: "Impressão colorida",
      date: "2026-12-10",
      paymentMethod: "dinheiro",
    }),
    // Serviço sem custo: não entra no lucro (nada de margem de 100%).
    new Transaction({
      type: "service",
      valueCents: 2000,
      description: "Cópia simples",
      date: "2026-12-10",
    }),
    // Aporte de capital: não é receita.
    new Transaction({
      type: "aporte",
      valueCents: 50000,
      description: "Aporte inicial",
      date: "2026-12-01",
    }),
    // Compra de estoque.
    new Transaction({
      type: "purchase",
      valueCents: 13000,
      items: [saleItem(20, 650, 650)],
      date: "2026-12-02",
    }),
  ];
}

describe("resumo financeiro honesto", () => {
  it("competência conta pela data da venda; caixa, pela data do recebimento", () => {
    const december = summarizeTransactions(buildTransactions(), {
      startCivil: "2026-12-01",
      endCivil: "2026-12-31",
    });
    // Competência de dezembro: venda 2400 + fiado pendente 1200 base +
    // acréscimo 120 + serviços 4500+2000. O fiado de novembro fica fora.
    expect(december.productAccrualBaseCents).toBe(3600);
    expect(december.creditMarkupCents).toBe(120);
    expect(december.serviceAccrualCents).toBe(6500);
    expect(december.accrualRevenueCents).toBe(10220);

    // Caixa de dezembro: venda 2400 + serviços 6500 + fiado recebido 1980.
    expect(december.cashSalesCents).toBe(2400);
    expect(december.cashServicesCents).toBe(6500);
    expect(december.cashCreditReceivedCents).toBe(1980);
    expect(december.cashInflowCents).toBe(10880);
  });

  it("fiado pendente não entra no caixa e aparece como a receber", () => {
    const all = summarizeTransactions(buildTransactions());
    expect(all.receivableCents).toBe(1320);
    expect(all.cashCreditReceivedCents).toBe(1980);
  });

  it("aporte fica fora da receita, mas entra no saldo de caixa como capital", () => {
    const all = summarizeTransactions(buildTransactions());
    expect(all.capitalContributionsCents).toBe(50000);
    // Receita total sem aporte: bases 2400+1800+1200, acréscimos 300, serviços 6500.
    expect(all.accrualRevenueCents).toBe(12200);
    expect(all.cashBalanceCents).toBe(
      all.cashInflowCents + 50000 - all.cashOutflowCents
    );
    expect(all.cashOutflowCents).toBe(13000);
  });

  it("lucro usa o custo da época da venda (snapshot), não o custo atual", () => {
    const all = summarizeTransactions(buildTransactions());
    // Produtos: (2400 − 1300) + (1800 − 900) + (1200 − 650) = 2550.
    expect(all.productGrossProfitCents).toBe(2550);
    // Serviço com custo: 4500 − 1500 = 3000; sem custo: fora do lucro.
    expect(all.serviceGrossProfitCents).toBe(3000);
    // Lucro bruto total inclui o acréscimo de fiado (300), que é receita sem custo.
    expect(all.grossProfitCents).toBe(5850);
    expect(all.servicesWithoutCost).toBe(1);
    expect(all.salesWithoutCostSnapshot).toBe(0);
  });

  it("venda sem snapshot de custo não inventa lucro", () => {
    const txs = [
      new Transaction({
        type: "sale",
        valueCents: 1200,
        items: [saleItem(1, 1200)],
        date: "2026-12-10",
      }),
    ];
    const summary = summarizeTransactions(txs);
    expect(summary.productGrossProfitCents).toBe(0);
    expect(summary.salesWithoutCostSnapshot).toBe(1);
    expect(summary.accrualRevenueCents).toBe(1200);
  });

  it("ticket médio é por venda de produto, sem misturar serviços", () => {
    const all = summarizeTransactions(buildTransactions());
    expect(all.productSaleCount).toBe(3);
    // (2400 + 1980 + 1320) / 3 = 1900.
    expect(all.productTicketCents).toBe(1900);
  });
});

describe("caixa do fiado com pagamentos parciais", () => {
  const fiadoSale = () =>
    new Transaction({
      id: "f1",
      type: "credit_sale",
      valueCents: 10000, // 11000 com acréscimo
      customerName: "Maria",
      date: "2026-11-20",
      paidAmountCents: 4000,
      lastPaymentAt: "2026-12-10",
      creditPaymentIds: ["pay1", "pay2"],
    });

  const payment = (
    id: string,
    amountCents: number,
    date: string,
    status: "active" | "reversed" = "active"
  ) =>
    new CreditPayment({
      id,
      customerName: "Maria",
      amountCents,
      date,
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: "f1",
          amountCents,
          description: "Venda fiado",
          remainingAfterCents: 11000 - amountCents,
        },
      ],
      remainingAfterCents: 11000 - amountCents,
      status,
    });

  it("cada pagamento entra no caixa na sua data; o restante fica a receber", () => {
    const txs = [fiadoSale()];
    const payments = [payment("pay1", 1500, "2026-12-05"), payment("pay2", 2500, "2026-12-10")];

    const december = summarizeTransactions(
      txs,
      { startCivil: "2026-12-01", endCivil: "2026-12-31" },
      payments
    );
    expect(december.cashCreditReceivedCents).toBe(4000);
    expect(december.receivableCents).toBe(7000);

    const november = summarizeTransactions(
      txs,
      { startCivil: "2026-11-01", endCivil: "2026-11-30" },
      payments
    );
    expect(november.cashCreditReceivedCents).toBe(0);
    expect(november.accrualRevenueCents).toBe(11000);
  });

  it("pagamento desfeito não entra no caixa nem reduz o a receber", () => {
    // Estado após desfazer pay1: o recebido da venda volta a 2500.
    const saleAfterUndo = new Transaction({
      id: "f1",
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-11-20",
      paidAmountCents: 2500,
      lastPaymentAt: "2026-12-10",
      creditPaymentIds: ["pay2"],
    });
    const summary = summarizeTransactions(
      [saleAfterUndo],
      undefined,
      [payment("pay1", 1500, "2026-12-05", "reversed"), payment("pay2", 2500, "2026-12-10")]
    );
    expect(summary.cashCreditReceivedCents).toBe(2500);
    expect(summary.receivableCents).toBe(8500);
  });

  it("fiado legado pago sem registros entra no caixa pela data do recebimento", () => {
    const legacy = new Transaction({
      type: "credit_sale",
      value: 100,
      customerName: "Maria",
      date: "2026-11-20",
      isPaid: true,
      paidAt: "2026-12-05",
    });
    const december = summarizeTransactions(
      [legacy],
      { startCivil: "2026-12-01", endCivil: "2026-12-31" },
      []
    );
    expect(december.cashCreditReceivedCents).toBe(11000);
    expect(december.receivableCents).toBe(0);
  });

  it("serviço fiado novo: competência separa base e acréscimo; lucro usa a base", () => {
    const service = new Transaction({
      type: "credit_service",
      valueCents: 5000,
      serviceCostCents: 2000,
      customerName: "Maria",
      description: "Canecas personalizadas",
      date: "2026-12-10",
      applyCreditMarkup: true,
    });
    const summary = summarizeTransactions([service]);
    expect(summary.serviceAccrualCents).toBe(5000);
    expect(summary.creditMarkupCents).toBe(500);
    expect(summary.accrualRevenueCents).toBe(5500);
    expect(summary.serviceGrossProfitCents).toBe(3000);
    expect(summary.grossProfitCents).toBe(3500);
    expect(summary.receivableCents).toBe(5500);
    expect(summary.cashCreditReceivedCents).toBe(0);
  });
});

describe("despesas do período e líquido (Detalhes do período)", () => {
  function buildWithExpenses(): Transaction[] {
    return [
      ...buildTransactions(),
      // Despesa paga em dezembro.
      new Transaction({
        type: "payment",
        valueCents: 8500,
        description: "Aluguel da sala",
        date: "2026-12-05",
        paymentMethod: "dinheiro",
      }),
      new Transaction({
        type: "payment",
        valueCents: 3200,
        description: "Material de limpeza",
        date: "2026-12-08",
        paymentMethod: "pix",
      }),
      // Despesa de novembro: fora do período de dezembro.
      new Transaction({
        type: "payment",
        valueCents: 9999,
        description: "Conta antiga",
        date: "2026-11-15",
        paymentMethod: "pix",
      }),
    ];
  }

  it("quebra as saídas de caixa em compras e pagamentos, somando o total", () => {
    const december = summarizeTransactions(buildWithExpenses(), {
      startCivil: "2026-12-01",
      endCivil: "2026-12-31",
    });
    // Compra de estoque 13000 + despesas 8500 + 3200 (novembro fora).
    expect(december.cashPurchasesCents).toBe(13000);
    expect(december.cashPaymentsCents).toBe(11700);
    expect(december.cashOutflowCents).toBe(24700);
    expect(
      december.cashPurchasesCents + december.cashPaymentsCents
    ).toBe(december.cashOutflowCents);
  });

  it("líquido = recebido − despesas (com taxas); aportes fora, saldo fecha com as Métricas", () => {
    const december = summarizeTransactions(buildWithExpenses(), {
      startCivil: "2026-12-01",
      endCivil: "2026-12-31",
    });
    const fees = 480;
    // Caixa de dezembro: 10880 recebidos (venda, serviços, fiado recebido).
    expect(december.cashInflowCents).toBe(10880);
    expect(periodExpensesCents(december, fees)).toBe(24700 + fees);
    expect(periodNetCents(december, fees)).toBe(10880 - 24700 - fees);
    // Líquido + aportes = "Saldo do período" das Métricas (cashBalance − taxas).
    expect(periodNetCents(december, fees) + december.capitalContributionsCents).toBe(
      december.cashBalanceCents - fees
    );
  });

  it("sem taxas, líquido é recebido − saídas", () => {
    const all = summarizeTransactions(buildWithExpenses());
    expect(periodNetCents(all, 0)).toBe(
      all.cashInflowCents - all.cashOutflowCents
    );
    expect(periodExpensesCents(all, 0)).toBe(all.cashOutflowCents);
  });
});
