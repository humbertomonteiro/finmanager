import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { summarizeTransactions } from "../domain/services/FinancialSummary";
import { PeriodDetailsBreakdown } from "../presenters/components/contents/DashboardContent/PeriodDetailsBreakdown";

function buildSummary() {
  const transactions = [
    new Transaction({
      type: "sale",
      valueCents: 26400,
      items: [
        {
          productId: "p1",
          name: "Caderno",
          quantity: 22,
          unitPriceCents: 1200,
          unitCostCents: 650,
        },
      ],
      date: "2026-12-10",
      paymentMethod: "pix",
    }),
    new Transaction({
      type: "service",
      valueCents: 45000,
      serviceCostCents: 15000,
      description: "Impressão colorida",
      date: "2026-12-11",
      paymentMethod: "dinheiro",
    }),
    new Transaction({
      type: "purchase",
      valueCents: 13000,
      items: [
        {
          productId: "p1",
          name: "Caderno",
          quantity: 20,
          unitPriceCents: 650,
          unitCostCents: 650,
        },
      ],
      date: "2026-12-02",
      paymentMethod: "pix",
    }),
    new Transaction({
      type: "payment",
      valueCents: 8500,
      description: "Aluguel da sala",
      date: "2026-12-05",
      paymentMethod: "dinheiro",
    }),
    new Transaction({
      type: "aporte",
      valueCents: 20000,
      description: "Aporte para estoque",
      date: "2026-12-01",
      paymentMethod: "pix",
    }),
  ];
  return summarizeTransactions(transactions, {
    startCivil: "2026-12-01",
    endCivil: "2026-12-31",
  });
}

describe("PeriodDetailsBreakdown", () => {
  it("mostra receitas, despesas resumidas e o líquido fechando a conta", () => {
    const { container } = render(
      <PeriodDetailsBreakdown summary={buildSummary()} periodFeesCents={480} />
    );
    expect(screen.getByText("Receitas e despesas do período")).toBeInTheDocument();
    // Recebido: 26400 + 45000 = 71400.
    expect(screen.getByText("Recebido no período")).toBeInTheDocument();
    expect(screen.getByText("R$ 714,00")).toBeInTheDocument();
    // Despesas: 13000 + 8500 + 480 = 21980.
    expect(screen.getByText("Compras de mercadoria")).toBeInTheDocument();
    expect(screen.getByText("Pagamentos e outras despesas")).toBeInTheDocument();
    expect(screen.getByText("Taxas da maquininha (já descontadas)")).toBeInTheDocument();
    expect(screen.getByText("Despesas do período")).toBeInTheDocument();
    expect(screen.getByText("− R$ 219,80")).toBeInTheDocument();
    // Líquido: 71400 − 21980 = 49420; com aportes: 69420.
    expect(screen.getByText("Líquido do período")).toBeInTheDocument();
    expect(screen.getByText("R$ 494,20")).toBeInTheDocument();
    expect(screen.getByText("Saldo do período (com aportes)")).toBeInTheDocument();
    expect(screen.getByText("R$ 694,20")).toBeInTheDocument();
    // Linhas zeradas (fiado/pedidos) não poluem a lista.
    expect(screen.queryByText("Fiado recebido")).not.toBeInTheDocument();
    // Zebra aplicada à lista.
    expect(container.querySelector(".fm-zebra")).not.toBeNull();
    expect(container.querySelector(".fm-kv-net")).not.toBeNull();
  });

  it("sem taxas e sem aportes, omite essas linhas e o líquido pode ser negativo", () => {
    const summary = summarizeTransactions(
      [
        new Transaction({
          type: "payment",
          valueCents: 5000,
          description: "Conta de luz",
          date: "2026-12-05",
          paymentMethod: "pix",
        }),
      ],
      { startCivil: "2026-12-01", endCivil: "2026-12-31" }
    );
    const { container } = render(
      <PeriodDetailsBreakdown summary={summary} periodFeesCents={0} />
    );
    expect(screen.queryByText(/Taxas da maquininha/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Aportes/)).not.toBeInTheDocument();
    // Despesas (com sinal) e líquido negativo mostram o mesmo valor.
    expect(screen.getAllByText(/R\$ 50,00/)).toHaveLength(3);
    const netValue = container.querySelector(".fm-kv-net .fm-kv-value");
    expect(netValue).not.toBeNull();
    expect(netValue).toHaveClass("fm-value-red");
  });
});
