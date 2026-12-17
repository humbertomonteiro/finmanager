import React from "react";
import { formatCurrency } from "../../../../utils/formatCurrency";
import {
  CASH_METHODS,
  CASH_METHOD_LABELS,
  CASH_SOURCES,
  CASH_SOURCE_LABELS,
  type CashClosingTotals,
} from "../../../../domain/services/cashClosing";
import styles from "./cashClosing.module.css";

/**
 * Resumo de caixa do dia: entradas por forma de pagamento e origem,
 * saídas por forma, líquido por forma e o dinheiro esperado na gaveta.
 * Fiado vendido aparece só como informação (fora do esperado).
 */
export const DaySummaryView: React.FC<{ totals: CashClosingTotals }> = ({
  totals,
}) => {
  const activeMethods = CASH_METHODS.filter(
    (method) =>
      totals.inflowByMethod[method] !== 0 ||
      totals.outflowByMethod[method] !== 0
  );

  return (
    <div className={styles.summaryTable}>
      {activeMethods.length === 0 && (
        <p className={styles.hint}>Nenhum movimento de caixa neste dia.</p>
      )}
      {activeMethods.map((method) => (
        <div key={method} className={styles.methodBlock}>
          <div className={styles.methodHeader}>
            <span>{CASH_METHOD_LABELS[method]}</span>
            <span className={styles.methodNet}>
              {formatCurrency(totals.netByMethod[method])}
            </span>
          </div>
          {CASH_SOURCES.filter(
            (source) => totals.inflowByMethodSource[method][source] !== 0
          ).map((source) => (
            <div key={source} className={styles.sourceRow}>
              <span>{CASH_SOURCE_LABELS[source]}</span>
              <span>
                {formatCurrency(totals.inflowByMethodSource[method][source])}
              </span>
            </div>
          ))}
          {totals.outflowByMethod[method] !== 0 && (
            <div className={`${styles.sourceRow} ${styles.sourceOut}`}>
              <span>Saídas pagas</span>
              <span>− {formatCurrency(totals.outflowByMethod[method])}</span>
            </div>
          )}
        </div>
      ))}

      <div className={styles.totalRow}>
        <span>Entradas do dia</span>
        <span>{formatCurrency(totals.totalInflowCents)}</span>
      </div>
      <div className={styles.totalRow}>
        <span>Saídas do dia</span>
        <span>− {formatCurrency(totals.totalOutflowCents)}</span>
      </div>
      <div className={styles.totalRow}>
        <span>Líquido do dia</span>
        <span>{formatCurrency(totals.netCents)}</span>
      </div>

      <div className={styles.expectedCash}>
        <span>Dinheiro esperado na gaveta</span>
        <span className={styles.expectedCashValue}>
          {formatCurrency(totals.expectedCashCents)}
        </span>
      </div>
      <p className={styles.hint}>
        Esperado = dinheiro recebido no dia menos as saídas pagas em dinheiro.
        Pix e cartão não passam pela gaveta.
      </p>

      {totals.fiadoSoldCount > 0 && (
        <div className={styles.fiadoInfo}>
          Fiado vendido neste dia: {formatCurrency(totals.fiadoSoldCents)} em{" "}
          {totals.fiadoSoldCount} venda(s)
          {totals.fiadoSoldRemainingCents > 0
            ? ` — ainda faltam receber ${formatCurrency(totals.fiadoSoldRemainingCents)}`
            : " — já recebido"}
          . Fiado vendido não entra no dinheiro esperado; só conta quando o
          cliente paga.
        </div>
      )}
    </div>
  );
};
