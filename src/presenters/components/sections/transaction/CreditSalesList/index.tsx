// src/presenters/components/sections/transaction/CreditSalesList/index.tsx
// Fiados: fila de trabalho por cliente, com aging, filtros em chips e
// ações (Receber / Cobrar no WhatsApp) só no detalhe expandido.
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
import type { MoneyPlace } from "../../../../../domain/entities/MoneyTransfer";
import { paymentSuggestionForText } from "../../../../../domain/services/organizePlaces";
import {
  diffDaysCivil,
  formatCivilDate,
  startOfMonthCivil,
  todayCivilDate,
} from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import {
  allocatePayment,
  buildFiadoGroups,
  dueLabel,
  normalizeNameKey,
  saleDescription,
  summarizeFiado,
  type FiadoCustomerGroup,
} from "../../../../../domain/services/fiado";
import { summarizeTransactions } from "../../../../../domain/services/FinancialSummary";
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
import { formatCount } from "../../../../../utils/formatNumber";
import { EmptyState } from "../../../shared/EmptyState";
import { CollapsibleSection } from "../../../shared/CollapsibleSection";
import { DateField } from "../../../shared/DateField";
import { PaymentPlaceField } from "../../../shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../../../shared/PaymentPlaceField/paymentSelection";
import styles from "./creditSalesList.module.css";
import { FaWhatsapp } from "react-icons/fa6";

type FiadoFilter = "todos" | "vencidos" | "hoje" | "a-vencer" | "quitados";

const FILTER_CHIPS: { id: FiadoFilter; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "vencidos", label: "Vencidos" },
  { id: "hoje", label: "Vencem hoje" },
  { id: "a-vencer", label: "A vencer" },
  { id: "quitados", label: "Quitados" },
];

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

/** Pill de aging do cliente a partir do vencimento mais próximo. */
function agingPill(
  group: FiadoCustomerGroup,
  today: string
): { label: string; className: string } {
  if (group.hasOverdue) {
    return {
      label: `Vencido há ${formatCount(group.maxOverdueDays)} ${group.maxOverdueDays === 1 ? "dia" : "dias"}`,
      className: "fm-pill-red",
    };
  }
  if (!group.earliestDue) return { label: "Sem vencimento", className: "fm-pill-neutral" };
  const diff = diffDaysCivil(today, group.earliestDue);
  if (diff === 0) return { label: "Vence hoje", className: "fm-pill-amber" };
  if (diff === 1) return { label: "Vence amanhã", className: "fm-pill-neutral" };
  return { label: `Vence em ${formatCount(diff)} dias`, className: "fm-pill-neutral" };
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
  const [filter, setFilter] = useState<FiadoFilter>("todos");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<PaymentSelectionMethod>("");
  const [paymentMoneyPlace, setPaymentMoneyPlace] = useState<MoneyPlace | "">("");
  const [paymentCorrectionReason, setPaymentCorrectionReason] = useState("");
  const [correctionModal, setCorrectionModal] =
    useState<CorrectionModalRequest | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<CreditPayment | null>(null);
  const [dueEdits, setDueEdits] = useState<Record<string, string>>({});
  const [editingDueId, setEditingDueId] = useState<string | null>(null);
  const [dueDateValid, setDueDateValid] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  const summary = useMemo(
    () => summarizeFiado(transactions, today),
    [transactions, today]
  );
  const receivedThisMonth = useMemo(
    () =>
      summarizeTransactions(
        transactions,
        { startCivil: startOfMonthCivil(today), endCivil: today },
        creditPayments
      ).cashCreditReceivedCents,
    [transactions, creditPayments, today]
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

  const matchesSearch = (name: string) =>
    !normalizeNameKey(search) ||
    normalizeNameKey(name).includes(normalizeNameKey(search));

  const visibleGroups = useMemo(() => {
    return openGroups.filter((g) => {
      if (!matchesSearch(g.customerName)) return false;
      switch (filter) {
        case "vencidos":
          return g.hasOverdue;
        case "hoje":
          return !g.hasOverdue && g.earliestDue === today;
        case "a-vencer":
          return !g.hasOverdue && g.earliestDue !== today;
        default:
          return true;
      }
    });
    // matchesSearch lê `search` (dependência real).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openGroups, filter, search, today]);

  const visibleSettled = useMemo(
    () => settledSales.filter(({ group }) => matchesSearch(group.customerName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settledSales, search]
  );

  const visibleTotal = useMemo(
    () =>
      filter === "quitados"
        ? visibleSettled.reduce((s, { sale }) => s + sale.valueCents, 0)
        : visibleGroups.reduce((s, g) => s + g.totalRemainingCents, 0),
    [filter, visibleGroups, visibleSettled]
  );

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
    setPaymentMethod("");
    setPaymentMoneyPlace("");
    setPaymentCorrectionReason("");
    setFeedback(null);
  };

  const handleRegisterPayment = async (group: FiadoCustomerGroup) => {
    setBusy(`pay-${group.key}`);
    setFeedback(null);
    try {
      const amountCents = parseMoneyToCents(paymentAmount);
      const placeError = paymentSelectionError(paymentMethod, paymentMoneyPlace);
      if (placeError) throw new Error(placeError);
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
        paymentMethod: paymentMethod as ReceiptPaymentMethod,
        moneyPlace: moneyPlaceForSelection(paymentMethod, paymentMoneyPlace),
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
    if (!dueDateValid) return;
    const due = dueEdits[saleId];
    if (!due) return;
    const sale = transactions.find((t) => t.id === saleId);
    const finish = () => {
      setDueEdits((prev) => {
        const next = { ...prev };
        delete next[saleId];
        return next;
      });
      setEditingDueId(null);
      setDueDateValid(true);
      setFeedback({ message: "Vencimento atualizado.", ok: true });
    };
    if (sale && isLocked(sale.dateCivil)) {
      setCorrectionModal({
        title: "Alterar vencimento em dia fechado",
        description: `Esta venda é de ${formatCivilDate(sale.dateCivil)}, um dia fechado. Alterar o vencimento é uma correção registrada no fechamento.`,
        confirmLabel: "Salvar com correção",
        onConfirm: async (reason) => {
          await updateFiadoDueDate(saleId, due, { reason });
          await fetchClosings();
          finish();
        },
      });
      return;
    }
    setBusy(`due-${saleId}`);
    try {
      await updateFiadoDueDate(saleId, due);
      finish();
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
  const hasFilter = search.trim() !== "" || filter !== "todos";
  const clearFilters = () => {
    setSearch("");
    setFilter("todos");
  };

  return (
    <div className={styles.container}>
      {/* Resumo recolhível: o total em aberto fica no cabeçalho */}
      <CollapsibleSection
        title="Quem deve"
        summary={`${formatCurrency(summary.totalReceivableCents)} em aberto`}
        defaultOpen
      >
      <div className={styles.summaryGrid}>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Em aberto</div>
          <div className={`${styles.summaryValue} ${styles.amber}`}>
            {formatCurrency(summary.totalReceivableCents)}
          </div>
          <div className={styles.summarySub}>
            {formatCount(summary.openSaleCount)} {summary.openSaleCount === 1 ? "venda" : "vendas"} ·{" "}
            {formatCount(summary.customerCount)} {summary.customerCount === 1 ? "cliente" : "clientes"}
            {summary.dueThisMonthCents > 0
              ? ` · ${formatCurrency(summary.dueThisMonthCents)} vencem este mês`
              : ""}
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Vencido</div>
          <div className={`${styles.summaryValue} ${summary.overdueCents > 0 ? styles.red : ""}`}>
            {formatCurrency(summary.overdueCents)}
          </div>
          <div className={styles.summarySub}>
            {formatCount(summary.overdueSaleCount)}{" "}
            {summary.overdueSaleCount === 1 ? "venda vencida" : "vendas vencidas"}
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Recebido no mês</div>
          <div className={`${styles.summaryValue} ${styles.green}`}>
            {formatCurrency(receivedThisMonth)}
          </div>
          <div className={styles.summarySub}>fiado que entrou em caixa</div>
        </div>
      </div>
      </CollapsibleSection>

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      {receiptPayment && (
        <section className={styles.receiptPanel} aria-label="Recibo do pagamento">
          <div>
            <strong>Recibo do pagamento</strong>
            <p className="fm-hint">
              {formatCurrency(receiptPayment.amountCents)} de {receiptPayment.customerName} em{" "}
              {formatCivilDate(receiptPayment.dateCivil)} via{" "}
              {PAYMENT_METHOD_LABELS[receiptPayment.paymentMethod as PaymentMethod]}.{" "}
              {receiptPayment.remainingAfterCents > 0
                ? `Saldo restante: ${formatCurrency(receiptPayment.remainingAfterCents)}.`
                : "Conta quitada."}
            </p>
          </div>
          <div className="fm-actions">
            {(() => {
              const group = groups.find(
                (g) =>
                  (receiptPayment.customerId && g.customerId === receiptPayment.customerId) ||
                  normalizeNameKey(g.customerName) ===
                    normalizeNameKey(receiptPayment.customerName)
              );
              const url = receiptTextUrl(receiptPayment, group);
              return url ? (
                <a className="fm-btn fm-btn-whats-outline" href={url} target="_blank" rel="noreferrer">
                  <FaWhatsapp /> Recibo em texto
                </a>
              ) : (
                <span className="fm-hint">
                  Sem telefone válido para o recibo em texto.
                </span>
              );
            })()}
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              disabled={busy === `receipt-${receiptPayment.id}`}
              onClick={() => handleReceiptImage(receiptPayment)}
            >
              {busy === `receipt-${receiptPayment.id}`
                ? "Gerando imagem…"
                : "Recibo em imagem"}
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-ghost"
              onClick={() => setReceiptPayment(null)}
            >
              Fechar
            </button>
          </div>
        </section>
      )}

      {/* Busca + chips (busca presente em todos os filtros) */}
      <div className={styles.controls}>
        <div className="fm-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="search"
            placeholder="Buscar cliente..."
            aria-label="Buscar cliente"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="fm-search-clear" onClick={() => setSearch("")} aria-label="Limpar busca">×</button>
          )}
        </div>
        <div className="fm-chips" role="group" aria-label="Filtrar fiados">
          {FILTER_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`fm-chip ${filter === chip.id ? "fm-chip-active" : ""}`}
              aria-pressed={filter === chip.id}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
              {chip.id === "quitados" ? ` (${formatCount(settledSales.length)})` : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="fm-totalsbar" role="status">
        <span>
          <strong>
            {formatCount(filter === "quitados" ? visibleSettled.length : visibleGroups.length)}
          </strong>{" "}
          {filter === "quitados"
            ? visibleSettled.length === 1
              ? "fiado quitado"
              : "fiados quitados"
            : visibleGroups.length === 1
              ? "cliente"
              : "clientes"}
        </span>
        <span>
          {filter === "quitados" ? "Total quitado" : "Em aberto"}{" "}
          <strong>{formatCurrency(visibleTotal)}</strong>
        </span>
      </div>

      {filter === "quitados" ? (
        visibleSettled.length === 0 ? (
          hasFilter ? (
            <EmptyState
              variant="no-results"
              title="Nenhum fiado quitado encontrado"
              text="Limpe a busca para ver todos os quitados."
              actionLabel="Limpar busca e filtros"
              onAction={clearFilters}
            />
          ) : (
            <EmptyState
              variant="done"
              title="Nenhum fiado quitado ainda"
              text="Quando um cliente quitar, a venda aparece aqui."
            />
          )
        ) : (
          <div className="fm-list">
            {visibleSettled.map(({ group, sale }) => (
              <div key={sale.id} className="fm-list-item">
                <div className="fm-row">
                  <span className={styles.avatar}>
                    {group.customerName.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="fm-row-main">
                    <span className="fm-row-title">{group.customerName}</span>
                    <span className="fm-row-meta">
                      {saleDescription(sale)} · venda em {formatCivilDate(sale.dateCivil)}
                    </span>
                  </span>
                  <span className="fm-row-side">
                    <span className="fm-row-value">{formatCurrency(sale.valueCents)}</span>
                    <span className="fm-pill fm-pill-green">
                      Quitado em {formatCivilDate(sale.paidAtCivil ?? sale.lastPaymentAtCivil)}
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : visibleGroups.length === 0 ? (
        hasFilter ? (
          <EmptyState
            variant="no-results"
            title={search ? `Nenhum cliente para "${search}"` : "Nenhum fiado neste filtro"}
            text="Limpe a busca ou troque o filtro para ver os demais fiados."
            actionLabel="Limpar busca e filtros"
            onAction={clearFilters}
          />
        ) : (
          <EmptyState
            variant="done"
            title="Nenhum fiado em aberto"
            text="Todas as contas estão em dia."
          />
        )
      ) : (
        <div className="fm-list">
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
            const pill = agingPill(group, today);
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
              <div key={group.key} className="fm-list-item">
                <button
                  type="button"
                  className="fm-row"
                  aria-expanded={expanded}
                  onClick={() => setExpandedKey(expanded ? null : group.key)}
                >
                  <span className={styles.avatar}>
                    {group.customerName.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="fm-row-main">
                    <span className="fm-row-title">{group.customerName}</span>
                    <span className="fm-row-meta">
                      {formatCount(group.openSales.length)}{" "}
                      {group.openSales.length === 1 ? "venda em aberto" : "vendas em aberto"}
                      {group.earliestDue
                        ? ` · vence ${formatCivilDate(group.earliestDue)}`
                        : ""}
                    </span>
                  </span>
                  <span className="fm-row-side">
                    <span className={`fm-row-value ${group.hasOverdue ? styles.red : styles.amber}`}>
                      {formatCurrency(group.totalRemainingCents)}
                    </span>
                    <span className={`fm-pill ${pill.className}`}>{pill.label}</span>
                  </span>
                </button>
                <div className="fm-actions" style={{ padding: "0 var(--s-4) var(--s-3)" }}>
                  <button
                    type="button"
                    className="fm-btn fm-btn-primary"
                    onClick={() => { setExpandedKey(group.key); openPaymentPanel(group); }}
                  >
                    Receber de {group.customerName.split(" ")[0]}
                  </button>
                </div>

                {expanded && (
                  <div className="fm-detail">
                    {group.lastCharge && (
                      <p className={styles.chargeInfo}>
                        Cobrança enviada em {formatChargeMoment(group.lastCharge.sentAt)} (
                        {group.lastCharge.templateKind === "overdue" ? "atrasado" : "lembrete"})
                      </p>
                    )}

                    {/* Ações só no detalhe: Receber primário, WhatsApp secundário */}
                    <div className="fm-actions">
                      <button
                        type="button"
                        className="fm-btn fm-btn-primary"
                        onClick={() =>
                          paymentOpen ? setPaymentKey(null) : openPaymentPanel(group)
                        }
                      >
                        Receber
                      </button>
                      {phoneDigits ? (
                        <a
                          className="fm-btn fm-btn-whats-outline"
                          href={buildWhatsAppUrl(phoneDigits, chargeMessage)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => handleChargeClick(group, phoneDigits)}
                        >
                          <FaWhatsapp /> Cobrar no WhatsApp
                        </a>
                      ) : (
                        <span className="fm-hint">
                          Cadastre o telefone do cliente em Clientes para cobrar
                          no WhatsApp.
                        </span>
                      )}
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
                          <div>
                            <label className="fm-field-label" htmlFor={`pay-amount-${group.key}`}>
                              Valor recebido (R$)
                            </label>
                            <input
                              id={`pay-amount-${group.key}`}
                              inputMode="decimal"
                              value={paymentAmount}
                              onChange={(e) => setPaymentAmount(e.target.value)}
                              required
                            />
                          </div>
                          <div>
                            <label className="fm-field-label" htmlFor={`pay-date-${group.key}`}>
                              Data do recebimento
                            </label>
                            <DateField
                              id={`pay-date-${group.key}`}
                              value={paymentDate}
                              max={today}
                              onChange={setPaymentDate}
                              required
                            />
                          </div>
                          <PaymentPlaceField
                            id={`pay-method-${group.key}`}
                            label="Como o dinheiro entrou? *"
                            method={paymentMethod}
                            onMethodChange={setPaymentMethod}
                            moneyPlace={paymentMoneyPlace}
                            onMoneyPlaceChange={setPaymentMoneyPlace}
                            suggestion={paymentSuggestionForText(
                              `${group.customerName} ${group.openSales.map((s) => s.description ?? "").join(" ")}`,
                              settings.placeRules
                            )}
                          />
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
                        {allocationError && (
                          <p className="fm-feedback fm-feedback-error">{allocationError}</p>
                        )}
                        <div className="fm-actions">
                          <button
                            type="submit"
                            className="fm-btn fm-btn-green"
                            disabled={
                              busy === `pay-${group.key}` ||
                              !!allocationError ||
                              paymentSelectionError(paymentMethod, paymentMoneyPlace) !== null
                            }
                          >
                            {busy === `pay-${group.key}` ? "Registrando…" : "Confirmar pagamento"}
                          </button>
                          <button
                            type="button"
                            className="fm-btn fm-btn-ghost"
                            onClick={() => setPaymentKey(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Vendas em aberto */}
                    <div>
                      <div className={styles.listTitle}>Vendas em aberto</div>
                      {group.openSales.map((sale) => {
                        const dueValue = dueEdits[sale.id!] ?? sale.dueDateCivil ?? "";
                        const dueChanged = dueValue !== (sale.dueDateCivil ?? "");
                        const editingDue = editingDueId === sale.id;
                        return (
                          <div key={sale.id} className={styles.saleRow}>
                            <div className="fm-kv">
                              <span className="fm-kv-label">
                                {saleDescription(sale)}
                                <span className={styles.saleMeta}>
                                  {" "}
                                  · venda em {formatCivilDate(sale.dateCivil)} · total{" "}
                                  {formatCurrency(sale.valueCents)}
                                  {sale.paidAmountCents > 0
                                    ? ` · já recebeu ${formatCurrency(sale.paidAmountCents)}`
                                    : ""}
                                  {" · "}
                                  {dueLabel(sale, today)}
                                </span>
                              </span>
                              <span className="fm-kv-value">
                                {formatCurrency(sale.remainingCents)}
                              </span>
                            </div>
                            {editingDue ? (
                              <div className={styles.dueEdit}>
                                <div>
                                  <label className="fm-field-label" htmlFor={`due-${sale.id}`}>
                                    Novo vencimento
                                  </label>
                                  <DateField
                                    id={`due-${sale.id}`}
                                    value={dueValue}
                                    min={sale.dateCivil}
                                    onChange={(value) =>
                                      setDueEdits((prev) => ({
                                        ...prev,
                                        [sale.id!]: value,
                                      }))
                                    }
                                    onValidityChange={setDueDateValid}
                                    required
                                  />
                                </div>
                                <div className="fm-actions">
                                  <button
                                    type="button"
                                    className="fm-btn fm-btn-primary fm-btn-sm"
                                    disabled={!dueChanged || !dueDateValid || busy === `due-${sale.id}`}
                                    onClick={() => handleSaveDueDate(sale.id!)}
                                  >
                                    Salvar vencimento
                                  </button>
                                  <button
                                    type="button"
                                    className="fm-btn fm-btn-ghost fm-btn-sm"
                                    onClick={() => {
                                      setEditingDueId(null);
                                      setDueDateValid(true);
                                      setDueEdits((prev) => {
                                        const next = { ...prev };
                                        delete next[sale.id!];
                                        return next;
                                      });
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="fm-btn fm-btn-secondary fm-btn-sm"
                                onClick={() => {
                                  setDueDateValid(true);
                                  setEditingDueId(sale.id!);
                                }}
                              >
                                Editar vencimento
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {payments.length > 0 && (
                      <div>
                        <div className={styles.listTitle}>Pagamentos</div>
                        {payments.map((payment) => {
                          const textUrl = receiptTextUrl(payment, group);
                          return (
                            <div key={payment.id} className={styles.historyRow}>
                              <div className="fm-row-main">
                                <div className="fm-row-title">
                                  {formatCurrency(payment.amountCents)} ·{" "}
                                  {formatCivilDate(payment.dateCivil)} ·{" "}
                                  {PAYMENT_METHOD_LABELS[payment.paymentMethod as PaymentMethod]}
                                  {payment.status === "reversed" ? " · desfeito" : ""}
                                </div>
                                <div className="fm-row-meta">
                                  {payment.allocations
                                    .map((a) => a.description)
                                    .join("; ")}
                                </div>
                              </div>
                              {payment.isActive && (
                                <div className="fm-actions">
                                  {textUrl && (
                                    <a
                                      className="fm-btn fm-btn-ghost fm-btn-sm"
                                      href={textUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Recibo texto
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    className="fm-btn fm-btn-ghost fm-btn-sm"
                                    disabled={busy === `receipt-${payment.id}`}
                                    onClick={() => handleReceiptImage(payment)}
                                  >
                                    Recibo imagem
                                  </button>
                                  <button
                                    type="button"
                                    className="fm-btn fm-btn-danger-text fm-btn-sm"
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
              </div>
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
