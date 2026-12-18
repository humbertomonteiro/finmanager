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
import { CollapsibleSection } from "../../shared/CollapsibleSection";
import type {
  CardSettlementSource,
  PlaceDayMovements,
} from "../../../../domain/services/moneyPlaces";
import { differenceLabel } from "../../../../domain/services/cashClosing";
import { formatCivilDate } from "../../../../domain/civilDate";

/**
 * Resumo de caixa do dia: primeiro o dinheiro esperado na gaveta (número
 * grande) com a quebra por forma em linhas alinhadas; depois entradas,
 * saídas e o líquido do dia (uma única vez). Fiado vendido é só
 * informação (fora do esperado).
 */
export const DaySummaryView: React.FC<{
  totals: CashClosingTotals;
  places?: PlaceDayMovements;
  closing?: {
    countedAccountCents?: number;
    accountDifferenceCents?: number;
  };
  onSettle?: (source: CardSettlementSource) => void;
}> = ({ totals, places, closing, onSettle }) => {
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
          dinheiro e os depósitos feitos. Pix e cartão não passam pela
          gaveta.
        </p>
      </div>

      {places && (
        <CollapsibleSection
          title="Conferência por lugar"
          summary={`conta ${formatCurrency(places.contaNetCents)}`}
          defaultOpen
        >
          <div className="fm-subhead">Gaveta</div>
          <div className="fm-kv">
            <span className="fm-kv-label">Esperado na gaveta</span>
            <span className="fm-kv-value">
              {formatCurrency(places.gavetaExpectedCents)}
            </span>
          </div>

          <div className="fm-subhead">Conta</div>
          <div className="fm-kv">
            <span className="fm-kv-label">Entradas na conta (Pix e movimentações)</span>
            <span className="fm-kv-value">{formatCurrency(places.contaInCents)}</span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Saídas da conta</span>
            <span className="fm-kv-value">− {formatCurrency(places.contaOutCents)}</span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Movimento da conta no dia</span>
            <span className="fm-kv-value">{formatCurrency(places.contaNetCents)}</span>
          </div>
          {closing?.countedAccountCents !== undefined && (
            <>
              <div className="fm-kv">
                <span className="fm-kv-label">Conferido no extrato</span>
                <span className="fm-kv-value">
                  {formatCurrency(closing.countedAccountCents)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Diferença da conta</span>
                <span className="fm-kv-value">
                  {differenceLabel(closing.accountDifferenceCents ?? 0)}
                </span>
              </div>
            </>
          )}

          <div className="fm-subhead">Maquininha</div>
          <div className="fm-kv">
            <span className="fm-kv-label">Vendas no cartão no dia (bruto)</span>
            <span className="fm-kv-value">
              {formatCurrency(places.maquininhaInCents)}
            </span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Previsto para cair neste dia (líquido)</span>
            <span className="fm-kv-value">
              {formatCurrency(places.maquininhaExpectedTodayCents)}
            </span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Caiu na conta neste dia</span>
            <span className="fm-kv-value">
              {formatCurrency(places.maquininhaSettledTodayCents)}
            </span>
          </div>
          {places.expectedSettlementsToday.map((source) => (
            <div key={`${source.sourceKind}-${source.sourceId}`} className="fm-kv">
              <span className="fm-kv-label">
                {source.title} · venda de {formatCivilDate(source.dateCivil)} ·{" "}
                {source.settled ? "caiu ✓" : "ainda não caiu"}
              </span>
              <span className="fm-kv-value">
                {formatCurrency(source.netCents)}
                {!source.settled && onSettle && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="fm-link-btn"
                      onClick={() => onSettle(source)}
                    >
                      Caiu na conta
                    </button>
                  </>
                )}
              </span>
            </div>
          ))}
        </CollapsibleSection>
      )}

      {activeMethods.length === 0 && (
        <p className="fm-hint">Nenhum movimento de caixa neste dia.</p>
      )}
      {activeMethods.length > 0 && (
        <CollapsibleSection
          title="Detalhe por forma de pagamento"
          summary={`líquido ${formatCurrency(totals.netCents)}`}
        >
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
        </CollapsibleSection>
      )}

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
