// src/presenters/components/contents/DashboardContent/PeriodDetailsBreakdown.tsx
// Receitas e despesas do período em caixa (dinheiro que se moveu),
// com o líquido fechando a conta: recebido − despesas = líquido.
// As despesas incluem as taxas da maquininha já descontadas, como nas
// Métricas de Transações; aportes são capital e ficam fora do líquido.
import {
  periodExpensesCents,
  periodNetCents,
  type FinancialSummary,
} from "../../../../domain/services/FinancialSummary";
import { formatCurrency } from "../../../../utils/formatCurrency";

interface PeriodDetailsBreakdownProps {
  summary: FinancialSummary;
  /** Taxas da maquininha descontadas nas liquidações do período. */
  periodFeesCents: number;
}

interface Row {
  label: string;
  cents: number;
  kind?: "detail" | "total" | "net";
  tone?: "green" | "red";
  negative?: boolean;
}

function signed(row: Row): string {
  return row.negative ? `− ${formatCurrency(row.cents)}` : formatCurrency(row.cents);
}

export const PeriodDetailsBreakdown: React.FC<PeriodDetailsBreakdownProps> = ({
  summary,
  periodFeesCents,
}) => {
  const expensesCents = periodExpensesCents(summary, periodFeesCents);
  const netCents = periodNetCents(summary, periodFeesCents);
  const balanceWithCapitalCents = netCents + summary.capitalContributionsCents;

  const revenueRows: Row[] = [
    { label: "Vendas recebidas", cents: summary.cashSalesCents },
    { label: "Serviços recebidos", cents: summary.cashServicesCents },
    { label: "Fiado recebido", cents: summary.cashCreditReceivedCents },
    { label: "Pedidos recebidos (sinais e saldos)", cents: summary.cashOrderReceivedCents },
  ].filter((row) => row.cents > 0);

  const expenseRows: Row[] = [
    { label: "Compras de mercadoria", cents: summary.cashPurchasesCents },
    { label: "Pagamentos e outras despesas", cents: summary.cashPaymentsCents },
    ...(periodFeesCents > 0
      ? [{ label: "Taxas da maquininha (já descontadas)", cents: periodFeesCents }]
      : []),
  ].filter((row) => row.cents > 0);

  const rows: Row[] = [
    ...revenueRows,
    {
      label: "Recebido no período",
      cents: summary.cashInflowCents,
      kind: "total",
      tone: "green",
    },
    ...expenseRows,
    {
      label: "Despesas do período",
      cents: expensesCents,
      kind: "total",
      tone: "red",
      negative: true,
    },
    {
      label: "Líquido do período",
      cents: netCents,
      kind: "net",
      tone: netCents >= 0 ? "green" : "red",
    },
    ...(summary.capitalContributionsCents > 0
      ? [
          {
            label: "Aportes (capital, fora do líquido)",
            cents: summary.capitalContributionsCents,
          } as Row,
          {
            label: "Saldo do período (com aportes)",
            cents: balanceWithCapitalCents,
            kind: "total",
          } as Row,
        ]
      : []),
  ];

  return (
    <>
      <div className="fm-subhead">Receitas e despesas do período</div>
      <div className="fm-zebra">
        {rows.map((row) => (
          <div
            key={row.label}
            className={`fm-kv${row.kind === "total" ? " fm-kv-total" : ""}${
              row.kind === "net" ? " fm-kv-net" : ""
            }`}
          >
            <span className="fm-kv-label">{row.label}</span>
            <span
              className={`fm-kv-value${
                row.tone === "green"
                  ? " fm-value-green"
                  : row.tone === "red"
                    ? " fm-value-red"
                    : ""
              }`}
            >
              {signed(row)}
            </span>
          </div>
        ))}
      </div>
    </>
  );
};
