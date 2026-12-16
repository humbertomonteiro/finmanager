// src/presenters/components/sections/transaction/Metrics/index.tsx
import { useMemo, useState } from "react";
import { Transaction } from "../../../../../domain/entities/Transaction";
import type { CivilPeriod } from "../../../../../domain/civilDate";
import { summarizeTransactions } from "../../../../../domain/services/FinancialSummary";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import styles from "./metrics.module.css";

interface MetricsProps {
  /** Mantido por compatibilidade; o cálculo usa `transactions` + período. */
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
  const [expanded, setExpanded] = useState<string | null>(null);

  const summary = useMemo(
    () => summarizeTransactions(transactions, period, creditPayments),
    [transactions, period, creditPayments]
  );

  const cards = [
    {
      id: "accrual",
      label: "Vendido (competência)",
      valueCents: summary.accrualRevenueCents,
      variant: "green",
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" />
        </svg>
      ),
      details: [
        { label: "Produtos (sem acréscimo)", valueCents: summary.productAccrualBaseCents },
        { label: "Serviços", valueCents: summary.serviceAccrualCents },
        { label: "Acréscimo de fiado", valueCents: summary.creditMarkupCents },
      ],
    },
    {
      id: "cash",
      label: "Entrou em caixa",
      valueCents: summary.cashInflowCents,
      variant: "green",
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <circle cx="12" cy="12" r="2" />
          <path d="M6 12h.01M18 12h.01" />
        </svg>
      ),
      details: [
        { label: "Vendas recebidas", valueCents: summary.cashSalesCents },
        { label: "Serviços recebidos", valueCents: summary.cashServicesCents },
        { label: "Fiado recebido no período", valueCents: summary.cashCreditReceivedCents },
        { label: "Aportes (capital, fora da receita)", valueCents: summary.capitalContributionsCents },
      ],
    },
    {
      id: "balance",
      label: "Saldo de caixa do período",
      valueCents: summary.cashBalanceCents,
      variant: summary.cashBalanceCents >= 0 ? "green" : "red",
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
          <polyline points="16 7 22 7 22 13" />
        </svg>
      ),
      details: [
        { label: "Entradas de caixa", valueCents: summary.cashInflowCents },
        { label: "Aportes", valueCents: summary.capitalContributionsCents },
        { label: "Saídas (compras e pagamentos)", valueCents: -summary.cashOutflowCents },
      ],
    },
    {
      id: "credit",
      label: "Fiado pendente",
      valueCents: summary.receivableCents,
      variant: "amber",
      clickable: true,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
        </svg>
      ),
      details: [],
    },
  ];

  return (
    <div className={styles.grid}>
      {cards.map((card) => (
        <div
          key={card.id}
          className={`${styles.card} ${styles[card.variant]} ${
            card.clickable ? styles.clickable : ""
          }`}
          onClick={() => {
            if (card.clickable && onCreditClick) {
              onCreditClick();
              return;
            }
            setExpanded(expanded === card.id ? null : card.id);
          }}
        >
          <div className={styles.cardTop}>
            <div className={styles.label}>{card.label}</div>
            <div className={styles.iconBg}>{card.icon}</div>
          </div>
          <div className={`${styles.value} ${styles[card.variant]}`}>
            {formatCurrency(card.valueCents)}
          </div>
          {card.details.length > 0 && (
            <div
              className={`${styles.details} ${
                expanded === card.id ? styles.open : ""
              }`}
            >
              {card.details.map((d) => (
                <div key={d.label} className={styles.detailRow}>
                  <span className={styles.detailLabel}>{d.label}</span>
                  <span
                    className={`${styles.detailValue} ${
                      d.valueCents < 0 ? styles.red : ""
                    }`}
                  >
                    {formatCurrency(Math.abs(d.valueCents))}
                  </span>
                </div>
              ))}
            </div>
          )}
          {card.clickable && (
            <div className={styles.clickHint}>Ver detalhes →</div>
          )}
        </div>
      ))}
    </div>
  );
}
