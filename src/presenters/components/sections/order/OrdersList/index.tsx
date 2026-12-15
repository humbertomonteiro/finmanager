import { useMemo, useState } from "react";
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
} from "../../../../../domain/entities/GraphicOrder";
import type { OrderPayment } from "../../../../../domain/entities/OrderPayment";
import type { ReceiptPaymentMethod } from "../../../../../domain/entities/CreditPayment";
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
import { CreateOrderForm, type OrderFormPrefill } from "../CreateOrderForm";
import styles from "./ordersList.module.css";

const RECEIPT_METHODS: ReceiptPaymentMethod[] = ["pix", "dinheiro", "cartao", "outro"];

const FILTERS: { id: OrderQueueFilter; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "aguardando_sinal", label: "Aguardando sinal" },
  { id: "em_producao", label: "Em produção" },
  { id: "pronto", label: "Prontos" },
  { id: "entregue", label: "Entregues" },
  { id: "cancelado", label: "Cancelados" },
];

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
  | null;

export const OrdersList: React.FC = () => {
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
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<ReceiptPaymentMethod>("pix");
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
    setPaymentMethod("pix");
    setPaymentCorrectionReason("");
    setFeedback(null);
  };

  const handleRegisterPayment = async (order: GraphicOrder) => {
    setBusy(`pay-${order.id}`);
    setFeedback(null);
    try {
      const amountCents = parseMoneyToCents(paymentAmount);
      const locked = isLocked(paymentDate);
      if (locked && paymentCorrectionReason.trim().length < 3) {
        throw new Error(
          "Este recebimento é de um dia fechado: escreva o motivo da correção para registrar."
        );
      }
      const payment = await registerOrderPayment(order.id!, {
        amountCents,
        dateCivil: paymentDate,
        paymentMethod,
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

  return (
    <div className={styles.container}>
      <div className={styles.summaryGrid}>
        <div className={`${styles.summaryCard} ${styles.summaryPending}`}>
          <div className={styles.summaryLabel}>A receber de pedidos</div>
          <div className={`${styles.summaryCount} ${styles.countPending}`}>
            {formatCurrency(summary.receivableCents)}
          </div>
          <div className={styles.summaryAmount}>
            {summary.receivableCount}{" "}
            {summary.receivableCount === 1 ? "pedido em aberto" : "pedidos em aberto"}
          </div>
        </div>
        <div className={`${styles.summaryCard} ${summary.overdueCount > 0 ? styles.summaryOverdue : ""}`}>
          <div className={styles.summaryLabel}>Entregas esta semana</div>
          <div className={`${styles.summaryCount} ${summary.overdueCount > 0 ? styles.countOverdue : ""}`}>
            {summary.dueThisWeekCount}
          </div>
          <div className={styles.summaryAmount}>
            {summary.overdueCount > 0
              ? `${summary.overdueCount} ${summary.overdueCount === 1 ? "atrasado" : "atrasados"}`
              : "nenhum atrasado"}
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Na fila</div>
          <div className={styles.summaryCount}>
            {summary.inProductionCount + summary.readyCount}
          </div>
          <div className={styles.summaryAmount}>
            {summary.inProductionCount} em produção · {summary.readyCount} prontos ·{" "}
            {summary.waitingDepositCount} aguardando sinal
          </div>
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

      {receipt && receiptOrder && (
        <section className={styles.receiptPanel} aria-label="Recibo do pagamento">
          <div>
            <strong>{receipt.payment.isDeposit ? "Recibo do sinal" : "Recibo do pagamento"}</strong>
            <p className={styles.hint}>
              {formatCurrency(receipt.payment.amountCents)} de {receipt.payment.customerName} em{" "}
              {formatCivilDate(receipt.payment.dateCivil)} via{" "}
              {PAYMENT_METHOD_LABELS[receipt.payment.paymentMethod as PaymentMethod]}.{" "}
              {receipt.payment.remainingAfterCents > 0
                ? `Saldo restante do pedido: ${formatCurrency(receipt.payment.remainingAfterCents)}.`
                : "Pedido quitado."}
            </p>
          </div>
          <div className={styles.receiptActions}>
            {(() => {
              const url = receiptTextUrl(receipt.payment, receiptOrder);
              return url ? (
                <a className={styles.btnWhats} href={url} target="_blank" rel="noreferrer">
                  Recibo em texto (WhatsApp)
                </a>
              ) : (
                <span className={styles.hint}>Sem telefone válido para o recibo em texto.</span>
              );
            })()}
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={busy === `receipt-${receipt.payment.id}`}
              onClick={() => handleReceiptImage(receipt.payment, receiptOrder)}
            >
              {busy === `receipt-${receipt.payment.id}` ? "Gerando imagem…" : "Recibo em imagem"}
            </button>
            <button type="button" className={styles.btnGhost} onClick={() => setReceipt(null)}>
              Fechar
            </button>
          </div>
        </section>
      )}

      <div className={styles.controls}>
        <div className={styles.tabs} role="tablist" aria-label="Pedidos">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`${styles.tab} ${filter === f.id ? styles.tabActive : ""}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className={styles.controlsRight}>
          <div className={styles.searchBox}>
            <input
              type="search"
              placeholder="Buscar cliente ou pedido..."
              aria-label="Buscar pedido"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => setFormState({ kind: "create" })}
          >
            Novo pedido
          </button>
        </div>
      </div>

      {formState && (
        <CreateOrderForm
          editing={formState.kind === "edit" ? formState.order : undefined}
          prefill={formState.kind === "duplicate" ? formState.prefill : undefined}
          onClose={() => setFormState(null)}
          onSaved={handleFormSaved}
        />
      )}

      {visibleOrders.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyTitle}>
            {search
              ? `Nenhum pedido para "${search}"`
              : orders.length === 0
                ? "Nenhum pedido ainda"
                : "Nenhum pedido neste filtro"}
          </div>
          <div className={styles.emptySub}>
            {orders.length === 0
              ? "Crie o primeiro pedido da gráfica com o botão Novo pedido."
              : "Tente outro filtro ou outra busca."}
          </div>
        </div>
      ) : (
        <div className={styles.list}>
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
            return (
              <article
                key={order.id}
                className={`${styles.card} ${urgency === "overdue" ? styles.cardOverdue : ""} ${order.status === "entregue" ? styles.cardDone : ""} ${order.status === "cancelado" ? styles.cardCancelled : ""}`}
              >
                <button
                  type="button"
                  className={styles.orderToggle}
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : order.id!)}
                >
                  <span className={styles.orderInfo}>
                    <span className={styles.orderTitle}>{order.title}</span>
                    <span className={styles.cardDate}>
                      {order.customerName} · entregar até {formatCivilDate(order.deliveryDateCivil)}
                    </span>
                  </span>
                  <span className={styles.orderRight}>
                    <span
                      className={
                        urgency === "overdue"
                          ? styles.badgeOverdue
                          : urgency === "today" || urgency === "tomorrow"
                            ? styles.badgeDue
                            : styles.badgeStatus
                      }
                    >
                      {order.isOpen ? deliveryLabel(order, today) : ORDER_STATUS_LABELS[order.status]}
                    </span>
                    <span className={styles.statusLabel}>{ORDER_STATUS_LABELS[order.status]}</span>
                    <span className={styles.amount}>
                      {order.isOpen && order.remainingCents > 0
                        ? `${formatCurrency(order.remainingCents)} a receber`
                        : formatCurrency(order.totalCents)}
                    </span>
                    {order.paidAmountCents > 0 && order.isOpen && (
                      <span className={styles.cardDate}>
                        recebido {formatCurrency(order.paidAmountCents)} de {formatCurrency(order.totalCents)}
                      </span>
                    )}
                  </span>
                </button>

                {order.lastReadyNoticeAt && order.status === "pronto" && (
                  <p className={styles.noticeInfo}>
                    Aviso de pedido pronto enviado em {formatMoment(order.lastReadyNoticeAt)}
                  </p>
                )}
                {order.status === "cancelado" && order.paidAmountCents > 0 && (
                  <p className={styles.noticeInfo}>
                    Cancelado com sinal retido de {formatCurrency(order.paidAmountCents)}.
                  </p>
                )}
                {order.isWaitingDeposit && (
                  <p className={styles.noticeInfo}>
                    Produção liberada depois do sinal. Registre o sinal para começar.
                  </p>
                )}
                {order.status === "pronto" && order.remainingCents > 0 && (
                  <p className={styles.noticeInfo}>
                    Faltam {formatCurrency(order.remainingCents)} para entregar — a
                    entrega só libera com o valor total recebido.
                  </p>
                )}

                <div className={styles.orderActions}>
                  {order.isOpen && order.remainingCents > 0 && (
                    <button
                      type="button"
                      className={styles.btnPay}
                      onClick={() =>
                        paymentOpen ? setPaymentOrderId(null) : openPaymentPanel(order)
                      }
                    >
                      {order.hasDeposit ? "Registrar pagamento" : "Registrar sinal"}
                    </button>
                  )}
                  {order.status === "novo" && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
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
                  {order.canStartProduction() && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={busy === `prod-${order.id}`}
                      onClick={() =>
                        runAction(
                          `prod-${order.id}`,
                          () => startProduction(order.id!),
                          "Produção iniciada."
                        )
                      }
                    >
                      Iniciar produção
                    </button>
                  )}
                  {order.status === "em_producao" && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={busy === `ready-${order.id}`}
                      onClick={() =>
                        runAction(
                          `ready-${order.id}`,
                          () => markReady(order.id!),
                          "Pedido pronto para retirada."
                        )
                      }
                    >
                      Marcar pronto
                    </button>
                  )}
                  {order.status === "pronto" && (
                    <>
                      {phoneDigits ? (
                        <a
                          className={styles.btnWhats}
                          href={buildWhatsAppUrl(phoneDigits, readyMessage)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => handleReadyNoticeClick(order)}
                        >
                          Avisar no WhatsApp
                        </a>
                      ) : (
                        <span className={styles.hint}>
                          Cadastre o telefone do cliente para avisar no WhatsApp.
                        </span>
                      )}
                      <button
                        type="button"
                        className={styles.btnPrimary}
                        disabled={busy === `deliver-${order.id}`}
                        onClick={() => handleDeliver(order)}
                      >
                        Entregar
                      </button>
                    </>
                  )}
                  {order.isOpen && (
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={() => setFormState({ kind: "edit", order })}
                    >
                      Editar
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.btnGhost}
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
                      className={styles.btnGhostDanger}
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
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-amount-${order.id}`}>
                          {order.hasDeposit ? "Valor recebido (R$)" : "Valor do sinal (R$)"}
                        </label>
                        <input
                          id={`pay-amount-${order.id}`}
                          className={styles.input}
                          inputMode="decimal"
                          placeholder={order.hasDeposit ? "" : "Valor livre"}
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          required
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-date-${order.id}`}>
                          Data do recebimento
                        </label>
                        <input
                          id={`pay-date-${order.id}`}
                          className={styles.input}
                          type="date"
                          value={paymentDate}
                          max={today}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          required
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`pay-method-${order.id}`}>
                          Recebido via
                        </label>
                        <select
                          id={`pay-method-${order.id}`}
                          className={styles.input}
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as ReceiptPaymentMethod)}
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
                        id={`order-pay-correction-${order.id}`}
                      />
                    )}
                    <p className={styles.hint}>
                      Saldo atual: {formatCurrency(order.remainingCents)}
                      {parsedCents !== null && parsedCents > 0 && !paymentTooBig
                        ? ` · depois deste pagamento: ${formatCurrency(order.remainingCents - parsedCents)}`
                        : ""}
                    </p>
                    {paymentTooBig && (
                      <p className={styles.inlineError}>
                        O valor é maior que o saldo do pedido. Confira o valor recebido.
                      </p>
                    )}
                    <div className={styles.paymentActions}>
                      <button
                        type="submit"
                        className={styles.btnPay}
                        disabled={busy === `pay-${order.id}` || paymentTooBig}
                      >
                        {busy === `pay-${order.id}` ? "Registrando…" : "Confirmar pagamento"}
                      </button>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => setPaymentOrderId(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {expanded && (
                  <div className={styles.expanded}>
                    {order.items.length > 0 && (
                      <div className={styles.itemsList}>
                        {order.items.map((item, index) => (
                          <div key={index} className={styles.itemRow}>
                            <span>
                              {item.quantity}× {item.description}
                            </span>
                            <span>{formatCurrency(item.quantity * item.unitPriceCents)}</span>
                          </div>
                        ))}
                        <div className={`${styles.itemRow} ${styles.itemTotal}`}>
                          <span>Total do pedido</span>
                          <span>{formatCurrency(order.totalCents)}</span>
                        </div>
                      </div>
                    )}
                    {order.notes && <p className={styles.notes}>{order.notes}</p>}
                    <p className={styles.cardDate}>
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
                      <div className={styles.history}>
                        <h3 className={styles.historyTitle}>Pagamentos</h3>
                        {payments.map((payment) => {
                          const textUrl = receiptTextUrl(payment, order);
                          return (
                            <div key={payment.id} className={styles.historyRow}>
                              <div>
                                <div className={styles.historyMain}>
                                  {formatCurrency(payment.amountCents)} ·{" "}
                                  {formatCivilDate(payment.dateCivil)} ·{" "}
                                  {PAYMENT_METHOD_LABELS[payment.paymentMethod as PaymentMethod]}
                                  {payment.isDeposit ? " · sinal" : ""}
                                  {payment.status === "reversed" ? " · desfeito" : ""}
                                </div>
                                <div className={styles.cardDate}>
                                  {payment.remainingAfterCents > 0
                                    ? `Saldo depois: ${formatCurrency(payment.remainingAfterCents)}`
                                    : "Quitou o pedido"}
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
                                    onClick={() => handleReceiptImage(payment, order)}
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

                    {order.paymentIds.length === 0 && (
                      <button
                        type="button"
                        className={styles.btnGhostDanger}
                        disabled={busy === `delete-${order.id}`}
                        onClick={() => handleDelete(order)}
                      >
                        Excluir pedido
                      </button>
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
