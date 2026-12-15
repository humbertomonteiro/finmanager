import React, { useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { useClosing } from "../../../../contexts/ClosingContext";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useOrders } from "../../../../contexts/OrderContext";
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

function differenceBadge(closing: CashClosing): React.ReactNode {
  const ok = closing.differenceCents === 0;
  return (
    <span className={`${styles.badge} ${ok ? styles.badgeOk : styles.badgeBad}`}>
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

  const today = todayCivilDate();
  const entries: CashEntries = useMemo(
    () => ({ transactions, creditPayments, orderPayments }),
    [transactions, creditPayments, orderPayments]
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [closeDate, setCloseDate] = useState(today);
  const [countedInput, setCountedInput] = useState("");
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
  const selected = closings.find((c) => c.id === selectedId) ?? null;

  const closeSummary = useMemo(
    () => computeDaySummary(closeDate, entries),
    [closeDate, entries]
  );
  const countedCents = tryParseMoneyToCents(countedInput);
  const differenceCents =
    countedCents === null ? null : countedCents - closeSummary.expectedCashCents;
  const closeDateAlreadyClosed = closingForDate(closeDate);

  const openCloseForm = (dateCivil: string) => {
    setCloseDate(dateCivil);
    setCountedInput("");
    setNote("");
    setShowCloseForm(true);
    setFeedback(null);
  };

  const handleCloseDay = async () => {
    setFeedback(null);
    if (countedCents === null || countedCents < 0) {
      setFeedback({
        message: "Informe o dinheiro contado na gaveta (ex.: 152,30).",
        ok: false,
      });
      return;
    }
    if (differenceCents !== 0 && note.trim().length < 3) {
      setFeedback({
        message:
          "A contagem não bateu com o esperado. Escreva uma observação explicando a diferença antes de fechar.",
        ok: false,
      });
      return;
    }
    setBusy(true);
    try {
      const closing = await closeDay({
        dateCivil: closeDate,
        countedCashCents: countedCents,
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
            <h1 className={styles.pageTitle}>
              Fechamento de {formatCivilDate(selected.dateCivil)}
            </h1>
            <p className={styles.pageSub}>
              Fechado em {formatMoment(selected.closedAt)}
            </p>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => setSelectedId(null)}
          >
            Voltar
          </button>
        </div>

        {feedback && (
          <p
            className={`${styles.feedback} ${
              feedback.ok ? styles.feedbackOk : styles.feedbackError
            }`}
          >
            {feedback.message}
          </p>
        )}

        <div className={styles.badgeRow}>
          {differenceBadge(selected)}
          {selected.corrected && (
            <span className={`${styles.badge} ${styles.badgeCorrected}`}>
              Corrigido
            </span>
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
          <div className={styles.detailItem}>
            <div className={styles.detailLabel}>Líquido do dia</div>
            <div className={styles.detailValue}>
              {formatCurrency(selected.totals.netCents)}
            </div>
          </div>
        </div>

        {selected.note && (
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>Observação do fechamento</h2>
            <p className={styles.hint}>{selected.note}</p>
          </div>
        )}

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Resumo do dia</h2>
          <DaySummaryView totals={selected.totals} />
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Corrigir este dia fechado</h2>
          <p className={styles.cardSub}>
            Dia fechado só muda com motivo registrado. A correção entra no
            histórico abaixo e os totais são recalculados.
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnPrimary}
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
              className={styles.btnSecondary}
              onClick={() => setCountedModal(selected)}
            >
              Corrigir contagem
            </button>
          </div>
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Lançamentos do dia</h2>
          <p className={styles.cardSub}>
            Editar ou excluir qualquer um deles é uma correção com motivo.
          </p>
          {dayEntries.transactions.length === 0 &&
            dayEntries.creditPayments.length === 0 &&
            dayEntries.orderPayments.length === 0 && (
              <p className={styles.hint}>Nenhum lançamento neste dia.</p>
            )}
          {dayEntries.transactions.map((tx) => (
            <div key={tx.id} className={styles.entryRow}>
              <div>
                <div className={styles.entryMain}>
                  {TYPE_LABELS[tx.type] ?? tx.type} — {entryDescription(tx)}
                </div>
                <div className={styles.entryMeta}>
                  {tx.customerName ? `${tx.customerName} · ` : ""}
                  {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
                  {tx.isCredit && tx.remainingCents > 0
                    ? ` · faltam ${formatCurrency(tx.remainingCents)}`
                    : ""}
                </div>
              </div>
              <div className={styles.actions}>
                <span className={styles.entryValue}>
                  {formatCurrency(tx.valueCents)}
                </span>
                <button
                  type="button"
                  className={styles.btnGhost}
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
                  className={styles.btnGhostDanger}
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
              <div>
                <div className={styles.entryMain}>
                  Fiado recebido — {payment.customerName}
                </div>
                <div className={styles.entryMeta}>
                  {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                  {payment.isActive ? "" : " · desfeito"}
                </div>
              </div>
              <div className={styles.actions}>
                <span className={styles.entryValue}>
                  {formatCurrency(payment.amountCents)}
                </span>
                {payment.isActive && (
                  <button
                    type="button"
                    className={styles.btnGhostDanger}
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
              <div>
                <div className={styles.entryMain}>
                  Pedido {payment.isDeposit ? "(sinal)" : "(saldo)"} —{" "}
                  {payment.orderTitle}
                </div>
                <div className={styles.entryMeta}>
                  {payment.customerName} ·{" "}
                  {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                  {payment.isActive ? "" : " · desfeito"}
                </div>
              </div>
              <div className={styles.actions}>
                <span className={styles.entryValue}>
                  {formatCurrency(payment.amountCents)}
                </span>
                {payment.isActive && (
                  <button
                    type="button"
                    className={styles.btnGhostDanger}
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

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Histórico de correções</h2>
          {selected.corrections.length === 0 ? (
            <p className={styles.hint}>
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
                <div className={styles.correctionReason}>
                  Motivo: {correction.reason}
                </div>
                {correction.changes.length > 0 && (
                  <ul className={styles.changeList}>
                    {correction.changes.map((change, index) => (
                      <li key={index}>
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
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Fechamento de Caixa</h1>
          <p className={styles.pageSub}>
            Confira o dia, conte o dinheiro da gaveta e trave o dia.
          </p>
        </div>
      </div>

      {feedback && (
        <p
          className={`${styles.feedback} ${
            feedback.ok ? styles.feedbackOk : styles.feedbackError
          }`}
        >
          {feedback.message}
        </p>
      )}

      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Caixa de hoje</h2>
        {todayClosing ? (
          <>
            <p className={styles.cardSub}>
              Hoje já está fechado. Esperado{" "}
              {formatCurrency(todayClosing.totals.expectedCashCents)}, contado{" "}
              {formatCurrency(todayClosing.countedCashCents)} —{" "}
              {differenceLabel(todayClosing.differenceCents)}.
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setSelectedId(todayClosing.id!)}
              >
                Ver fechamento de hoje
              </button>
            </div>
          </>
        ) : (
          <>
            <p className={styles.cardSub}>
              Até agora: entradas {formatCurrency(todaySummary.totalInflowCents)},
              saídas {formatCurrency(todaySummary.totalOutflowCents)}. Dinheiro
              esperado na gaveta:{" "}
              <strong>{formatCurrency(todaySummary.expectedCashCents)}</strong>.
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => openCloseForm(today)}
              >
                Fechar o dia de hoje
              </button>
            </div>
          </>
        )}
      </div>

      {unclosedDays.length > 0 && (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Dias ainda não fechados</h2>
          <p className={styles.cardSub}>
            Estes dias tiveram movimento e ainda não foram fechados. Dá para
            fechar agora, contando o dinheiro daquele dia.
          </p>
          <div className={styles.unclosedList}>
            {unclosedDays.map((date) => (
              <div key={date} className={styles.unclosedRow}>
                <span>
                  {date === today
                    ? "Hoje"
                    : formatCivilDate(date)}{" "}
                  sem fechamento
                </span>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => openCloseForm(date)}
                >
                  Fechar {formatCivilDate(date)}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {showCloseForm && (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Fechar o dia</h2>
          <p className={styles.cardSub}>
            Confira o resumo, conte o dinheiro da gaveta e confirme. Depois de
            fechado, o dia fica travado: qualquer mudança vira correção com
            motivo registrado.
          </p>
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="close-date">
                Dia a fechar
              </label>
              <input
                id="close-date"
                className={styles.input}
                type="date"
                value={closeDate}
                max={today}
                onChange={(e) => setCloseDate(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="close-counted">
                Dinheiro contado na gaveta (R$)
              </label>
              <input
                id="close-counted"
                className={styles.input}
                inputMode="decimal"
                placeholder="0,00"
                value={countedInput}
                onChange={(e) => setCountedInput(e.target.value)}
              />
            </div>
          </div>

          {closeDateAlreadyClosed ? (
            <p className={styles.warning}>
              O dia {formatCivilDate(closeDate)} já está fechado. Para mudar
              algo nele, abra o fechamento e use a correção com motivo.
            </p>
          ) : (
            <>
              <DaySummaryView totals={closeSummary} />
              {differenceCents !== null && (
                <p
                  className={`${styles.differenceLine} ${
                    differenceCents === 0 ? styles.diffOk : styles.diffBad
                  }`}
                >
                  Diferença: {differenceLabel(differenceCents)}
                  {differenceCents !== 0
                    ? ` (contado ${formatCurrency(countedCents ?? 0)} × esperado ${formatCurrency(closeSummary.expectedCashCents)})`
                    : ""}
                </p>
              )}
              <div className={styles.field}>
                <label className={styles.label} htmlFor="close-note">
                  Observação{" "}
                  {differenceCents !== null && differenceCents !== 0
                    ? "(obrigatória: a contagem não bateu)"
                    : "(opcional)"}
                </label>
                <textarea
                  id="close-note"
                  className={styles.textarea}
                  placeholder="Ex.: faltou o troco de uma venda em dinheiro"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                />
              </div>
              {closeDate === today && (
                <p className={styles.warning}>
                  Atenção: fechando hoje, qualquer lançamento novo de hoje só
                  entra depois como correção com motivo.
                </p>
              )}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={handleCloseDay}
                  disabled={busy}
                >
                  {busy
                    ? "Fechando…"
                    : `Fechar ${formatCivilDate(closeDate)}`}
                </button>
                <button
                  type="button"
                  className={styles.btnGhost}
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

      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Fechamentos anteriores</h2>
        {closings.length === 0 ? (
          <p className={styles.hint}>
            Nenhum dia fechado ainda. Feche o primeiro dia acima.
          </p>
        ) : (
          <div className={styles.historyList}>
            {closings.map((closing) => (
              <button
                key={closing.id}
                type="button"
                className={styles.historyRow}
                onClick={() => setSelectedId(closing.id!)}
              >
                <span>
                  <span className={styles.historyDate}>
                    {formatCivilDate(closing.dateCivil)}
                  </span>
                  <span className={styles.historyMeta}>
                    Líquido {formatCurrency(closing.totals.netCents)} ·
                    esperado {formatCurrency(closing.totals.expectedCashCents)}
                  </span>
                </span>
                <span className={styles.badgeRow}>
                  {closing.corrected && (
                    <span className={`${styles.badge} ${styles.badgeCorrected}`}>
                      Corrigido
                    </span>
                  )}
                  {differenceBadge(closing)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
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
      <div className={styles.modal}>
        <h2 className={styles.modalTitle}>Corrigir contagem</h2>
        <p className={styles.modalText}>
          Contagem atual: {formatCurrency(closing.countedCashCents)}. Esperado:{" "}
          {formatCurrency(closing.totals.expectedCashCents)}. A correção fica
          registrada no fechamento de {formatCivilDate(closing.dateCivil)}.
        </p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="counted-correction-value">
            Novo dinheiro contado (R$)
          </label>
          <input
            id="counted-correction-value"
            className={styles.input}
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
        <div className={styles.field}>
          <label className={styles.label} htmlFor="counted-correction-reason">
            Motivo da correção *
          </label>
          <textarea
            id="counted-correction-reason"
            className={styles.textarea}
            placeholder="Ex.: contei errado, tinha nota dobrada"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
          />
        </div>
        {error && <p className={styles.inlineError}>{error}</p>}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={handleConfirm}
            disabled={busy}
          >
            {busy ? "Corrigindo…" : "Salvar correção"}
          </button>
          <button
            type="button"
            className={styles.btnGhost}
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
