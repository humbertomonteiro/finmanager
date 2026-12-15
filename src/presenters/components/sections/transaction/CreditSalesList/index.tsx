// src/presenters/components/sections/transaction/CreditSalesList/index.tsx
import { useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import {
  CorrectionReasonField,
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../closing/CorrectionReason";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "../../../../../domain/entities/Transaction";
import { FiadoCharge } from "../../../../../domain/entities/FiadoCharge";
import type { CreditPayment, ReceiptPaymentMethod } from "../../../../../domain/entities/CreditPayment";
import { formatCivilDate, todayCivilDate } from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import {
  allocatePayment,
  buildFiadoGroups,
  dueLabel,
  isOverdueSale,
  normalizeNameKey,
  saleDescription,
  summarizeFiado,
  type FiadoCustomerGroup,
} from "../../../../../domain/services/fiado";
import {
  buildChargeMessage,
  buildWhatsAppUrl,
  chooseChargeTemplateKind,
  normalizeBrazilianPhone,
} from "../../../../../domain/services/whatsapp";
import {
  buildReceiptText,
  paymentReceiptData,
} from "../../../../../domain/services/receipt";
import { shareReceiptImage } from "../../../../../infrastructure/receipt/receiptImage";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import styles from "./creditSalesList.module.css";

type FiadoTab = "open" | "settled";

const RECEIPT_METHODS: ReceiptPaymentMethod[] = ["pix", "dinheiro", "cartao", "outro"];

function formatChargeMoment(sentAt: string): string {
  const date = new Date(sentAt);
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

export const CreditSalesList: React.FC = () => {
  const {
    transactions,
    creditPayments,
    fiadoCharges,
    registerFiadoPayment,
    undoFiadoPayment,
    recordFiadoCharge,
    updateFiadoDueDate,
  } = useTransaction();
  const { customers } = useCustomer();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();

  const today = todayCivilDate();
  const [tab, setTab] = useState<FiadoTab>("open");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<ReceiptPaymentMethod>("pix");
  const [paymentCorrectionReason, setPaymentCorrectionReason] = useState("");
  const [correctionModal, setCorrectionModal] =
    useState<CorrectionModalRequest | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<CreditPayment | null>(null);
  const [dueEdits, setDueEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  const summary = useMemo(
    () => summarizeFiado(transactions, today),
    [transactions, today]
  );
  const groups = useMemo(
    () => buildFiadoGroups(transactions, customers, fiadoCharges, today),
    [transactions, customers, fiadoCharges, today]
  );
  const openGroups = useMemo(
    () => groups.filter((g) => g.openSales.length > 0),
    [groups]
  );
  const settledSales = useMemo(
    () =>
      groups
        .flatMap((g) => g.settledSales.map((sale) => ({ group: g, sale })))
        .sort((a, b) =>
          (b.sale.paidAtCivil ?? b.sale.dateCivil) <
          (a.sale.paidAtCivil ?? a.sale.dateCivil)
            ? -1
            : 1
        ),
    [groups]
  );

  const visibleGroups = useMemo(() => {
    const q = normalizeNameKey(search);
    if (!q) return openGroups;
    return openGroups.filter((g) => normalizeNameKey(g.customerName).includes(q));
  }, [openGroups, search]);

  const paymentsForGroup = (group: FiadoCustomerGroup) =>
    creditPayments.filter(
      (p) =>
        (group.customerId && p.customerId === group.customerId) ||
        (!p.customerId &&
          normalizeNameKey(p.customerName) === normalizeNameKey(group.customerName))
    );

  const handleChargeClick = (group: FiadoCustomerGroup, phoneDigits: string) => {
    const templateKind = chooseChargeTemplateKind(group.openSales, today);
    const charge = new FiadoCharge({
      customerId: group.customerId,
      customerName: group.customerName,
      sentAt: new Date().toISOString(),
      templateKind,
      totalCents: group.totalRemainingCents,
      dueDate: group.earliestDue,
      phone: phoneDigits,
    });
    recordFiadoCharge(charge).catch((err) => {
      setFeedback({
        message: `A cobrança abriu no WhatsApp, mas não consegui registrar o envio: ${errorMessage(err)}`,
        ok: false,
      });
    });
  };

  const openPaymentPanel = (group: FiadoCustomerGroup) => {
    setPaymentKey(group.key);
    setExpandedKey(group.key);
    setPaymentAmount(moneyCentsToInput(group.totalRemainingCents));
    setPaymentDate(today);
    setPaymentMethod("pix");
    setPaymentCorrectionReason("");
    setFeedback(null);
  };

  const handleRegisterPayment = async (group: FiadoCustomerGroup) => {
    setBusy(`pay-${group.key}`);
    setFeedback(null);
    try {
      const amountCents = parseMoneyToCents(paymentAmount);
      const locked = isLocked(paymentDate);
      if (locked && paymentCorrectionReason.trim().length < 3) {
        throw new Error(
          "Este recebimento é de um dia fechado: escreva o motivo da correção para registrar."
        );
      }
      const payment = await registerFiadoPayment({
        customerId: group.customerId,
        customerName: group.customerName,
        amountCents,
        dateCivil: paymentDate,
        paymentMethod,
        correction: locked
          ? { reason: paymentCorrectionReason.trim() }
          : undefined,
      });
      if (locked) await fetchClosings();
      setPaymentKey(null);
      setReceiptPayment(payment);
      setFeedback({
        message:
          payment.remainingAfterCents > 0
            ? `Pagamento registrado. Saldo restante de ${group.customerName}: ${formatCurrency(payment.remainingAfterCents)}.`
            : `Pagamento registrado. ${group.customerName} quitou o fiado.`,
        ok: true,
      });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const handleUndoPayment = async (payment: CreditPayment) => {
    if (isLocked(payment.dateCivil)) {
      setCorrectionModal({
        title: "Desfazer pagamento de dia fechado",
        description: `O recebimento de ${formatCurrency(payment.amountCents)} de ${payment.customerName} é de ${formatCivilDate(payment.dateCivil)}, um dia fechado. Desfazer é uma correção registrada no fechamento.`,
        confirmLabel: "Desfazer com correção",
        onConfirm: async (reason) => {
          await undoFiadoPayment(payment.id!, { reason });
          await fetchClosings();
          if (receiptPayment?.id === payment.id) setReceiptPayment(null);
          setFeedback({
            message: "Pagamento desfeito e fechamento recalculado.",
            ok: true,
          });
        },
      });
      return;
    }
    if (
      !confirm(
        `Desfazer o pagamento de ${formatCurrency(payment.amountCents)} de ${payment.customerName}? Os saldos voltam ao que eram.`
      )
    ) {
      return;
    }
    setBusy(`undo-${payment.id}`);
    try {
      await undoFiadoPayment(payment.id!);
      if (receiptPayment?.id === payment.id) setReceiptPayment(null);
      setFeedback({ message: "Pagamento desfeito e saldos restaurados.", ok: true });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const handleSaveDueDate = async (saleId: string) => {
    const due = dueEdits[saleId];
    if (!due) return;
    const sale = transactions.find((t) => t.id === saleId);
    if (sale && isLocked(sale.dateCivil)) {
      setCorrectionModal({
        title: "Alterar vencimento em dia fechado",
        description: `Esta venda é de ${formatCivilDate(sale.dateCivil)}, um dia fechado. Alterar o vencimento é uma correção registrada no fechamento.`,
        confirmLabel: "Salvar com correção",
        onConfirm: async (reason) => {
          await updateFiadoDueDate(saleId, due, { reason });
          await fetchClosings();
          setDueEdits((prev) => {
            const next = { ...prev };
            delete next[saleId];
            return next;
          });
          setFeedback({ message: "Vencimento atualizado.", ok: true });
        },
      });
      return;
    }
    setBusy(`due-${saleId}`);
    try {
      await updateFiadoDueDate(saleId, due);
      setDueEdits((prev) => {
        const next = { ...prev };
        delete next[saleId];
        return next;
      });
      setFeedback({ message: "Vencimento atualizado.", ok: true });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const handleReceiptImage = async (payment: CreditPayment) => {
    setBusy(`receipt-${payment.id}`);
    try {
      const delivered = await shareReceiptImage(
        paymentReceiptData(payment, settings.shopName)
      );
      setFeedback({
        message:
          delivered === "shared"
            ? "Recibo em imagem pronto para enviar."
            : "Recibo em imagem baixado. Anexe no WhatsApp do cliente.",
        ok: true,
      });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const receiptTextUrl = (payment: CreditPayment, group?: FiadoCustomerGroup) => {
    const phoneDigits = normalizeBrazilianPhone(group?.phone);
    if (!phoneDigits) return null;
    return buildWhatsAppUrl(
      phoneDigits,
      buildReceiptText(paymentReceiptData(payment, settings.shopName))
    );
  };

  const parsedPaymentCents = tryParseMoneyToCents(paymentAmount);

  return (
    <div className={styles.container}>
      <div className={styles.summaryGrid}>
        <div className={`${styles.summaryCard} ${styles.summaryPending}`}>
          <div className={styles.summaryLabel}>Total a receber</div>
          <div className={`${styles.summaryCount} ${styles.countPending}`}>
            {formatCurrency(summary.totalReceivableCents)}
          </div>
          <div className={styles.summaryAmount}>
            {summary.openSaleCount} {summary.openSaleCount === 1 ? "venda" : "vendas"} ·{" "}
            {summary.customerCount} {summary.customerCount === 1 ? "cliente" : "clientes"}
          </div>
        </div>
        <div className={`${styles.summaryCard} ${styles.summaryOverdue}`}>
          <div className={styles.summaryLabel}>Atrasado</div>
          <div className={`${styles.summaryCount} ${styles.countOverdue}`}>
            {formatCurrency(summary.overdueCents)}
          </div>
          <div className={styles.summaryAmount}>
            {summary.overdueSaleCount}{" "}
            {summary.overdueSaleCount === 1 ? "venda vencida" : "vendas vencidas"}
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Vence este mês</div>
          <div className={styles.summaryCount}>
            {formatCurrency(summary.dueThisMonthCents)}
          </div>
          <div className={styles.summaryAmount}>ainda dentro do prazo</div>
        </div>
      </div>

      {feedback && (
        <p
          className={`${styles.feedback} ${feedback.ok ? styles.feedbackOk : styles.feedbackError}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      {receiptPayment && (
        <section className={styles.receiptPanel} aria-label="Recibo do pagamento">
          <div>
            <strong>Recibo do pagamento</strong>
            <p className={styles.hint}>
              {formatCurrency(receiptPayment.amountCents)} de {receiptPayment.customerName} em{" "}
              {formatCivilDate(receiptPayment.dateCivil)} via{" "}
              {PAYMENT_METHOD_LABELS[receiptPayment.paymentMethod as PaymentMethod]}.{" "}
              {receiptPayment.remainingAfterCents > 0
                ? `Saldo restante: ${formatCurrency(receiptPayment.remainingAfterCents)}.`
                : "Conta quitada."}
            </p>
          </div>
          <div className={styles.receiptActions}>
            {(() => {
              const group = groups.find(
                (g) =>
                  (receiptPayment.customerId && g.customerId === receiptPayment.customerId) ||
                  normalizeNameKey(g.customerName) ===
                    normalizeNameKey(receiptPayment.customerName)
              );
              const url = receiptTextUrl(receiptPayment, group);
              return url ? (
                <a className={styles.btnWhats} href={url} target="_blank" rel="noreferrer">
                  Recibo em texto (WhatsApp)
                </a>
              ) : (
                <span className={styles.hint}>
                  Sem telefone válido para o recibo em texto.
                </span>
              );
            })()}
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={busy === `receipt-${receiptPayment.id}`}
              onClick={() => handleReceiptImage(receiptPayment)}
            >
              {busy === `receipt-${receiptPayment.id}`
                ? "Gerando imagem…"
                : "Recibo em imagem"}
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setReceiptPayment(null)}
            >
              Fechar
            </button>
          </div>
        </section>
      )}

      <div className={styles.controls}>
        <div className={styles.tabs} role="tablist" aria-label="Fiados">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "open"}
            className={`${styles.tab} ${tab === "open" ? styles.tabActive : ""}`}
            onClick={() => setTab("open")}
          >
            Em aberto ({openGroups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "settled"}
            className={`${styles.tab} ${tab === "settled" ? styles.tabActive : ""}`}
            onClick={() => setTab("settled")}
          >
            Quitados ({settledSales.length})
          </button>
        </div>
        {tab === "open" && (
          <div className={styles.searchBox}>
            <input
              type="search"
              placeholder="Buscar cliente..."
              aria-label="Buscar cliente"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {tab === "settled" ? (
        settledSales.length === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyTitle}>Nenhum fiado quitado ainda</div>
            <div className={styles.emptySub}>
              Quando um cliente quitar, a venda aparece aqui.
            </div>
          </div>
        ) : (
          <div className={styles.list}>
            {settledSales.map(({ group, sale }) => (
              <article key={sale.id} className={`${styles.card} ${styles.cardPaid}`}>
                <div className={styles.cardHeader}>
                  <div className={styles.customerInfo}>
                    <div className={styles.avatar}>
                      {group.customerName.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className={styles.customerName}>{group.customerName}</div>
                      <div className={styles.cardDate}>
                        {saleDescription(sale)} · venda em {formatCivilDate(sale.dateCivil)}
                      </div>
                    </div>
                  </div>
                  <div className={`${styles.amount} ${styles.amountPaid}`}>
                    {formatCurrency(sale.valueCents)}
                  </div>
                </div>
                <span className={styles.paidBadge}>
                  Quitado em {formatCivilDate(sale.paidAtCivil ?? sale.lastPaymentAtCivil)}
                </span>
              </article>
            ))}
          </div>
        )
      ) : visibleGroups.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyTitle}>
            {search ? `Nenhum cliente para "${search}"` : "Nenhum fiado em aberto"}
          </div>
          <div className={styles.emptySub}>
            {search ? "Tente outro nome." : "Todas as contas estão em dia."}
          </div>
        </div>
      ) : (
        <div className={styles.list}>
          {visibleGroups.map((group) => {
            const expanded = expandedKey === group.key;
            const phoneDigits = normalizeBrazilianPhone(group.phone);
            const templateKind = chooseChargeTemplateKind(group.openSales, today);
            const chargeMessage = buildChargeMessage({
              template:
                templateKind === "overdue"
                  ? settings.overdueTemplate
                  : settings.gentleTemplate,
              customerName: group.customerName,
              openSales: group.openSales,
              pixKey: settings.pixKey,
            });
            const payments = paymentsForGroup(group);
            const paymentOpen = paymentKey === group.key;
            let allocationPreview: ReturnType<typeof allocatePayment> | null = null;
            let allocationError = "";
            if (paymentOpen && parsedPaymentCents !== null && parsedPaymentCents > 0) {
              try {
                allocationPreview = allocatePayment(group.openSales, parsedPaymentCents);
              } catch (err) {
                allocationError = errorMessage(err);
              }
            }
            return (
              <article
                key={group.key}
                className={`${styles.card} ${group.hasOverdue ? styles.cardOverdue : styles.cardPending}`}
              >
                <button
                  type="button"
                  className={styles.groupToggle}
                  aria-expanded={expanded}
                  onClick={() => setExpandedKey(expanded ? null : group.key)}
                >
                  <span className={styles.customerInfo}>
                    <span className={styles.avatar}>
                      {group.customerName.slice(0, 2).toUpperCase()}
                    </span>
                    <span>
                      <span className={styles.customerName}>{group.customerName}</span>
                      <span className={styles.cardDate}>
                        {group.openSales.length}{" "}
                        {group.openSales.length === 1 ? "venda em aberto" : "vendas em aberto"}
                        {group.earliestDue
                          ? ` · vence ${formatCivilDate(group.earliestDue)}`
                          : ""}
                      </span>
                    </span>
                  </span>
                  <span className={styles.groupRight}>
                    {group.hasOverdue ? (
                      <span className={styles.badgeOverdue}>
                        Atrasado há {group.maxOverdueDays}{" "}
                        {group.maxOverdueDays === 1 ? "dia" : "dias"}
                      </span>
                    ) : (
                      <span className={styles.badgeDue}>
                        {group.openSales[0] ? dueLabel(group.openSales[0], today) : ""}
                      </span>
                    )}
                    <span className={`${styles.amount} ${styles.amountPending}`}>
                      {formatCurrency(group.totalRemainingCents)}
                    </span>
                  </span>
                </button>

                {group.lastCharge && (
                  <p className={styles.chargeInfo}>
                    Cobrança enviada em {formatChargeMoment(group.lastCharge.sentAt)} (
                    {group.lastCharge.templateKind === "overdue" ? "atrasado" : "lembrete"})
                  </p>
                )}

                <div className={styles.groupActions}>
                  {phoneDigits ? (
                    <a
                      className={styles.btnWhats}
                      href={buildWhatsAppUrl(phoneDigits, chargeMessage)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => handleChargeClick(group, phoneDigits)}
                    >
                      Cobrar no WhatsApp
                    </a>
                  ) : (
                    <span className={styles.hint}>
                      Cadastre o telefone do cliente em Clientes Fiado para cobrar
                      no WhatsApp.
                    </span>
                  )}
                  <button
                    type="button"
                    className={styles.btnPay}
                    onClick={() =>
                      paymentOpen ? setPaymentKey(null) : openPaymentPanel(group)
                    }
                  >
                    Registrar pagamento
                  </button>
                </div>

                {paymentOpen && (
                  <form
                    className={styles.paymentPanel}
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRegisterPayment(group);
                    }}
                  >
                    <div className={styles.paymentFields}>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-amount-${group.key}`}>
                          Valor recebido (R$)
                        </label>
                        <input
                          id={`pay-amount-${group.key}`}
                          className={styles.input}
                          inputMode="decimal"
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          required
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-date-${group.key}`}>
                          Data do recebimento
                        </label>
                        <input
                          id={`pay-date-${group.key}`}
                          className={styles.input}
                          type="date"
                          value={paymentDate}
                          max={today}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          required
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-method-${group.key}`}>
                          Recebido via
                        </label>
                        <select
                          id={`pay-method-${group.key}`}
                          className={styles.input}
                          value={paymentMethod}
                          onChange={(e) =>
                            setPaymentMethod(e.target.value as ReceiptPaymentMethod)
                          }
                        >
                          {RECEIPT_METHODS.map((method) => (
                            <option key={method} value={method}>
                              {PAYMENT_METHOD_LABELS[method]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {isLocked(paymentDate) && (
                      <CorrectionReasonField
                        lockedDateCivil={paymentDate}
                        closingDateCivil={lockingClosing(paymentDate)?.dateCivil}
                        value={paymentCorrectionReason}
                        onChange={setPaymentCorrectionReason}
                        id={`pay-correction-${group.key}`}
                      />
                    )}
                    {allocationPreview && (
                      <div className={styles.allocationPreview}>
                        <strong>Como o pagamento será aplicado (mais antiga primeiro):</strong>
                        <ul>
                          {allocationPreview.map((step) => (
                            <li key={step.transaction.id}>
                              {saleDescription(step.transaction)} —{" "}
                              {formatCurrency(step.amountCents)}
                              {step.remainingAfterCents > 0
                                ? ` (restam ${formatCurrency(step.remainingAfterCents)})`
                                : " (quita esta venda)"}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {allocationError && <p className={styles.inlineError}>{allocationError}</p>}
                    <div className={styles.paymentActions}>
                      <button
                        type="submit"
                        className={styles.btnPay}
                        disabled={busy === `pay-${group.key}` || !!allocationError}
                      >
                        {busy === `pay-${group.key}` ? "Registrando…" : "Confirmar pagamento"}
                      </button>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => setPaymentKey(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {expanded && (
                  <div className={styles.expanded}>
                    <div className={styles.saleList}>
                      {group.openSales.map((sale) => {
                        const dueValue = dueEdits[sale.id!] ?? sale.dueDateCivil ?? "";
                        const dueChanged = dueValue !== (sale.dueDateCivil ?? "");
                        return (
                          <div key={sale.id} className={styles.saleRow}>
                            <div className={styles.saleMain}>
                              <div className={styles.saleDesc}>{saleDescription(sale)}</div>
                              <div className={styles.saleMeta}>
                                Venda em {formatCivilDate(sale.dateCivil)} · total{" "}
                                {formatCurrency(sale.valueCents)}
                                {sale.paidAmountCents > 0
                                  ? ` · já recebeu ${formatCurrency(sale.paidAmountCents)}`
                                  : ""}
                              </div>
                              <span
                                className={
                                  isOverdueSale(sale, today)
                                    ? styles.badgeOverdue
                                    : styles.badgeDue
                                }
                              >
                                {dueLabel(sale, today)}
                              </span>
                            </div>
                            <div className={styles.saleRight}>
                              <div className={styles.saleRemaining}>
                                {formatCurrency(sale.remainingCents)}
                              </div>
                              <div className={styles.dueEdit}>
                                <label
                                  className={styles.label}
                                  htmlFor={`due-${sale.id}`}
                                >
                                  Vencimento
                                </label>
                                <input
                                  id={`due-${sale.id}`}
                                  className={styles.input}
                                  type="date"
                                  value={dueValue}
                                  min={sale.dateCivil}
                                  onChange={(e) =>
                                    setDueEdits((prev) => ({
                                      ...prev,
                                      [sale.id!]: e.target.value,
                                    }))
                                  }
                                />
                                {dueChanged && (
                                  <button
                                    type="button"
                                    className={styles.btnSecondary}
                                    disabled={busy === `due-${sale.id}`}
                                    onClick={() => handleSaveDueDate(sale.id!)}
                                  >
                                    Salvar vencimento
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {payments.length > 0 && (
                      <div className={styles.history}>
                        <h3 className={styles.historyTitle}>Pagamentos</h3>
                        {payments.map((payment) => {
                          const textUrl = receiptTextUrl(payment, group);
                          return (
                            <div key={payment.id} className={styles.historyRow}>
                              <div>
                                <div className={styles.historyMain}>
                                  {formatCurrency(payment.amountCents)} ·{" "}
                                  {formatCivilDate(payment.dateCivil)} ·{" "}
                                  {PAYMENT_METHOD_LABELS[payment.paymentMethod as PaymentMethod]}
                                  {payment.status === "reversed" ? " · desfeito" : ""}
                                </div>
                                <div className={styles.saleMeta}>
                                  {payment.allocations
                                    .map((a) => a.description)
                                    .join("; ")}
                                </div>
                              </div>
                              {payment.isActive && (
                                <div className={styles.historyActions}>
                                  {textUrl && (
                                    <a
                                      className={styles.btnGhost}
                                      href={textUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Recibo texto
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    className={styles.btnGhost}
                                    disabled={busy === `receipt-${payment.id}`}
                                    onClick={() => handleReceiptImage(payment)}
                                  >
                                    Recibo imagem
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.btnGhostDanger}
                                    disabled={busy === `undo-${payment.id}`}
                                    onClick={() => handleUndoPayment(payment)}
                                  >
                                    Desfazer
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {correctionModal && (
        <CorrectionReasonModal
          request={correctionModal}
          onClose={() => setCorrectionModal(null)}
        />
      )}
    </div>
  );
};
