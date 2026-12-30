// src/presenters/components/sections/closing/CashClosingList/index.tsx
// Fechamento de caixa: esperado primeiro, contagem depois, diferença ao
// vivo; dias pendentes como lista de tarefas com o esperado de cada dia.
import React, { useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { useClosing } from "../../../../contexts/ClosingContext";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { useMoneyPlaces } from "../../../../contexts/MoneyPlacesContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import { placeDayMovements } from "../../../../../domain/services/moneyPlaces";
import {
  formatCivilDate,
  todayCivilDate,
} from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import {
  computeDaySummary,
  differenceLabel,
  entriesForDate,
  isLockedDayError,
  unclosedEntryDates,
  type CashEntries,
} from "../../../../../domain/services/cashClosing";
import type { CashClosing } from "../../../../../domain/entities/CashClosing";
import {
  PAYMENT_METHOD_LABELS,
  type Transaction,
} from "../../../../../domain/entities/Transaction";
import { saleDescription } from "../../../../../domain/services/fiado";
import { DaySummaryView } from "../DaySummaryView";
import {
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../CorrectionReason";
import { EmptyState } from "../../../shared/EmptyState";
import { DateField } from "../../../shared/DateField";
import styles from "../cashClosing.module.css";

const TYPE_LABELS: Record<string, string> = {
  sale: "Venda",
  credit_sale: "Fiado",
  credit_service: "Serviço fiado",
  purchase: "Compra",
  payment: "Pagamento",
  aporte: "Aporte",
  service: "Serviço",
  adjustment: "Ajuste de estoque",
};

function entryDescription(tx: Transaction): string {
  if (tx.items.length > 0) return saleDescription(tx);
  if (tx.description?.trim()) return tx.description.trim();
  return TYPE_LABELS[tx.type] ?? tx.type;
}

function formatMoment(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Fortaleza",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function differencePill(closing: CashClosing): React.ReactNode {
  const ok = closing.differenceCents === 0;
  return (
    <span className={`fm-pill ${ok ? "fm-pill-green" : "fm-pill-red"}`}>
      {differenceLabel(closing.differenceCents)}
    </span>
  );
}

interface CashClosingListProps {
  /** Abre o formulário de transação em modo de correção (com motivo). */
  onEditTransaction: (transaction: Transaction, reason: string) => void;
  /** Abre o formulário de nova transação datada no dia fechado, como correção. */
  onNewCorrection: (dateCivil: string, reason: string) => void;
}

export const CashClosingList: React.FC<CashClosingListProps> = ({
  onEditTransaction,
  onNewCorrection,
}) => {
  const {
    closings,
    closeDay,
    correctCountedCash,
    closingForDate,
    fetchClosings,
  } = useClosing();
  const {
    transactions,
    creditPayments,
    deleteTransaction,
    undoFiadoPayment,
  } = useTransaction();
  const { orderPayments, undoOrderPayment } = useOrders();
  const { moneyTransfers, settleCardPayment } = useMoneyPlaces();
  const { settings } = useSettings();

  const today = todayCivilDate();
  const entries: CashEntries = useMemo(
    () => ({ transactions, creditPayments, orderPayments, moneyTransfers }),
    [transactions, creditPayments, orderPayments, moneyTransfers]
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [closeDate, setCloseDate] = useState(today);
  const [closeDateValid, setCloseDateValid] = useState(true);
  const [countedInput, setCountedInput] = useState("");
  const [accountInput, setAccountInput] = useState("");
  const [note, setNote] = useState("");
  const [showCloseForm, setShowCloseForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const [modal, setModal] = useState<CorrectionModalRequest | null>(null);
  const [countedModal, setCountedModal] = useState<CashClosing | null>(null);

  const todayClosing = closingForDate(today);
  const todaySummary = useMemo(
    () => computeDaySummary(today, entries),
    [today, entries]
  );
  const unclosedDays = useMemo(
    () => unclosedEntryDates(entries, closings, today),
    [entries, closings, today]
  );
  const unclosedSummaries = useMemo(
    () =>
      unclosedDays.map((date) => ({
        date,
        expectedCashCents: computeDaySummary(date, entries).expectedCashCents,
      })),
    [unclosedDays, entries]
  );
  const selected = closings.find((c) => c.id === selectedId) ?? null;

  const closeSummary = useMemo(
    () => computeDaySummary(closeDate, entries),
    [closeDate, entries]
  );
  const countedCents = tryParseMoneyToCents(countedInput);
  const differenceCents =
    countedCents === null ? null : countedCents - closeSummary.expectedCashCents;
  const settlementConfig = {
    cardFeePercentage: settings.cardFeePercentage,
    cardSettlementDays: settings.cardSettlementDays,
  };
  const accountMovements = placeDayMovements(closeDate, entries, settlementConfig);
  const selectedMovements = selected
    ? placeDayMovements(selected.dateCivil, entries, settlementConfig)
    : undefined;

  const handleSettleFromClosing = async (
    source: import("../../../../../domain/services/moneyPlaces").CardSettlementSource
  ) => {
    try {
      await settleCardPayment(source);
      setFeedback({
        message: `${formatCurrency(source.netCents)} caiu na conta (${source.title}).`,
        ok: true,
      });
    } catch (err) {
      if (isLockedDayError(err)) {
        setModal({
          title: "Confirmar queda em dia fechado",
          description: err.message,
          confirmLabel: "Confirmar com correção",
          onConfirm: async (reason) => {
            await settleCardPayment(source, todayCivilDate(), { reason });
            setFeedback({ message: "Queda confirmada com correção registrada.", ok: true });
          },
        });
        return;
      }
      setFeedback({ message: errorMessage(err), ok: false });
    }
  };
  const accountCents =
    accountInput.trim() === "" ? undefined : tryParseMoneyToCents(accountInput);
  const accountDifferenceCents =
    accountCents === undefined || accountCents === null
      ? null
      : accountCents - accountMovements.contaNetCents;
  const anyDifference =
    (differenceCents !== null && differenceCents !== 0) ||
    (accountDifferenceCents !== null && accountDifferenceCents !== 0);
  const closeDateAlreadyClosed = closingForDate(closeDate);

  const openCloseForm = (dateCivil: string) => {
    setCloseDate(dateCivil);
    setCountedInput("");
    setAccountInput("");
    setNote("");
    setShowCloseForm(true);
    setFeedback(null);
  };

  const handleCloseDay = async () => {
    setFeedback(null);
    if (!closeDateValid) {
      setFeedback({
        message: "Informe uma data válida no formato dd/mm/aaaa.",
        ok: false,
      });
      return;
    }
    if (countedCents === null || countedCents < 0) {
      setFeedback({
        message: "Informe o dinheiro contado na gaveta (ex.: 152,30).",
        ok: false,
      });
      return;
    }
    if (accountCents === null) {
      setFeedback({
        message: "Confira o valor do extrato da conta (ex.: 420,00) ou deixe em branco.",
        ok: false,
      });
      return;
    }
    if (anyDifference && note.trim().length < 3) {
      setFeedback({
        message:
          "Alguma contagem não bateu com o esperado. Escreva uma observação explicando a diferença antes de fechar.",
        ok: false,
      });
      return;
    }
    setBusy(true);
    try {
      const closing = await closeDay({
        dateCivil: closeDate,
        countedCashCents: countedCents,
        countedAccountCents: accountCents,
        note: note.trim() || undefined,
      });
      setShowCloseForm(false);
      setSelectedId(closing.id!);
      setFeedback({
        message: `Dia ${formatCivilDate(closeDate)} fechado: ${differenceLabel(closing.differenceCents)}.`,
        ok: true,
      });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const afterCorrection = async (message: string) => {
    await fetchClosings();
    setFeedback({ message, ok: true });
  };

  // ── Detalhe do fechamento ─────────────────────────────────────────────
  if (selected) {
    const dayEntries = entriesForDate(selected.dateCivil, entries);
    return (
      <div className={styles.container}>
        <div className={styles.pageHeader}>
          <div>
            <h2 className={styles.pageTitle}>
              Fechamento de {formatCivilDate(selected.dateCivil)}
            </h2>
            <p className={styles.pageSub}>
              Fechado em {formatMoment(selected.closedAt)}
            </p>
          </div>
          <button
            type="button"
            className="fm-btn fm-btn-secondary"
            onClick={() => setSelectedId(null)}
          >
            Voltar
          </button>
        </div>

        {feedback && (
          <p
            className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
            role="status"
          >
            {feedback.message}
          </p>
        )}

        <div className={styles.badgeRow}>
          {differencePill(selected)}
          {selected.corrected && (
            <span className="fm-pill fm-pill-purple">Corrigido</span>
          )}
        </div>

        <div className={styles.detailGrid}>
          <div className={styles.detailItem}>
            <div className={styles.detailLabel}>Esperado na gaveta</div>
            <div className={styles.detailValue}>
              {formatCurrency(selected.totals.expectedCashCents)}
            </div>
          </div>
          <div className={styles.detailItem}>
            <div className={styles.detailLabel}>Contado na gaveta</div>
            <div className={styles.detailValue}>
              {formatCurrency(selected.countedCashCents)}
            </div>
          </div>
          <div className={styles.detailItem}>
            <div className={styles.detailLabel}>Diferença</div>
            <div
              className={`${styles.detailValue} ${
                selected.differenceCents === 0 ? styles.diffOk : styles.diffBad
              }`}
            >
              {differenceLabel(selected.differenceCents)}
            </div>
          </div>
        </div>

        {selected.note && (
          <div className="fm-card">
            <h3 className="fm-section-title">Observação do fechamento</h3>
            <p className={styles.noteText}>{selected.note}</p>
          </div>
        )}

        <div className="fm-card">
          <h3 className="fm-section-title">Resumo do dia</h3>
          <DaySummaryView
            totals={selected.totals}
            places={selectedMovements}
            closing={selected}
            onSettle={(source) => void handleSettleFromClosing(source)}
          />
        </div>

        <div className="fm-card">
          <h3 className="fm-section-title">Corrigir este dia fechado</h3>
          <p className="fm-hint">
            Dia fechado só muda com motivo registrado. A correção entra no
            histórico abaixo e os totais são recalculados.
          </p>
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              onClick={() =>
                setModal({
                  title: "Lançar correção neste dia",
                  description: `Um novo lançamento datado de ${formatCivilDate(selected.dateCivil)} entra como correção deste fechamento.`,
                  confirmLabel: "Continuar para o lançamento",
                  onConfirm: async (reason) => {
                    onNewCorrection(selected.dateCivil, reason);
                  },
                })
              }
            >
              Lançar correção
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              onClick={() => setCountedModal(selected)}
            >
              Corrigir contagem
            </button>
          </div>
        </div>

        <div className="fm-card">
          <h3 className="fm-section-title">Lançamentos do dia</h3>
          <p className="fm-hint">
            Editar ou excluir qualquer um deles é uma correção com motivo.
          </p>
          {dayEntries.transactions.length === 0 &&
            dayEntries.creditPayments.length === 0 &&
            dayEntries.orderPayments.length === 0 && (
              <p className="fm-hint">Nenhum lançamento neste dia.</p>
            )}
          {dayEntries.transactions.map((tx) => (
            <div key={tx.id} className={styles.entryRow}>
              <div className="fm-row-main">
                <div className="fm-row-title">
                  {TYPE_LABELS[tx.type] ?? tx.type} — {entryDescription(tx)}
                </div>
                <div className="fm-row-meta">
                  {tx.customerName ? `${tx.customerName} · ` : ""}
                  {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
                  {tx.isCredit && tx.remainingCents > 0
                    ? ` · faltam ${formatCurrency(tx.remainingCents)}`
                    : ""}
                </div>
              </div>
              <div className="fm-actions">
                <span className="fm-row-value">{formatCurrency(tx.valueCents)}</span>
                <button
                  type="button"
                  className="fm-btn fm-btn-secondary fm-btn-sm"
                  onClick={() =>
                    setModal({
                      title: "Editar lançamento de dia fechado",
                      description: `Editar "${entryDescription(tx)}" corrige o fechamento de ${formatCivilDate(selected.dateCivil)}.`,
                      confirmLabel: "Continuar para a edição",
                      onConfirm: async (reason) => {
                        onEditTransaction(tx, reason);
                      },
                    })
                  }
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="fm-btn fm-btn-danger-text fm-btn-sm"
                  onClick={() =>
                    setModal({
                      title: "Excluir lançamento de dia fechado",
                      description: `Excluir "${entryDescription(tx)}" (${formatCurrency(tx.valueCents)}) corrige o fechamento de ${formatCivilDate(selected.dateCivil)} e recalcula os totais.`,
                      confirmLabel: "Excluir com correção",
                      onConfirm: async (reason) => {
                        await deleteTransaction(tx, { reason });
                        await afterCorrection(
                          "Lançamento excluído e fechamento recalculado."
                        );
                      },
                    })
                  }
                >
                  Excluir
                </button>
              </div>
            </div>
          ))}
          {dayEntries.creditPayments.map((payment) => (
            <div key={payment.id} className={styles.entryRow}>
              <div className="fm-row-main">
                <div className="fm-row-title">
                  Fiado recebido — {payment.customerName}
                </div>
                <div className="fm-row-meta">
                  {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                  {payment.isActive ? "" : " · desfeito"}
                </div>
              </div>
              <div className="fm-actions">
                <span className="fm-row-value">{formatCurrency(payment.amountCents)}</span>
                {payment.isActive && (
                  <button
                    type="button"
                    className="fm-btn fm-btn-danger-text fm-btn-sm"
                    onClick={() =>
                      setModal({
                        title: "Desfazer pagamento de dia fechado",
                        description: `Desfazer o recebimento de ${formatCurrency(payment.amountCents)} de ${payment.customerName} corrige o fechamento de ${formatCivilDate(selected.dateCivil)}.`,
                        confirmLabel: "Desfazer com correção",
                        onConfirm: async (reason) => {
                          await undoFiadoPayment(payment.id!, { reason });
                          await afterCorrection(
                            "Pagamento desfeito e fechamento recalculado."
                          );
                        },
                      })
                    }
                  >
                    Desfazer
                  </button>
                )}
              </div>
            </div>
          ))}
          {dayEntries.orderPayments.map((payment) => (
            <div key={payment.id} className={styles.entryRow}>
              <div className="fm-row-main">
                <div className="fm-row-title">
                  Pedido {payment.isDeposit ? "(sinal)" : "(saldo)"} —{" "}
                  {payment.orderTitle}
                </div>
                <div className="fm-row-meta">
                  {payment.customerName} ·{" "}
                  {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                  {payment.isActive ? "" : " · desfeito"}
                </div>
              </div>
              <div className="fm-actions">
                <span className="fm-row-value">{formatCurrency(payment.amountCents)}</span>
                {payment.isActive && (
                  <button
                    type="button"
                    className="fm-btn fm-btn-danger-text fm-btn-sm"
                    onClick={() =>
                      setModal({
                        title: "Desfazer pagamento de dia fechado",
                        description: `Desfazer o recebimento de ${formatCurrency(payment.amountCents)} do pedido "${payment.orderTitle}" corrige o fechamento de ${formatCivilDate(selected.dateCivil)}.`,
                        confirmLabel: "Desfazer com correção",
                        onConfirm: async (reason) => {
                          await undoOrderPayment(payment.id!, { reason });
                          await afterCorrection(
                            "Pagamento desfeito e fechamento recalculado."
                          );
                        },
                      })
                    }
                  >
                    Desfazer
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="fm-card">
          <h3 className="fm-section-title">Histórico de correções</h3>
          {selected.corrections.length === 0 ? (
            <p className="fm-hint">
              Nenhuma correção: o dia está como foi fechado.
            </p>
          ) : (
            selected.corrections.map((correction) => (
              <div key={correction.id} className={styles.correctionItem}>
                <div className={styles.correctionSummary}>
                  {correction.summary}
                </div>
                <div className={styles.correctionMeta}>
                  {formatMoment(correction.createdAt)}
                </div>
                <div className={`${styles.correctionReason} fm-clamp-2`} title={correction.reason}>
                  Motivo: {correction.reason}
                </div>
                {correction.changes.length > 0 && (
                  <ul className={styles.changeList}>
                    {correction.changes.map((change, index) => (
                      <li
                        key={index}
                        className="fm-clamp-2"
                        title={`${change.label}: ${change.before} → ${change.after}`}
                      >
                        {change.label}: {change.before} → {change.after}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>

        {modal && (
          <CorrectionReasonModal
            request={modal}
            onClose={() => setModal(null)}
          />
        )}
        {countedModal && (
          <CountedCorrectionModal
            closing={countedModal}
            onClose={() => setCountedModal(null)}
            onConfirm={async (counted, reason) => {
              await correctCountedCash(countedModal.id!, counted, { reason });
              setFeedback({
                message: "Contagem corrigida e registrada no fechamento.",
                ok: true,
              });
            }}
          />
        )}
      </div>
    );
  }

  // ── Lista / fechamento ────────────────────────────────────────────────
  return (
    <div className={styles.container}>
      <p className={styles.pageSub}>
        Passo 1: confira o esperado. Passo 2: conte a gaveta. Passo 3: confirme e trave o dia.
      </p>

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      <div className="fm-card">
        <h2 className="fm-section-title">Caixa de hoje</h2>
        {todayClosing ? (
          <>
            <p className="fm-hint">
              Hoje já está fechado. Esperado{" "}
              {formatCurrency(todayClosing.totals.expectedCashCents)}, contado{" "}
              {formatCurrency(todayClosing.countedCashCents)} —{" "}
              {differenceLabel(todayClosing.differenceCents)}.
            </p>
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-secondary"
                onClick={() => setSelectedId(todayClosing.id!)}
              >
                Ver fechamento de hoje
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.expectedLabel}>Dinheiro esperado na gaveta</div>
            <div className={styles.expectedValue}>
              {formatCurrency(todaySummary.expectedCashCents)}
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Entradas de hoje</span>
              <span className="fm-kv-value">{formatCurrency(todaySummary.totalInflowCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Saídas de hoje</span>
              <span className="fm-kv-value">− {formatCurrency(todaySummary.totalOutflowCents)}</span>
            </div>
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                onClick={() => openCloseForm(today)}
              >
                Fechar o dia de hoje
              </button>
            </div>
          </>
        )}
      </div>

      {unclosedSummaries.length > 0 && (
        <section aria-label="Dias ainda não fechados">
          <h2 className="fm-section-title">Dias ainda não fechados</h2>
          <p className="fm-hint">
            Estes dias tiveram movimento e ainda não foram fechados. Dá para
            fechar agora, contando o dinheiro daquele dia.
          </p>
          <div className="fm-list">
            {unclosedSummaries.map(({ date, expectedCashCents }) => (
              <div key={date} className="fm-list-item">
                <div className="fm-row">
                  <span className="fm-row-main">
                    <span className="fm-row-title">
                      {date === today ? "Hoje" : formatCivilDate(date)}
                    </span>
                    <span className="fm-row-meta">
                      Esperado na gaveta: {formatCurrency(expectedCashCents)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="fm-btn fm-btn-secondary"
                    onClick={() => openCloseForm(date)}
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {showCloseForm && (
        <div className="fm-card">
          <h2 className="fm-section-title">
            Fechar {formatCivilDate(closeDate)}
          </h2>
          <p className="fm-hint">
            Confira o esperado, conte o dinheiro da gaveta e confirme. Depois
            de fechado, o dia fica travado: qualquer mudança vira correção com
            motivo registrado.
          </p>

          <div>
            <label className="fm-field-label" htmlFor="close-date">
              Dia a fechar
            </label>
            <DateField
              id="close-date"
              value={closeDate}
              max={today}
              onChange={setCloseDate}
              onValidityChange={setCloseDateValid}
              required
            />
          </div>

          {closeDateAlreadyClosed ? (
            <p className="fm-feedback fm-feedback-warn">
              O dia {formatCivilDate(closeDate)} já está fechado. Para mudar
              algo nele, abra o fechamento e use a correção com motivo.
            </p>
          ) : (
            <>
              {/* Passo 1: conferir */}
              <h3 className="fm-section-title">1 · Confira o esperado</h3>
              <DaySummaryView
                totals={closeSummary}
                places={accountMovements}
                onSettle={(source) => void handleSettleFromClosing(source)}
              />

              {/* 2º: a contagem */}
              <div>
                <label className="fm-field-label" htmlFor="close-counted">
                  2 · Conte o dinheiro da gaveta (R$)
                </label>
                <input
                  id="close-counted"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={countedInput}
                  onChange={(e) => setCountedInput(e.target.value)}
                />
              </div>

              <div>
                <label className="fm-field-label" htmlFor="close-account">
                  Confira também a conta (R$, opcional)
                </label>
                <input
                  id="close-account"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={accountInput}
                  onChange={(e) => setAccountInput(e.target.value)}
                />
                <p className="fm-hint">
                  Movimento esperado da conta no dia:{" "}
                  {formatCurrency(accountMovements.contaNetCents)} (Pix e
                  movimentações).
                </p>
              </div>
              {accountDifferenceCents !== null && (
                <p
                  className={`${styles.differenceLine} ${
                    accountDifferenceCents === 0 ? styles.diffOk : styles.diffBad
                  }`}
                  role="status"
                >
                  Conta: {differenceLabel(accountDifferenceCents)}
                  {accountDifferenceCents !== 0
                    ? ` (extrato ${formatCurrency(accountCents ?? 0)} × movimento ${formatCurrency(accountMovements.contaNetCents)})`
                    : ""}
                </p>
              )}

              {/* 3º: a diferença, ao vivo */}
              {differenceCents !== null && (
                <p
                  className={`${styles.differenceLine} ${
                    differenceCents === 0 ? styles.diffOk : styles.diffBad
                  }`}
                  role="status"
                >
                  Diferença: {differenceLabel(differenceCents)}
                  {differenceCents !== 0
                    ? ` (contado ${formatCurrency(countedCents ?? 0)} × esperado ${formatCurrency(closeSummary.expectedCashCents)})`
                    : ""}
                </p>
              )}

              <div>
                <label className="fm-field-label" htmlFor="close-note">
                  Observação{" "}
                  {anyDifference
                    ? "(obrigatória: alguma contagem não bateu)"
                    : "(opcional)"}
                </label>
                <textarea
                  id="close-note"
                  placeholder="Ex.: faltou o troco de uma venda em dinheiro"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                />
              </div>
              {closeDate === today && (
                <p className="fm-feedback fm-feedback-warn">
                  Atenção: fechando hoje, qualquer lançamento novo de hoje só
                  entra depois como correção com motivo.
                </p>
              )}
              <div className="fm-actions">
                <button
                  type="button"
                  className="fm-btn fm-btn-primary"
                  onClick={handleCloseDay}
                  disabled={busy || !closeDateValid}
                >
                  {busy
                    ? "Fechando…"
                    : `Fechar ${formatCivilDate(closeDate)}`}
                </button>
                <button
                  type="button"
                  className="fm-btn fm-btn-ghost"
                  onClick={() => setShowCloseForm(false)}
                  disabled={busy}
                >
                  Cancelar
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <section aria-label="Fechamentos anteriores">
        <h2 className="fm-section-title">Fechamentos anteriores</h2>
        {closings.length === 0 ? (
          <EmptyState
            variant="first"
            title="Nenhum dia fechado ainda"
            text="Feche o primeiro dia acima para travar o caixa e guardar o histórico."
            actionLabel="Fechar o dia de hoje"
            onAction={() => openCloseForm(today)}
          />
        ) : (
          <div className="fm-list">
            {closings.map((closing) => (
              <div key={closing.id} className="fm-list-item">
                <button
                  type="button"
                  className="fm-row"
                  onClick={() => setSelectedId(closing.id!)}
                >
                  <span className="fm-row-main">
                    <span className="fm-row-title">
                      {formatCivilDate(closing.dateCivil)}
                    </span>
                    <span className="fm-row-meta">
                      Esperado {formatCurrency(closing.totals.expectedCashCents)} ·
                      contado {formatCurrency(closing.countedCashCents)} · líquido{" "}
                      {formatCurrency(closing.totals.netCents)}
                    </span>
                  </span>
                  <span className="fm-row-side">
                    {differencePill(closing)}
                    {closing.corrected && (
                      <span className="fm-pill fm-pill-purple">Corrigido</span>
                    )}
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="fm-hint">
          {formatCount(closings.length)}{" "}
          {closings.length === 1 ? "dia fechado" : "dias fechados"} no histórico.
        </p>
      </section>
    </div>
  );
};

const CountedCorrectionModal: React.FC<{
  closing: CashClosing;
  onClose: () => void;
  onConfirm: (countedCashCents: number, reason: string) => Promise<void>;
}> = ({ closing, onClose, onConfirm }) => {
  const [countedInput, setCountedInput] = useState(
    moneyCentsToInput(closing.countedCashCents)
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const counted = tryParseMoneyToCents(countedInput);
  const difference =
    counted === null ? null : counted - closing.totals.expectedCashCents;

  const handleConfirm = async () => {
    if (counted === null || counted < 0) {
      setError("Informe o dinheiro contado na gaveta.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Escreva o motivo da correção da contagem.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(counted, reason.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label="Corrigir contagem"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className={`${styles.modal} sheetUp`}>
        <h2 className={styles.modalTitle}>Corrigir contagem</h2>
        <p className="fm-hint">
          Contagem atual: {formatCurrency(closing.countedCashCents)}. Esperado:{" "}
          {formatCurrency(closing.totals.expectedCashCents)}. A correção fica
          registrada no fechamento de {formatCivilDate(closing.dateCivil)}.
        </p>
        <div>
          <label className="fm-field-label" htmlFor="counted-correction-value">
            Novo dinheiro contado (R$)
          </label>
          <input
            id="counted-correction-value"
            inputMode="decimal"
            value={countedInput}
            onChange={(e) => setCountedInput(e.target.value)}
          />
        </div>
        {difference !== null && (
          <p
            className={`${styles.differenceLine} ${
              difference === 0 ? styles.diffOk : styles.diffBad
            }`}
          >
            Nova diferença: {differenceLabel(difference)}
          </p>
        )}
        <div>
          <label className="fm-field-label" htmlFor="counted-correction-reason">
            Motivo da correção *
          </label>
          <textarea
            id="counted-correction-reason"
            placeholder="Ex.: contei errado, tinha nota dobrada"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
          />
        </div>
        {error && <p className="fm-feedback fm-feedback-error">{error}</p>}
        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            onClick={handleConfirm}
            disabled={busy}
          >
            {busy ? "Corrigindo…" : "Salvar correção"}
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-ghost"
            onClick={onClose}
            disabled={busy}
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
};
