import React from "react";
import { formatCurrency } from "../../../../utils/formatCurrency";
import { formatCount } from "../../../../utils/formatNumber";
import {
  CASH_METHODS,
  CASH_METHOD_LABELS,
  CASH_SOURCES,
  CASH_SOURCE_LABELS,
  type CashClosingTotals,
} from "../../../../domain/services/cashClosing";
import styles from "./cashClosing.module.css";

/**
 * Resumo de caixa do dia: primeiro o dinheiro esperado na gaveta (número
 * grande) com a quebra por forma em linhas alinhadas; depois entradas,
 * saídas e o líquido do dia (uma única vez). Fiado vendido é só
 * informação (fora do esperado).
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
      <div className={styles.expectedBlock}>
        <div className={styles.expectedLabel}>Dinheiro esperado na gaveta</div>
        <div className={styles.expectedValue}>
          {formatCurrency(totals.expectedCashCents)}
        </div>
        <div className="fm-kv">
          <span className="fm-kv-label">Dinheiro recebido no dia</span>
          <span className="fm-kv-value">
            {formatCurrency(totals.inflowByMethod.dinheiro)}
          </span>
        </div>
        <div className="fm-kv">
          <span className="fm-kv-label">Saídas pagas em dinheiro</span>
          <span className="fm-kv-value">
            − {formatCurrency(totals.outflowByMethod.dinheiro)}
          </span>
        </div>
        <p className={styles.expectedHint}>
          Esperado = dinheiro recebido no dia menos as saídas pagas em
          dinheiro. Pix e cartão não passam pela gaveta.
        </p>
      </div>

      {activeMethods.length === 0 && (
        <p className="fm-hint">Nenhum movimento de caixa neste dia.</p>
      )}
      {activeMethods.map((method) => (
        <div key={method} className={styles.methodBlock}>
          <div className="fm-kv">
            <span className={styles.methodName}>{CASH_METHOD_LABELS[method]}</span>
            <span className="fm-kv-value">
              {formatCurrency(totals.netByMethod[method])}
            </span>
          </div>
          {CASH_SOURCES.filter(
            (source) => totals.inflowByMethodSource[method][source] !== 0
          ).map((source) => (
            <div key={source} className={`fm-kv ${styles.sourceRow}`}>
              <span className="fm-kv-label">{CASH_SOURCE_LABELS[source]}</span>
              <span className="fm-kv-value">
                {formatCurrency(totals.inflowByMethodSource[method][source])}
              </span>
            </div>
          ))}
          {totals.outflowByMethod[method] !== 0 && (
            <div className={`fm-kv ${styles.sourceRow}`}>
              <span className="fm-kv-label">Saídas pagas</span>
              <span className="fm-kv-value">
                − {formatCurrency(totals.outflowByMethod[method])}
              </span>
            </div>
          )}
        </div>
      ))}

      <div className={styles.totalsBlock}>
        <div className="fm-kv">
          <span className="fm-kv-label">Entradas do dia</span>
          <span className="fm-kv-value">{formatCurrency(totals.totalInflowCents)}</span>
        </div>
        <div className="fm-kv">
          <span className="fm-kv-label">Saídas do dia</span>
          <span className="fm-kv-value">− {formatCurrency(totals.totalOutflowCents)}</span>
        </div>
        <div className={`fm-kv ${styles.netRow}`}>
          <span className="fm-kv-label">
            <strong>Líquido do dia</strong>
          </span>
          <span className="fm-kv-value">{formatCurrency(totals.netCents)}</span>
        </div>
      </div>

      {totals.fiadoSoldCount > 0 && (
        <p className="fm-hint">
          Fiado vendido neste dia: {formatCurrency(totals.fiadoSoldCents)} em{" "}
          {formatCount(totals.fiadoSoldCount)} venda(s)
          {totals.fiadoSoldRemainingCents > 0
            ? ` — ainda faltam receber ${formatCurrency(totals.fiadoSoldRemainingCents)}`
            : " — já recebido"}
          . Fiado vendido não entra no dinheiro esperado; só conta quando o
          cliente paga.
        </p>
      )}
    </div>
  );
};
