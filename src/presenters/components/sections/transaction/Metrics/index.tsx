// src/presenters/components/sections/transaction/Metrics/index.tsx
// Métricas do topo de Transações: Entradas, Saídas, Saldo e Fiado pendente.
import { useMemo, useState } from "react";
import { Transaction } from "../../../../../domain/entities/Transaction";
import type { CivilPeriod } from "../../../../../domain/civilDate";
import { summarizeTransactions } from "../../../../../domain/services/FinancialSummary";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { useMoneyPlaces } from "../../../../contexts/MoneyPlacesContext";
import { civilInPeriod } from "../../../../../domain/civilDate";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import styles from "./metrics.module.css";

interface MetricsProps {
  filteredTransactions?: Transaction[];
  transactions: Transaction[];
  period?: CivilPeriod;
  onCreditClick?: () => void;
}

export default function Metrics({
  transactions,
  period,
  onCreditClick,
}: MetricsProps) {
  const { creditPayments } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { moneyTransfers } = useMoneyPlaces();
  const [expanded, setExpanded] = useState<string | null>(null);

  // Mesmo resumo do Início: pedidos entram no caixa em cada pagamento
  // e no vendido na entrega — sem divergir entre telas.
  const summary = useMemo(
    () =>
      summarizeTransactions(transactions, period, creditPayments, orders, orderPayments),
    [transactions, period, creditPayments, orders, orderPayments]
  );

  // Taxas da maquininha já descontadas nas quedas do período: o saldo
  // real é entradas − saídas − taxas (bate com o Início).
  const periodFeesCents = useMemo(
    () =>
      moneyTransfers
        .filter((t) => t.isActive && t.feeCents > 0 && civilInPeriod(t.dateCivil, period))
        .reduce((sum, t) => sum + t.feeCents, 0),
    [moneyTransfers, period]
  );

  const cards = [
    {
      id: "inflow",
      label: "Entradas",
      valueCents: summary.cashInflowCents,
      tone: "green" as const,
      details: [
        { label: "Vendas recebidas", valueCents: summary.cashSalesCents },
        { label: "Serviços recebidos", valueCents: summary.cashServicesCents },
        { label: "Fiado recebido no período", valueCents: summary.cashCreditReceivedCents },
        { label: "Pedidos recebidos (sinais e saldos)", valueCents: summary.cashOrderReceivedCents },
        { label: "Vendido no período (mesmo sem receber)", valueCents: summary.accrualRevenueCents },
      ],
    },
    {
      id: "outflow",
      label: "Saídas",
      valueCents: summary.cashOutflowCents + periodFeesCents,
      tone: "red" as const,
      sign: "− ",
      details: [
        { label: "Compras e pagamentos", valueCents: summary.cashOutflowCents },
        ...(periodFeesCents > 0
          ? [{ label: "Taxas da maquininha (já descontadas)", valueCents: periodFeesCents }]
          : []),
      ],
    },
    {
      id: "balance",
      label: "Saldo do período",
      valueCents: summary.cashBalanceCents - periodFeesCents,
      tone: "neutral" as const,
      details: [
        { label: "Entradas de caixa", valueCents: summary.cashInflowCents },
        { label: "Aportes (capital)", valueCents: summary.capitalContributionsCents },
        { label: "Saídas (compras e pagamentos)", valueCents: -summary.cashOutflowCents },
        ...(periodFeesCents > 0
          ? [{ label: "Taxas da maquininha (já descontadas)", valueCents: -periodFeesCents }]
          : []),
      ],
    },
    {
      id: "credit",
      label: "Fiado pendente",
      valueCents: summary.receivableCents,
      tone: "amber" as const,
      clickable: true,
      details: [],
    },
  ];

  return (
    <div className={styles.grid}>
      {cards.map((card) => {
        const isOpen = expanded === card.id;
        const head = (
          <>
            <span className={styles.label}>{card.label}</span>
            <span
              className={`${styles.value} ${
                card.tone === "green"
                  ? styles.green
                  : card.tone === "red"
                    ? styles.red
                    : card.tone === "amber"
                      ? styles.amber
                      : ""
              }`}
            >
              {card.sign ?? ""}
              {formatCurrency(card.valueCents)}
            </span>
            {card.clickable && <span className={styles.hint}>Ver fiados</span>}
            {!card.clickable && card.details.length > 0 && (
              <span className={styles.hint}>{isOpen ? "Ocultar detalhes" : "Ver detalhes"}</span>
            )}
          </>
        );
        return (
          <div key={card.id} className={styles.card}>
            <button
              type="button"
              className={styles.cardHead}
              aria-expanded={card.clickable ? undefined : isOpen}
              onClick={() => {
                if (card.clickable && onCreditClick) {
                  onCreditClick();
                  return;
                }
                setExpanded(isOpen ? null : card.id);
              }}
            >
              {head}
            </button>
            {isOpen && card.details.length > 0 && (
              <div className={styles.details}>
                {card.details.map((d) => (
                  <div key={d.label} className="fm-kv">
                    <span className="fm-kv-label">{d.label}</span>
                    <span className={`fm-kv-value ${d.valueCents < 0 ? styles.red : ""}`}>
                      {formatCurrency(d.valueCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
