// src/presenters/components/sections/order/OrdersList/index.tsx
// Pedidos da gráfica: status como elemento principal, uma ação primária
// por status e secundárias como botões de texto no detalhe.
import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useOrders } from "../../../../contexts/OrderContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import {
  CorrectionReasonField,
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../closing/CorrectionReason";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import {
  ORDER_STATUS_LABELS,
  type GraphicOrder,
  type OrderStatus,
} from "../../../../../domain/entities/GraphicOrder";
import type { OrderPayment } from "../../../../../domain/entities/OrderPayment";
import type { ReceiptPaymentMethod } from "../../../../../domain/entities/CreditPayment";
import type { MoneyPlace } from "../../../../../domain/entities/MoneyTransfer";
import { paymentSuggestionForText } from "../../../../../domain/services/organizePlaces";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "../../../../../domain/entities/Transaction";
import { formatCivilDate, todayCivilDate } from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import {
  deliveryLabel,
  deliveryUrgency,
  matchesOrderFilter,
  searchOrders,
  sortOrdersQueue,
  summarizeOrders,
  type OrderQueueFilter,
} from "../../../../../domain/services/orders";
import { normalizeNameKey } from "../../../../../domain/services/fiado";
import {
  buildOrderReadyMessage,
  buildWhatsAppUrl,
  normalizeBrazilianPhone,
} from "../../../../../domain/services/whatsapp";
import {
  buildReceiptText,
  orderPaymentReceiptData,
} from "../../../../../domain/services/receipt";
import { shareReceiptImage } from "../../../../../infrastructure/receipt/receiptImage";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { CreateOrderForm, type OrderFormPrefill } from "../CreateOrderForm";
import { EmptyState } from "../../../shared/EmptyState";
import { CollapsibleSection } from "../../../shared/CollapsibleSection";
import { DateField } from "../../../shared/DateField";
import { PaymentPlaceField } from "../../../shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../../../shared/PaymentPlaceField/paymentSelection";
import { CollapsibleItemsList } from "../../../shared/CollapsibleItemsList";
import { itemsCountLabel } from "../../../../../utils/itemsPreview";
import styles from "./ordersList.module.css";
import { FaWhatsapp } from "react-icons/fa6";

const FILTERS: { id: OrderQueueFilter; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "aguardando_sinal", label: "Aguardando sinal" },
  { id: "em_producao", label: "Em produção" },
  { id: "pronto", label: "Prontos" },
  { id: "entregue", label: "Entregues" },
  { id: "cancelado", label: "Cancelados" },
];

const STATUS_PILLS: Record<OrderStatus, string> = {
  novo: "fm-pill-accent",
  aguardando_sinal: "fm-pill-amber",
  em_producao: "fm-pill-purple",
  pronto: "fm-pill-green",
  entregue: "fm-pill-neutral",
  cancelado: "fm-pill-red",
};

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

type FormState =
  | { kind: "create" }
  | { kind: "edit"; order: GraphicOrder }
  | { kind: "duplicate"; prefill: OrderFormPrefill }
  | { kind: "priced"; prefill: OrderFormPrefill }
  | null;

interface OrdersListProps {
  /** Pedido vindo do simulador de precificação (abre o formulário). */
  externalPrefill?: OrderFormPrefill | null;
  onExternalPrefillConsumed?: () => void;
  /** Pedido para abrir expandido (vindo das Transações/Início). */
  focusOrderId?: string | null;
  onFocusConsumed?: () => void;
}

export const OrdersList: React.FC<OrdersListProps> = ({
  externalPrefill,
  onExternalPrefillConsumed,
  focusOrderId,
  onFocusConsumed,
}) => {
  const {
    orders,
    orderPayments,
    registerOrderPayment,
    undoOrderPayment,
    markAwaitingDeposit,
    startProduction,
    markReady,
    deliverOrder,
    cancelOrder,
    recordReadyNotice,
    deleteOrder,
  } = useOrders();
  const { customers } = useCustomer();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();

  const today = todayCivilDate();
  const [filter, setFilter] = useState<OrderQueueFilter>("todos");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(null);

  // Pedido vindo do simulador de precificação: abre o formulário com o
  // valor calculado e avisa o pai que o prefill foi consumido.
  useEffect(() => {
    if (externalPrefill) {
      setFormState({ kind: "priced", prefill: externalPrefill });
      onExternalPrefillConsumed?.();
    }
  }, [externalPrefill, onExternalPrefillConsumed]);

  // Pedido aberto a partir de uma linha de pagamento nas Transações:
  // mostra todos, expande o pedido e rola até ele.
  useEffect(() => {
    if (!focusOrderId) return;
    setFilter("todos");
    setSearch("");
    setExpandedId(focusOrderId);
    const timer = window.setTimeout(() => {
      document
        .getElementById(`order-${focusOrderId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    onFocusConsumed?.();
    return () => window.clearTimeout(timer);
  }, [focusOrderId, onFocusConsumed]);
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<PaymentSelectionMethod>("");
  const [paymentMoneyPlace, setPaymentMoneyPlace] = useState<MoneyPlace | "">("");
  const [paymentCorrectionReason, setPaymentCorrectionReason] = useState("");
  const [correctionModal, setCorrectionModal] =
    useState<CorrectionModalRequest | null>(null);
  const [receipt, setReceipt] = useState<{ payment: OrderPayment; orderId: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  const summary = useMemo(() => summarizeOrders(orders, today), [orders, today]);
  const visibleOrders = useMemo(() => {
    const filtered = orders.filter((order) => matchesOrderFilter(order, filter));
    return sortOrdersQueue(searchOrders(filtered, search));
  }, [orders, filter, search]);

  const visibleReceivable = useMemo(
    () =>
      visibleOrders
        .filter((o) => o.isOpen)
        .reduce((s, o) => s + o.remainingCents, 0),
    [visibleOrders]
  );

  const paymentsForOrder = (orderId: string) =>
    orderPayments.filter((p) => p.orderId === orderId);

  const phoneForOrder = (order: GraphicOrder): string | null => {
    const customer =
      customers.find((c) => c.id === order.customerId) ??
      customers.find(
        (c) => normalizeNameKey(c.name) === normalizeNameKey(order.customerName)
      );
    return normalizeBrazilianPhone(customer?.phone);
  };

  const runAction = async (
    busyKey: string,
    action: () => Promise<unknown>,
    successMessage: string
  ) => {
    setBusy(busyKey);
    setFeedback(null);
    try {
      await action();
      setFeedback({ message: successMessage, ok: true });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const openPaymentPanel = (order: GraphicOrder) => {
    setPaymentOrderId(order.id!);
    setExpandedId(order.id!);
    setPaymentAmount(order.hasDeposit ? moneyCentsToInput(order.remainingCents) : "");
    setPaymentDate(today);
    setPaymentMethod("");
    setPaymentMoneyPlace("");
    setPaymentCorrectionReason("");
    setFeedback(null);
  };

  const handleRegisterPayment = async (order: GraphicOrder) => {
    setBusy(`pay-${order.id}`);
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
      const payment = await registerOrderPayment(order.id!, {
        amountCents,
        dateCivil: paymentDate,
        paymentMethod: paymentMethod as ReceiptPaymentMethod,
        moneyPlace: moneyPlaceForSelection(paymentMethod, paymentMoneyPlace),
        correction: locked
          ? { reason: paymentCorrectionReason.trim() }
          : undefined,
      });
      if (locked) await fetchClosings();
      setPaymentOrderId(null);
      setReceipt({ payment, orderId: order.id! });
      setFeedback({
        message:
          payment.remainingAfterCents > 0
            ? payment.isDeposit
              ? `Sinal registrado — produção liberada. Saldo restante: ${formatCurrency(payment.remainingAfterCents)}.`
              : `Pagamento registrado. Saldo restante: ${formatCurrency(payment.remainingAfterCents)}.`
            : "Pagamento registrado. Pedido quitado — é só entregar quando ficar pronto.",
        ok: true,
      });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const handleUndoPayment = async (payment: OrderPayment) => {
    if (isLocked(payment.dateCivil)) {
      setCorrectionModal({
        title: "Desfazer pagamento de dia fechado",
        description: `O recebimento de ${formatCurrency(payment.amountCents)} do pedido "${payment.orderTitle}" é de ${formatCivilDate(payment.dateCivil)}, um dia fechado. Desfazer é uma correção registrada no fechamento.`,
        confirmLabel: "Desfazer com correção",
        onConfirm: async (reason) => {
          await undoOrderPayment(payment.id!, { reason });
          await fetchClosings();
          if (receipt?.payment.id === payment.id) setReceipt(null);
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
        `Desfazer o pagamento de ${formatCurrency(payment.amountCents)} do pedido "${payment.orderTitle}"? O saldo volta ao que era.`
      )
    ) {
      return;
    }
    await runAction(
      `undo-${payment.id}`,
      () => undoOrderPayment(payment.id!),
      "Pagamento desfeito e saldo restaurado."
    );
    if (receipt?.payment.id === payment.id) setReceipt(null);
  };

  const handleDeliver = async (order: GraphicOrder) => {
    if (isLocked(today)) {
      setCorrectionModal({
        title: "Entregar em dia fechado",
        description: `Hoje (${formatCivilDate(today)}) já está fechado. Entregar o pedido "${order.title}" agora é uma correção registrada no fechamento.`,
        confirmLabel: "Entregar com correção",
        onConfirm: async (reason) => {
          await deliverOrder(order.id!, { reason });
          await fetchClosings();
          setFeedback({
            message: `Pedido "${order.title}" entregue. Obrigado!`,
            ok: true,
          });
        },
      });
      return;
    }
    await runAction(
      `deliver-${order.id}`,
      () => deliverOrder(order.id!),
      `Pedido "${order.title}" entregue. Obrigado!`
    );
  };

  const handleCancel = async (order: GraphicOrder) => {
    const retained =
      order.paidAmountCents > 0
        ? ` O valor já recebido (${formatCurrency(order.paidAmountCents)}) fica retido pelo material e tempo gastos, sem devolução automática.`
        : "";
    if (isLocked(today)) {
      setCorrectionModal({
        title: "Cancelar em dia fechado",
        description: `Hoje (${formatCivilDate(today)}) já está fechado. Cancelar o pedido "${order.title}" de ${order.customerName} é uma correção registrada no fechamento.${retained}`,
        confirmLabel: "Cancelar com correção",
        onConfirm: async (reason) => {
          await cancelOrder(order.id!, { reason });
          await fetchClosings();
          setFeedback({
            message:
              "Pedido cancelado. O sinal recebido fica retido e continua no caixa.",
            ok: true,
          });
        },
      });
      return;
    }
    if (!confirm(`Cancelar o pedido "${order.title}" de ${order.customerName}?${retained}`)) {
      return;
    }
    await runAction(
      `cancel-${order.id}`,
      () => cancelOrder(order.id!),
      "Pedido cancelado. O sinal recebido fica retido e continua no caixa."
    );
  };

  const handleDelete = async (order: GraphicOrder) => {
    if (order.cancelledAtCivil && isLocked(order.cancelledAtCivil)) {
      setCorrectionModal({
        title: "Excluir pedido de dia fechado",
        description: `Este pedido foi cancelado em ${formatCivilDate(order.cancelledAtCivil)}, um dia fechado. Excluir é uma correção registrada no fechamento.`,
        confirmLabel: "Excluir com correção",
        onConfirm: async (reason) => {
          await deleteOrder(order.id!, { reason });
          await fetchClosings();
          setFeedback({ message: "Pedido excluído.", ok: true });
        },
      });
      return;
    }
    if (!confirm(`Excluir o pedido "${order.title}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    await runAction(
      `delete-${order.id}`,
      () => deleteOrder(order.id!),
      "Pedido excluído."
    );
  };

  const handleReadyNoticeClick = (order: GraphicOrder) => {
    recordReadyNotice(order.id!).catch((err) => {
      setFeedback({
        message: `O aviso abriu no WhatsApp, mas não consegui registrar o envio: ${errorMessage(err)}`,
        ok: false,
      });
    });
  };

  const handleReceiptImage = async (payment: OrderPayment, order: GraphicOrder) => {
    setBusy(`receipt-${payment.id}`);
    try {
      const delivered = await shareReceiptImage(
        orderPaymentReceiptData(payment, order, settings.shopName)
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

  const receiptTextUrl = (payment: OrderPayment, order: GraphicOrder) => {
    const phoneDigits = phoneForOrder(order);
    if (!phoneDigits) return null;
    return buildWhatsAppUrl(
      phoneDigits,
      buildReceiptText(orderPaymentReceiptData(payment, order, settings.shopName))
    );
  };

  const handleFormSaved = (result: { order: GraphicOrder; payment?: OrderPayment }) => {
    setFormState(null);
    setExpandedId(result.order.id!);
    if (result.payment) {
      setReceipt({ payment: result.payment, orderId: result.order.id! });
      setFeedback({
        message: `Pedido criado com sinal de ${formatCurrency(result.payment.amountCents)} — produção liberada.`,
        ok: true,
      });
    } else {
      setFeedback({
        message:
          result.order.status === "novo" || result.order.isWaitingDeposit
            ? "Pedido criado. Registre o sinal para liberar a produção."
            : "Pedido salvo.",
        ok: true,
      });
    }
  };

  const receiptOrder = receipt
    ? orders.find((o) => o.id === receipt.orderId)
    : undefined;

  const clearFilters = () => {
    setSearch("");
    setFilter("todos");
  };

  return (
    <div className={styles.container}>
      {/* Resumo recolhível: o essencial (a receber) fica no cabeçalho */}
      <CollapsibleSection
        title="Pedidos em andamento"
        summary={`${formatCurrency(summary.receivableCents)} a receber`}
        defaultOpen
      >
      <div className={styles.summaryStrip}>
        <div className={styles.summaryItem}>
          <span className={styles.summaryLabel}>A receber de pedidos</span>
          <span className={`${styles.summaryValue} ${styles.amber}`}>
            {formatCurrency(summary.receivableCents)}
          </span>
          <span className={styles.summarySub}>
            {formatCount(summary.receivableCount)}{" "}
            {summary.receivableCount === 1 ? "pedido em aberto" : "pedidos em aberto"}
          </span>
        </div>
        <div className={styles.summaryItem}>
          <span className={styles.summaryLabel}>Em andamento</span>
          <span className={styles.summaryValue}>
            {formatCount(summary.inProgressCount)}
          </span>
          <span className={styles.summarySub}>
            {formatCount(summary.waitingDepositCount)} aguardando sinal ·{" "}
            {formatCount(summary.inProductionCount)} em produção ·{" "}
            {formatCount(summary.readyCount)} prontos
          </span>
        </div>
        <div className={styles.summaryItem}>
          <span className={styles.summaryLabel}>Entregas esta semana</span>
          <span className={`${styles.summaryValue} ${summary.overdueCount > 0 ? styles.red : ""}`}>
            {formatCount(summary.dueThisWeekCount)}
          </span>
          <span className={styles.summarySub}>
            {summary.overdueCount > 0
              ? `${formatCount(summary.overdueCount)} ${summary.overdueCount === 1 ? "atrasado" : "atrasados"}`
              : "nenhum atrasado"}
          </span>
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

      {receipt && receiptOrder && (
        <section className={styles.receiptPanel} aria-label="Recibo do pagamento">
          <div>
            <strong>{receipt.payment.isDeposit ? "Recibo do sinal" : "Recibo do pagamento"}</strong>
            <p className="fm-hint">
              {formatCurrency(receipt.payment.amountCents)} de {receipt.payment.customerName} em{" "}
              {formatCivilDate(receipt.payment.dateCivil)} via{" "}
              {PAYMENT_METHOD_LABELS[receipt.payment.paymentMethod as PaymentMethod]}.{" "}
              {receipt.payment.remainingAfterCents > 0
                ? `Saldo restante do pedido: ${formatCurrency(receipt.payment.remainingAfterCents)}.`
                : "Pedido quitado."}
            </p>
          </div>
          <div className="fm-actions">
            {(() => {
              const url = receiptTextUrl(receipt.payment, receiptOrder);
              return url ? (
                <a className="fm-btn fm-btn-whats-outline" href={url} target="_blank" rel="noreferrer">
                  <FaWhatsapp /> Recibo em texto
                </a>
              ) : (
                <span className="fm-hint">Sem telefone válido para o recibo em texto.</span>
              );
            })()}
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              disabled={busy === `receipt-${receipt.payment.id}`}
              onClick={() => handleReceiptImage(receipt.payment, receiptOrder)}
            >
              {busy === `receipt-${receipt.payment.id}` ? "Gerando imagem…" : "Recibo em imagem"}
            </button>
            <button type="button" className="fm-btn fm-btn-ghost" onClick={() => setReceipt(null)}>
              Fechar
            </button>
          </div>
        </section>
      )}

      {/* Controles */}
      <div className={styles.controls}>
        <div className={styles.controlsTop}>
          <div className="fm-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="search"
              placeholder="Buscar cliente ou pedido..."
              aria-label="Buscar pedido"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button className="fm-search-clear" onClick={() => setSearch("")} aria-label="Limpar busca">×</button>
            )}
          </div>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            onClick={() => setFormState({ kind: "create" })}
          >
            Novo pedido
          </button>
        </div>
        <div className="fm-chips" role="group" aria-label="Filtrar pedidos por status">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`fm-chip ${filter === f.id ? "fm-chip-active" : ""}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="fm-totalsbar" role="status">
        <span>
          <strong>{formatCount(visibleOrders.length)}</strong>{" "}
          {visibleOrders.length === 1 ? "pedido" : "pedidos"}
        </span>
        <span>
          A receber <strong>{formatCurrency(visibleReceivable)}</strong>
        </span>
      </div>

      {formState && (
        <CreateOrderForm
          editing={formState.kind === "edit" ? formState.order : undefined}
          prefill={
            formState.kind === "duplicate" || formState.kind === "priced"
              ? formState.prefill
              : undefined
          }
          prefillTitle={
            formState.kind === "priced" ? "Novo pedido (preço calculado)" : undefined
          }
          onClose={() => setFormState(null)}
          onSaved={handleFormSaved}
        />
      )}

      {visibleOrders.length === 0 ? (
        orders.length === 0 ? (
          <EmptyState
            variant="first"
            title="Nenhum pedido ainda"
            text="Crie o primeiro pedido da gráfica para começar a fila."
            actionLabel="Novo pedido"
            onAction={() => setFormState({ kind: "create" })}
          />
        ) : (
          <EmptyState
            variant="no-results"
            title={search ? `Nenhum pedido para "${search}"` : "Nenhum pedido neste filtro"}
            text="Limpe a busca ou troque o filtro de status."
            actionLabel="Limpar busca e filtros"
            onAction={clearFilters}
          />
        )
      ) : (
        <div className="fm-list">
          {visibleOrders.map((order) => {
            const expanded = expandedId === order.id;
            const urgency = deliveryUrgency(order, today);
            const phoneDigits = phoneForOrder(order);
            const readyMessage = buildOrderReadyMessage({
              template: settings.orderReadyTemplate,
              customerName: order.customerName,
              orderTitle: order.title,
              remainingCents: order.remainingCents,
              pixKey: settings.pixKey,
            });
            const payments = paymentsForOrder(order.id!);
            const paymentOpen = paymentOrderId === order.id;
            const parsedCents = tryParseMoneyToCents(paymentAmount);
            const paymentTooBig =
              paymentOpen && parsedCents !== null && parsedCents > order.remainingCents;

            // Uma ação primária por status.
            const primaryAction = (() => {
              if (!order.isOpen) return null;
              if (order.isWaitingDeposit && !order.hasDeposit) {
                return {
                  label: "Registrar sinal",
                  onClick: () =>
                    paymentOpen ? setPaymentOrderId(null) : openPaymentPanel(order),
                };
              }
              if (order.canStartProduction()) {
                return {
                  label: "Iniciar produção",
                  disabled: busy === `prod-${order.id}`,
                  onClick: () =>
                    runAction(
                      `prod-${order.id}`,
                      () => startProduction(order.id!),
                      "Produção iniciada."
                    ),
                };
              }
              if (order.status === "em_producao") {
                return {
                  label: "Marcar pronto",
                  disabled: busy === `ready-${order.id}`,
                  onClick: () =>
                    runAction(
                      `ready-${order.id}`,
                      () => markReady(order.id!),
                      "Pedido pronto para retirada."
                    ),
                };
              }
              if (order.status === "pronto") {
                if (order.remainingCents > 0) {
                  return {
                    label: "Registrar pagamento",
                    onClick: () =>
                      paymentOpen ? setPaymentOrderId(null) : openPaymentPanel(order),
                  };
                }
                return {
                  label: "Entregar",
                  disabled: busy === `deliver-${order.id}`,
                  onClick: () => handleDeliver(order),
                };
              }
              if (order.remainingCents > 0) {
                return {
                  label: "Registrar pagamento",
                  onClick: () =>
                    paymentOpen ? setPaymentOrderId(null) : openPaymentPanel(order),
                };
              }
              return null;
            })();

            return (
              <div key={order.id} id={`order-${order.id}`} className="fm-list-item">
                <button
                  type="button"
                  className="fm-row"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : order.id!)}
                >
                  <span className="fm-row-main">
                    <span className={styles.titleLine}>
                      <span className={`fm-pill fm-pill-lg ${STATUS_PILLS[order.status]}`}>
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                      {order.isOpen && (
                        <span
                          className={`fm-pill ${
                            urgency === "overdue"
                              ? "fm-pill-red"
                              : urgency === "today" || urgency === "tomorrow"
                                ? "fm-pill-amber"
                                : "fm-pill-neutral"
                          }`}
                        >
                          {deliveryLabel(order, today)}
                        </span>
                      )}
                    </span>
                    <span className="fm-row-title">{order.title}</span>
                    <span className="fm-row-meta">
                      {order.customerName} · entregar até {formatCivilDate(order.deliveryDateCivil)}
                    </span>
                    <span className={styles.balanceLine}>
                      {order.isOpen && order.remainingCents > 0
                        ? `Falta receber ${formatCurrency(order.remainingCents)} de ${formatCurrency(order.totalCents)}`
                        : order.status === "cancelado" && order.paidAmountCents > 0
                          ? `Cancelado · sinal retido de ${formatCurrency(order.paidAmountCents)}`
                          : `Pago · ${formatCurrency(order.totalCents)}`}
                    </span>
                  </span>
                  <span className="fm-row-side">
                    <span className="fm-row-value">
                      {order.isOpen && order.remainingCents > 0
                        ? formatCurrency(order.remainingCents)
                        : formatCurrency(order.totalCents)}
                    </span>
                  </span>
                </button>
                {primaryAction && (
                  <div className="fm-actions" style={{ padding: "0 var(--s-4) var(--s-3)" }}>
                    <button
                      type="button"
                      className="fm-btn fm-btn-primary"
                      disabled={primaryAction.disabled}
                      onClick={() => { setExpandedId(order.id!); primaryAction.onClick(); }}
                    >
                      {primaryAction.label}
                    </button>
                  </div>
                )}

                {expanded && (
                  <div className="fm-detail">
                    {order.lastReadyNoticeAt && order.status === "pronto" && (
                      <p className="fm-hint">
                        Aviso de pedido pronto enviado em {formatMoment(order.lastReadyNoticeAt)}
                      </p>
                    )}
                    {order.isWaitingDeposit && !order.hasDeposit && (
                      <p className="fm-hint">
                        Produção liberada depois do sinal. Registre o sinal para começar.
                      </p>
                    )}
                    {order.status === "pronto" && order.remainingCents > 0 && (
                      <p className="fm-hint">
                        Faltam {formatCurrency(order.remainingCents)} para entregar — a
                        entrega só libera com o valor total recebido.
                      </p>
                    )}

                    {/* Primária + secundárias */}
                    <div className="fm-actions">
                      {primaryAction && (
                        <button
                          type="button"
                          className="fm-btn fm-btn-primary"
                          disabled={primaryAction.disabled}
                          onClick={primaryAction.onClick}
                        >
                          {primaryAction.label}
                        </button>
                      )}
                      {order.status === "pronto" &&
                        (phoneDigits ? (
                          <a
                            className="fm-btn fm-btn-whats-outline"
                            href={buildWhatsAppUrl(phoneDigits, readyMessage)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => handleReadyNoticeClick(order)}
                          >
                            <FaWhatsapp /> Avisar no WhatsApp
                          </a>
                        ) : (
                          <span className="fm-hint">
                            Cadastre o telefone do cliente para avisar no WhatsApp.
                          </span>
                        ))}
                      {order.status === "novo" && (
                        <button
                          type="button"
                          className="fm-btn fm-btn-secondary"
                          disabled={busy === `await-${order.id}`}
                          onClick={() =>
                            runAction(
                              `await-${order.id}`,
                              () => markAwaitingDeposit(order.id!),
                              "Pedido aguardando o sinal do cliente."
                            )
                          }
                        >
                          Aguardar sinal
                        </button>
                      )}
                      {order.isOpen &&
                        order.remainingCents > 0 &&
                        primaryAction?.label !== "Registrar pagamento" &&
                        primaryAction?.label !== "Registrar sinal" && (
                          <button
                            type="button"
                            className="fm-btn fm-btn-secondary"
                            onClick={() =>
                              paymentOpen ? setPaymentOrderId(null) : openPaymentPanel(order)
                            }
                          >
                            Registrar pagamento
                          </button>
                        )}
                      {order.isOpen && (
                        <button
                          type="button"
                          className="fm-btn fm-btn-ghost"
                          onClick={() => setFormState({ kind: "edit", order })}
                        >
                          Editar
                        </button>
                      )}
                      <button
                        type="button"
                        className="fm-btn fm-btn-ghost"
                        onClick={() =>
                          setFormState({
                            kind: "duplicate",
                            prefill: {
                              customerId: order.customerId,
                              customerName: order.customerName,
                              title: order.title,
                              items: order.items,
                              totalCents: order.totalCents,
                              costCents: order.costCents,
                              notes: order.notes,
                            },
                          })
                        }
                      >
                        Repetir pedido
                      </button>
                      {order.isOpen && (
                        <button
                          type="button"
                          className="fm-btn fm-btn-danger-text"
                          disabled={busy === `cancel-${order.id}`}
                          onClick={() => handleCancel(order)}
                        >
                          Cancelar
                        </button>
                      )}
                    </div>

                    {paymentOpen && (
                      <form
                        className={styles.paymentPanel}
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleRegisterPayment(order);
                        }}
                      >
                        <div className={styles.paymentFields}>
                          <div>
                            <label className="fm-field-label" htmlFor={`pay-amount-${order.id}`}>
                              {order.hasDeposit ? "Valor recebido (R$)" : "Valor do sinal (R$)"}
                            </label>
                            <input
                              id={`pay-amount-${order.id}`}
                              inputMode="decimal"
                              placeholder={order.hasDeposit ? "" : "Valor livre"}
                              value={paymentAmount}
                              onChange={(e) => setPaymentAmount(e.target.value)}
                              required
                            />
                          </div>
                          <div>
                            <label className="fm-field-label" htmlFor={`pay-date-${order.id}`}>
                              Data do recebimento
                            </label>
                            <DateField
                              id={`pay-date-${order.id}`}
                              value={paymentDate}
                              max={today}
                              onChange={setPaymentDate}
                              required
                            />
                          </div>
                          <PaymentPlaceField
                            id={`pay-method-${order.id}`}
                            label="Como o dinheiro entrou? *"
                            method={paymentMethod}
                            onMethodChange={setPaymentMethod}
                            moneyPlace={paymentMoneyPlace}
                            onMoneyPlaceChange={setPaymentMoneyPlace}
                            suggestion={paymentSuggestionForText(
                              `${order.customerName} ${order.title} ${order.notes ?? ""}`,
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
                            id={`order-pay-correction-${order.id}`}
                          />
                        )}
                        <p className="fm-hint">
                          Saldo atual: {formatCurrency(order.remainingCents)}
                          {parsedCents !== null && parsedCents > 0 && !paymentTooBig
                            ? ` · depois deste pagamento: ${formatCurrency(order.remainingCents - parsedCents)}`
                            : ""}
                        </p>
                        {paymentTooBig && (
                          <p className="fm-feedback fm-feedback-error">
                            O valor é maior que o saldo do pedido. Confira o valor recebido.
                          </p>
                        )}
                        <div className="fm-actions">
                          <button
                            type="submit"
                            className="fm-btn fm-btn-green"
                            disabled={
                              busy === `pay-${order.id}` ||
                              paymentTooBig ||
                              paymentSelectionError(paymentMethod, paymentMoneyPlace) !== null
                            }
                          >
                            {busy === `pay-${order.id}` ? "Registrando…" : "Confirmar pagamento"}
                          </button>
                          <button
                            type="button"
                            className="fm-btn fm-btn-ghost"
                            onClick={() => setPaymentOrderId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    )}

                    {order.items.length > 0 && (
                      <div>
                        <div className={styles.listTitle}>
                          Itens · {itemsCountLabel(order.items.length)}
                        </div>
                        <CollapsibleItemsList
                          rows={order.items.map((item) => ({
                            label: `${item.quantity}× ${item.description}`,
                            subtotalCents: item.quantity * item.unitPriceCents,
                          }))}
                          footer={
                            <div className="fm-kv">
                              <span className="fm-kv-label">
                                <strong>Total do pedido</strong>
                              </span>
                              <span className="fm-kv-value">{formatCurrency(order.totalCents)}</span>
                            </div>
                          }
                        />
                      </div>
                    )}
                    {order.notes && <p className="fm-hint">{order.notes}</p>}
                    <p className="fm-hint">
                      Criado em {formatCivilDate(order.createdCivil)}
                      {order.deliveredAtCivil
                        ? ` · entregue em ${formatCivilDate(order.deliveredAtCivil)}`
                        : ""}
                      {order.cancelledAtCivil
                        ? ` · cancelado em ${formatCivilDate(order.cancelledAtCivil)}`
                        : ""}
                      {order.costCents !== undefined
                        ? ` · custo do material ${formatCurrency(order.costCents)}`
                        : ""}
                    </p>

                    {payments.length > 0 && (
                      <div>
                        <div className={styles.listTitle}>Pagamentos</div>
                        {payments.map((payment) => {
                          const textUrl = receiptTextUrl(payment, order);
                          return (
                            <div key={payment.id} className={styles.historyRow}>
                              <div className="fm-row-main">
                                <div className="fm-row-title">
                                  {formatCurrency(payment.amountCents)} ·{" "}
                                  {formatCivilDate(payment.dateCivil)} ·{" "}
                                  {PAYMENT_METHOD_LABELS[payment.paymentMethod as PaymentMethod]}
                                  {payment.isDeposit ? " · sinal" : ""}
                                  {payment.status === "reversed" ? " · desfeito" : ""}
                                </div>
                                <div className="fm-row-meta">
                                  {payment.remainingAfterCents > 0
                                    ? `Saldo depois: ${formatCurrency(payment.remainingAfterCents)}`
                                    : "Quitou o pedido"}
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
                                    onClick={() => handleReceiptImage(payment, order)}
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

                    {order.paymentIds.length === 0 && (
                      <div className="fm-actions">
                        <button
                          type="button"
                          className="fm-btn fm-btn-danger-text"
                          disabled={busy === `delete-${order.id}`}
                          onClick={() => handleDelete(order)}
                        >
                          Excluir pedido
                        </button>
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
