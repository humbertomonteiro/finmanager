import { formatCivilDate } from "../civilDate";
import type { CreditPayment } from "../entities/CreditPayment";
import type { GraphicOrder } from "../entities/GraphicOrder";
import type { OrderPayment } from "../entities/OrderPayment";
import {
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type Transaction,
} from "../entities/Transaction";
import { formatMoneyCents } from "../money";
import { normalizeNameKey } from "./fiado";

/**
 * Recibo compartilhado (fiado hoje, pedidos da gráfica depois):
 * o mesmo conteúdo alimenta o texto do WhatsApp e a imagem gerada.
 */
export interface ReceiptLine {
  label: string;
  amountCents?: number;
}

export interface ReceiptData {
  shopName?: string;
  title: string;
  customerName?: string;
  amountCents: number;
  dateCivil: string;
  paymentMethod: PaymentMethod;
  lines: ReceiptLine[];
  /** Saldo restante depois do pagamento; 0/ausente = quitado quando informado. */
  remainingCents?: number;
  remainingLabel?: string;
}

export function buildReceiptText(data: ReceiptData): string {
  const parts: string[] = [];
  if (data.shopName?.trim()) parts.push(`*${data.shopName.trim()}*`);
  parts.push(`*${data.title}*`);
  parts.push("");
  if (data.customerName?.trim()) {
    parts.push(
      `Recebi de ${data.customerName.trim()} o valor de ${formatMoneyCents(data.amountCents)} em ${formatCivilDate(data.dateCivil)}, via ${PAYMENT_METHOD_LABELS[data.paymentMethod]}.`
    );
  } else {
    parts.push(
      `Valor recebido: ${formatMoneyCents(data.amountCents)} em ${formatCivilDate(data.dateCivil)}, via ${PAYMENT_METHOD_LABELS[data.paymentMethod]}.`
    );
  }
  if (data.lines.length > 0) {
    parts.push("");
    parts.push("Referente a:");
    for (const line of data.lines) {
      parts.push(
        line.amountCents !== undefined
          ? `- ${line.label} — ${formatMoneyCents(line.amountCents)}`
          : `- ${line.label}`
      );
    }
  }
  if (data.remainingCents !== undefined) {
    parts.push("");
    parts.push(
      data.remainingCents > 0
        ? `${data.remainingLabel ?? "Saldo restante"}: ${formatMoneyCents(data.remainingCents)}`
        : "Conta quitada. Obrigado!"
    );
  } else {
    parts.push("");
    parts.push("Obrigado!");
  }
  return parts.join("\n");
}

export function paymentReceiptData(
  payment: CreditPayment,
  shopName?: string
): ReceiptData {
  return {
    shopName,
    title: "Recibo de pagamento",
    customerName: payment.customerName,
    amountCents: payment.amountCents,
    dateCivil: payment.dateCivil,
    paymentMethod: payment.paymentMethod,
    lines: payment.allocations.map((allocation) => ({
      label: allocation.description,
      amountCents: allocation.amountCents,
    })),
    remainingCents: payment.remainingAfterCents,
    remainingLabel: "Saldo restante do fiado",
  };
}

export function orderPaymentReceiptData(
  payment: OrderPayment,
  order: GraphicOrder,
  shopName?: string
): ReceiptData {
  const lines: ReceiptLine[] =
    order.items.length > 0
      ? order.items.map((item) => ({
          label: `${item.description} × ${item.quantity}`,
          amountCents: item.unitPriceCents * item.quantity,
        }))
      : [{ label: order.title, amountCents: order.totalCents }];
  return {
    shopName,
    title: payment.isDeposit ? "Recibo de sinal" : "Recibo de pagamento",
    customerName: payment.customerName,
    amountCents: payment.amountCents,
    dateCivil: payment.dateCivil,
    paymentMethod: payment.paymentMethod,
    lines,
    remainingCents: payment.remainingAfterCents,
    remainingLabel: "Saldo restante do pedido",
  };
}

export function saleReceiptData(
  transaction: Transaction,
  shopName?: string
): ReceiptData {
  const lines: ReceiptLine[] =
    transaction.items && transaction.items.length > 0
      ? transaction.items.map((item) => ({
          label: `${item.name} × ${item.quantity}`,
          amountCents: item.unitPriceCents * item.quantity,
        }))
      : transaction.description?.trim()
        ? [{ label: transaction.description.trim() }]
        : [];
  return {
    shopName,
    title: "Recibo",
    customerName: transaction.customerName,
    amountCents: transaction.isCredit
      ? transaction.paidAmountCents
      : transaction.valueCents,
    dateCivil: transaction.paidAtCivil ?? transaction.dateCivil,
    paymentMethod: transaction.paymentMethod,
    lines,
    remainingCents: transaction.isCredit ? transaction.remainingCents : undefined,
    remainingLabel: "Saldo restante do fiado",
  };
}

export function receiptFileName(data: ReceiptData): string {
  const slug = data.customerName
    ? normalizeNameKey(data.customerName).replace(/\s+/g, "-")
    : "cliente";
  return `recibo-${data.dateCivil}-${slug}.png`;
}
