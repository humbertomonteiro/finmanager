import { describe, expect, it } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { summarizeTransactions } from "../domain/services/FinancialSummary";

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
