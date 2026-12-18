import { addDaysCivil, diffDaysCivil, todayCivilDate } from "../civilDate";
import type { GraphicOrder } from "../entities/GraphicOrder";
import { normalizeNameKey } from "./fiado";

export type DeliveryUrgency = "overdue" | "today" | "tomorrow" | "upcoming" | "done";

export function deliveryUrgency(
  order: GraphicOrder,
  today = todayCivilDate()
): DeliveryUrgency {
  if (!order.isOpen) return "done";
  const diff = diffDaysCivil(today, order.deliveryDateCivil);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return "upcoming";
}

export function deliveryLabel(
  order: GraphicOrder,
  today = todayCivilDate()
): string {
  if (order.status === "entregue") return "Entregue";
  if (order.status === "cancelado") return "Cancelado";
  const diff = diffDaysCivil(today, order.deliveryDateCivil);
  if (diff < 0) {
    const days = Math.abs(diff);
    return days === 1 ? "Atrasado há 1 dia" : `Atrasado há ${days} dias`;
  }
  if (diff === 0) return "Entrega hoje";
  if (diff === 1) return "Entrega amanhã";
  return `Entrega em ${diff} dias`;
}

/** Fila de produção: entrega mais próxima primeiro; fechados por último. */
export function sortOrdersQueue(orders: GraphicOrder[]): GraphicOrder[] {
  return [...orders].sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (a.deliveryDateCivil !== b.deliveryDateCivil) {
      return a.deliveryDateCivil < b.deliveryDateCivil ? -1 : 1;
    }
    const createdA = a.createdAt?.getTime() ?? 0;
    const createdB = b.createdAt?.getTime() ?? 0;
    if (createdA !== createdB) return createdA - createdB;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });
}

export type OrderQueueFilter =
  | "todos"
  | "aguardando_sinal"
  | "em_producao"
  | "pronto"
  | "entregue"
  | "cancelado";

export function matchesOrderFilter(
  order: GraphicOrder,
  filter: OrderQueueFilter
): boolean {
  switch (filter) {
    case "todos":
      return true;
    case "aguardando_sinal":
      return order.isWaitingDeposit;
    case "em_producao":
      return order.status === "em_producao";
    case "pronto":
      return order.status === "pronto";
    case "entregue":
      return order.status === "entregue";
    case "cancelado":
      return order.status === "cancelado";
  }
}

export function searchOrders(
  orders: GraphicOrder[],
  query: string
): GraphicOrder[] {
  const q = normalizeNameKey(query);
  if (!q) return orders;
  return orders.filter(
    (order) =>
      normalizeNameKey(order.customerName).includes(q) ||
      normalizeNameKey(order.title).includes(q)
  );
}

export interface OrdersSummary {
  /** Saldos em aberto de pedidos não entregues/cancelados. */
  receivableCents: number;
  receivableCount: number;
  /** Entregas combinadas de hoje até daqui a 6 dias (pedidos abertos). */
  dueThisWeekCount: number;
  overdueCount: number;
  inProductionCount: number;
  waitingDepositCount: number;
  readyCount: number;
  /** Em andamento: aguardando sinal + em produção + prontos. */
  inProgressCount: number;
}

export function summarizeOrders(
  orders: GraphicOrder[],
  today = todayCivilDate()
): OrdersSummary {
  const weekEnd = addDaysCivil(today, 6);
  let receivableCents = 0;
  let receivableCount = 0;
  let dueThisWeekCount = 0;
  let overdueCount = 0;
  let inProductionCount = 0;
  let waitingDepositCount = 0;
  let readyCount = 0;
  for (const order of orders) {
    if (!order.isOpen) continue;
    if (order.remainingCents > 0) {
      receivableCents += order.remainingCents;
      receivableCount += 1;
    }
    if (order.deliveryDateCivil >= today && order.deliveryDateCivil <= weekEnd) {
      dueThisWeekCount += 1;
    }
    if (deliveryUrgency(order, today) === "overdue") overdueCount += 1;
    if (order.status === "em_producao") inProductionCount += 1;
    if (order.isWaitingDeposit) waitingDepositCount += 1;
    if (order.status === "pronto") readyCount += 1;
  }
  return {
    receivableCents,
    receivableCount,
    dueThisWeekCount,
    overdueCount,
    inProductionCount,
    waitingDepositCount,
    readyCount,
    inProgressCount: waitingDepositCount + inProductionCount + readyCount,
  };
}

/** Pedidos abertos com entrega de hoje até daqui a 6 dias, na ordem da fila. */
export function ordersDueThisWeek(
  orders: GraphicOrder[],
  today = todayCivilDate()
): GraphicOrder[] {
  const weekEnd = addDaysCivil(today, 6);
  return sortOrdersQueue(
    orders.filter(
      (order) =>
        order.isOpen &&
        order.deliveryDateCivil >= today &&
        order.deliveryDateCivil <= weekEnd
    )
  );
}

/**
 * Edição de pedido: total nunca abaixo do já recebido; pedido entregue
 * ou cancelado não edita (o histórico fica como foi).
 */
export function assertOrderEditable(
  order: GraphicOrder,
  nextTotalCents: number
): void {
  if (order.status === "entregue") {
    throw new Error("Pedido entregue não pode ser editado.");
  }
  if (order.status === "cancelado") {
    throw new Error("Pedido cancelado não pode ser editado.");
  }
  if (nextTotalCents < order.paidAmountCents) {
    throw new Error(
      "O total não pode ficar abaixo do valor já recebido. Desfaça um pagamento antes de reduzir o total."
    );
  }
}
