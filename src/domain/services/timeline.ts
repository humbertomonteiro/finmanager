import { civilInPeriod, type CivilPeriod } from "../civilDate";
import type { CreditPayment } from "../entities/CreditPayment";
import type { GraphicOrder } from "../entities/GraphicOrder";
import type { OrderPayment } from "../entities/OrderPayment";
import {
  PAYMENT_METHOD_LABELS,
  type Transaction,
} from "../entities/Transaction";
import { itemsPreviewLabel } from "../../utils/itemsPreview";
import { formatMoneyCents } from "../money";
import {
  MONEY_PLACE_LABELS,
  type MoneyPlace,
  type MoneyTransfer,
} from "../entities/MoneyTransfer";
import { effectivePlaceOf, placeLabel, type PlaceFilter } from "./moneyPlaces";

/**
 * Linha do tempo unificada de Transações.
 *
 * Cada movimento vira uma linha no seu dia, com o dinheiro contando
 * na data em que se move (mesma regra do fechamento de caixa):
 * - venda/serviço à vista: caixa no lançamento;
 * - venda fiado: aparece no dia da venda com o saldo a receber,
 *   caixa zero naquele dia;
 * - recebimento de fiado: caixa no dia do recebimento;
 * - pagamento de pedido (sinal ou saldo): caixa no dia do pagamento,
 *   com selo "Pedido — sinal/pagamento" e ligação para o pedido;
 * - compra/pagamento: saída no lançamento; aporte: entrada de capital.
 *
 * O "Vendido" (competência) não mora aqui: ele segue no resumo
 * financeiro, onde o pedido conta o total na entrega — sem duplicar
 * com os pagamentos que aparecem nesta linha do tempo.
 */

export type TimelineKind =
  | "venda"
  | "servico"
  | "fiado"
  | "fiado_recebido"
  | "pedido"
  | "compra"
  | "pagamento"
  | "aporte"
  | "ajuste"
  | "transferencia";

export type TimelineFilter =
  | "tudo"
  | "vendas"
  | "servicos"
  | "pedidos"
  | "fiados"
  | "saidas";

export const TIMELINE_FILTERS: { id: TimelineFilter; label: string }[] = [
  { id: "tudo", label: "Tudo" },
  { id: "vendas", label: "Vendas" },
  { id: "servicos", label: "Serviços" },
  { id: "pedidos", label: "Pedidos" },
  { id: "fiados", label: "Fiados" },
  { id: "saidas", label: "Saídas" },
];

export interface TimelineEntry {
  key: string;
  dateCivil: string;
  kind: TimelineKind;
  /** Selo curto do tipo (ex.: "Pedido — sinal"). */
  badgeLabel: string;
  title: string;
  subtitle: string;
  /** Valor exibido na linha (magnitude positiva). */
  valueCents: number;
  /** Movimento de caixa assinado do dia (+ entra, − sai, 0 = sem caixa). */
  cashCents: number;
  paymentMethodLabel: string;
  /** Saldo a receber depois do movimento (fiado/pedido), quando houver. */
  remainingCents?: number;
  searchText: string;
  /** Lugar do dinheiro neste movimento (derivado da forma de pagamento). */
  place: MoneyPlace | "nao_informado";
  /** Lugares que o filtro por lugar aceita (transferência: origem e destino). */
  filterPlaces?: (MoneyPlace | "nao_informado")[];
  transaction?: Transaction;
  creditPayment?: CreditPayment;
  orderPayment?: OrderPayment;
  moneyTransfer?: MoneyTransfer;
  orderId?: string;
  sortStamp: number;
}

export interface TimelineTotals {
  receivedCents: number;
  outflowCents: number;
  balanceCents: number;
  count: number;
}

function methodLabel(method: string | undefined): string {
  return PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] ?? "Não informado";
}

function transactionEntry(t: Transaction): TimelineEntry {
  const stamp = t.updatedAt ? t.updatedAt.getTime() : 0;
  const base = {
    key: `tx-${t.id ?? `${t.dateCivil}-${t.type}-${t.valueCents}`}`,
    dateCivil: t.dateCivil,
    valueCents: t.valueCents,
    paymentMethodLabel: methodLabel(t.paymentMethod),
    place: effectivePlaceOf(t),
    transaction: t,
    sortStamp: stamp,
  };
  const itemTitle =
    t.items.length > 0 ? itemsPreviewLabel(t.items) : undefined;
  const searchParts = [
    t.description ?? "",
    t.customerName ?? "",
    ...t.items.map((i) => i.name),
  ];

  switch (t.type) {
    case "sale":
      return {
        ...base,
        kind: "venda",
        badgeLabel: "Venda",
        title: t.customerName || itemTitle || t.description || "Venda",
        subtitle: [itemTitle, methodLabel(t.paymentMethod)]
          .filter(Boolean)
          .join(" · "),
        cashCents: t.valueCents,
        searchText: searchParts.join(" "),
      };
    case "service":
      return {
        ...base,
        kind: "servico",
        badgeLabel: "Serviço",
        title: t.description || t.customerName || "Serviço",
        subtitle: [t.customerName, methodLabel(t.paymentMethod)]
          .filter(Boolean)
          .join(" · "),
        cashCents: t.valueCents,
        searchText: searchParts.join(" "),
      };
    case "credit_sale":
    case "credit_service":
      return {
        ...base,
        kind: "fiado",
        badgeLabel: t.type === "credit_sale" ? "Venda fiado" : "Serviço fiado",
        title:
          t.customerName ||
          itemTitle ||
          t.description ||
          (t.type === "credit_sale" ? "Venda fiado" : "Serviço fiado"),
        subtitle:
          t.remainingCents > 0
            ? `a receber · faltam ${formatMoneyCents(t.remainingCents)}`
            : "fiado quitado",
        cashCents: 0,
        remainingCents: t.remainingCents,
        searchText: searchParts.join(" "),
      };
    case "purchase":
      return {
        ...base,
        kind: "compra",
        badgeLabel: "Compra",
        title: t.description || itemTitle || "Compra",
        subtitle: [itemTitle, methodLabel(t.paymentMethod)]
          .filter(Boolean)
          .join(" · "),
        cashCents: -t.valueCents,
        searchText: searchParts.join(" "),
      };
    case "payment":
      return {
        ...base,
        kind: "pagamento",
        badgeLabel: "Pagamento",
        title: t.description || "Pagamento",
        subtitle: methodLabel(t.paymentMethod),
        cashCents: -t.valueCents,
        searchText: searchParts.join(" "),
      };
    case "aporte":
      return {
        ...base,
        kind: "aporte",
        badgeLabel: "Aporte",
        title: t.description || "Aporte (capital)",
        subtitle: methodLabel(t.paymentMethod),
        cashCents: t.valueCents,
        searchText: searchParts.join(" "),
      };
    default:
      return {
        ...base,
        kind: "ajuste",
        badgeLabel: "Ajuste",
        title: t.description || "Ajuste de estoque",
        subtitle: itemTitle ?? "",
        cashCents: 0,
        searchText: searchParts.join(" "),
      };
  }
}

export function buildTimeline(
  transactions: Transaction[],
  creditPayments: CreditPayment[] = [],
  orderPayments: OrderPayment[] = [],
  orders: GraphicOrder[] = [],
  moneyTransfers: MoneyTransfer[] = []
): TimelineEntry[] {
  const entries: TimelineEntry[] = transactions.map(transactionEntry);
  const orderById = new Map(orders.map((o) => [o.id, o]));

  for (const payment of orderPayments) {
    if (!payment.isActive) continue;
    const order = payment.orderId ? orderById.get(payment.orderId) : undefined;
    entries.push({
      key: `order-payment-${payment.id ?? `${payment.orderId}-${payment.dateCivil}-${payment.amountCents}`}`,
      dateCivil: payment.dateCivil,
      kind: "pedido",
      badgeLabel: payment.isDeposit ? "Pedido — sinal" : "Pedido — pagamento",
      title: payment.orderTitle,
      subtitle: [
        payment.customerName,
        methodLabel(payment.paymentMethod),
        payment.remainingAfterCents > 0
          ? `faltam ${formatMoneyCents(payment.remainingAfterCents)}`
          : "pedido quitado",
        order ? `pedido ${order.status === "entregue" ? "entregue" : "em andamento"}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      valueCents: payment.amountCents,
      cashCents: payment.amountCents,
      paymentMethodLabel: methodLabel(payment.paymentMethod),
      place: effectivePlaceOf(payment),
      remainingCents: payment.remainingAfterCents,
      searchText: `${payment.orderTitle} ${payment.customerName} pedido`,
      orderPayment: payment,
      orderId: payment.orderId,
      sortStamp: payment.createdAt ? payment.createdAt.getTime() : 0,
    });
  }

  const allocatedBySale = new Map<string, number>();
  for (const payment of creditPayments) {
    if (!payment.isActive) continue;
    for (const allocation of payment.allocations) {
      allocatedBySale.set(
        allocation.transactionId,
        (allocatedBySale.get(allocation.transactionId) ?? 0) + allocation.amountCents
      );
    }
    entries.push({
      key: `credit-payment-${payment.id ?? `${payment.dateCivil}-${payment.amountCents}`}`,
      dateCivil: payment.dateCivil,
      kind: "fiado_recebido",
      badgeLabel: "Fiado recebido",
      title: payment.customerName || "Recebimento de fiado",
      subtitle: methodLabel(payment.paymentMethod),
      valueCents: payment.amountCents,
      cashCents: payment.amountCents,
      paymentMethodLabel: methodLabel(payment.paymentMethod),
      place: effectivePlaceOf(payment),
      searchText: `${payment.customerName ?? ""} fiado recebimento`,
      creditPayment: payment,
      sortStamp: payment.createdAt ? payment.createdAt.getTime() : 0,
    });
  }

  // Recebido legado sem registro de pagamento: mesma regra do resumo
  // financeiro e do fechamento (saldo recebido na data do recebimento).
  for (const t of transactions) {
    if (!t.isCredit || !t.id) continue;
    const legacyPaid = t.paidAmountCents - (allocatedBySale.get(t.id) ?? 0);
    if (legacyPaid <= 0) continue;
    const cashDate = t.cashDateCivil;
    if (!cashDate) continue;
    entries.push({
      key: `credit-legacy-${t.id}`,
      dateCivil: cashDate,
      kind: "fiado_recebido",
      badgeLabel: "Fiado recebido",
      title: t.customerName || "Recebimento de fiado",
      subtitle: methodLabel(t.paymentMethod),
      valueCents: legacyPaid,
      cashCents: legacyPaid,
      paymentMethodLabel: methodLabel(t.paymentMethod),
      place: effectivePlaceOf(t),
      searchText: `${t.customerName ?? ""} fiado recebimento`,
      transaction: t,
      sortStamp: t.updatedAt ? t.updatedAt.getTime() : 0,
    });
  }

  for (const transfer of moneyTransfers) {
    if (!transfer.isActive) continue;
    entries.push({
      key: `transfer-${transfer.id ?? `${transfer.dateCivil}-${transfer.amountCents}`}`,
      dateCivil: transfer.dateCivil,
      kind: "transferencia",
      badgeLabel:
        transfer.kind === "deposito"
          ? "Depósito"
          : transfer.kind === "liquidacao"
            ? "Maquininha caiu"
            : transfer.kind === "ajuste_inicial"
              ? "Ajuste inicial"
              : "Transferência",
      title: transfer.label,
      subtitle: [
        `${MONEY_PLACE_LABELS[transfer.fromPlace]} → ${MONEY_PLACE_LABELS[transfer.toPlace]}`,
        transfer.feeCents > 0
          ? `taxa de ${formatMoneyCents(transfer.feeCents)}`
          : "",
        transfer.note ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
      valueCents: transfer.amountCents,
      // Transferência muda o lugar, não é recebimento novo. Na
      // liquidação, a taxa é dinheiro que nunca chega: sai do caixa.
      cashCents: transfer.kind === "liquidacao" ? -transfer.feeCents : 0,
      paymentMethodLabel: placeLabel(transfer.toPlace),
      place: transfer.kind === "liquidacao" ? "maquininha" : transfer.toPlace,
      filterPlaces: [transfer.fromPlace, transfer.toPlace],
      searchText: `${transfer.label} transferência depósito liquidação ajuste inicial ${transfer.note ?? ""}`,
      moneyTransfer: transfer,
      sortStamp: transfer.createdAt ? transfer.createdAt.getTime() : 0,
    });
  }

  return entries.sort(
    (a, b) =>
      b.dateCivil.localeCompare(a.dateCivil) || b.sortStamp - a.sortStamp
  );
}

export function matchesTimelineFilter(
  entry: TimelineEntry,
  filter: TimelineFilter
): boolean {
  switch (filter) {
    case "vendas":
      return (
        entry.kind === "venda" ||
        (entry.kind === "fiado" && entry.transaction?.type === "credit_sale")
      );
    case "servicos":
      return (
        entry.kind === "servico" ||
        (entry.kind === "fiado" && entry.transaction?.type === "credit_service")
      );
    case "pedidos":
      return entry.kind === "pedido";
    case "fiados":
      return entry.kind === "fiado" || entry.kind === "fiado_recebido";
    case "saidas":
      return entry.kind === "compra" || entry.kind === "pagamento";
    default:
      return true;
  }
}

export function filterTimeline(
  entries: TimelineEntry[],
  filter: TimelineFilter,
  period?: CivilPeriod,
  place: PlaceFilter = "todos"
): TimelineEntry[] {
  return entries.filter(
    (entry) =>
      matchesTimelineFilter(entry, filter) &&
      (place === "todos" ||
        (entry.filterPlaces ?? [entry.place]).includes(place)) &&
      civilInPeriod(entry.dateCivil, period)
  );
}

/** Totais de caixa do filtro: batem com o fechamento, dia a dia. */
export function timelineTotals(entries: TimelineEntry[]): TimelineTotals {
  let receivedCents = 0;
  let outflowCents = 0;
  for (const entry of entries) {
    if (entry.cashCents > 0) receivedCents += entry.cashCents;
    else if (entry.cashCents < 0) outflowCents += -entry.cashCents;
  }
  return {
    receivedCents,
    outflowCents,
    balanceCents: receivedCents - outflowCents,
    count: entries.length,
  };
}
