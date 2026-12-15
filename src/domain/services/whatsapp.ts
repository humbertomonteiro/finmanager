import { formatCivilDate, todayCivilDate } from "../civilDate";
import type { ChargeTemplateKind } from "../entities/FiadoCharge";
import type { Transaction } from "../entities/Transaction";
import { formatMoneyCents } from "../money";
import { isOverdueSale, saleDescription, sortOpenSales } from "./fiado";

/**
 * Normaliza telefone brasileiro para o formato do wa.me (55 + DDD + número).
 * Aceita "(11) 98765-4321", "+55 11 98765-4321", "11 3456-7890",
 * "5511987654321" e "011987654321". Retorna null quando não dá para usar.
 */
export function normalizeBrazilianPhone(
  phone: string | null | undefined
): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && (digits.length === 11 || digits.length === 12)) {
    digits = digits.slice(1);
  }
  if (digits.length !== 10 && digits.length !== 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (digits.length === 11 && digits[2] !== "9") return null;
  if (digits.length === 10 && !/^[2-9]/.test(digits.slice(2))) return null;
  return `55${digits}`;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function buildChargeItemsText(openSales: Transaction[]): string {
  return sortOpenSales(openSales)
    .map((sale) => {
      const due = sale.dueDateCivil ? formatCivilDate(sale.dueDateCivil) : "—";
      const balance =
        sale.paidAmountCents > 0
          ? `saldo ${formatMoneyCents(sale.remainingCents)} (de ${formatMoneyCents(sale.valueCents)})`
          : formatMoneyCents(sale.remainingCents);
      return `- ${saleDescription(sale)} — ${balance} (venda em ${formatCivilDate(sale.dateCivil)}, vence ${due})`;
    })
    .join("\n");
}

export interface ChargeMessageVars {
  nome: string;
  itens: string;
  total: string;
  vencimento: string;
  pix: string;
}

export function renderChargeTemplate(
  template: string,
  vars: ChargeMessageVars
): string {
  const replaced = template
    .replaceAll("{nome}", vars.nome)
    .replaceAll("{itens}", vars.itens)
    .replaceAll("{total}", vars.total)
    .replaceAll("{vencimento}", vars.vencimento)
    .replaceAll("{pix}", vars.pix);
  return replaced
    .split("\n")
    .filter((line, index, lines) => line.trim() !== "" || (index > 0 && lines[index - 1].trim() !== ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function chooseChargeTemplateKind(
  openSales: Transaction[],
  today = todayCivilDate()
): ChargeTemplateKind {
  return openSales.some((sale) => isOverdueSale(sale, today))
    ? "overdue"
    : "gentle";
}

export interface ChargeMessageInput {
  template: string;
  customerName: string;
  openSales: Transaction[];
  pixKey?: string;
}

export function buildChargeMessage(input: ChargeMessageInput): string {
  const sorted = sortOpenSales(input.openSales);
  const totalCents = sorted.reduce((sum, t) => sum + t.remainingCents, 0);
  const earliestDue = sorted
    .map((t) => t.dueDateCivil)
    .filter((d): d is string => !!d)
    .sort()[0];
  const pixKey = input.pixKey?.trim();
  return renderChargeTemplate(input.template, {
    nome: firstName(input.customerName),
    itens: buildChargeItemsText(sorted),
    total: formatMoneyCents(totalCents),
    vencimento: earliestDue ? formatCivilDate(earliestDue) : "—",
    pix: pixKey ? `Chave Pix para pagamento: ${pixKey}` : "",
  });
}

export function buildWhatsAppUrl(phoneDigits: string, message: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}

// ── Pedido pronto (gráfica) ─────────────────────────────────────────────────

export interface OrderReadyMessageVars {
  nome: string;
  pedido: string;
  saldo: string;
  pix: string;
}

export function renderOrderReadyTemplate(
  template: string,
  vars: OrderReadyMessageVars
): string {
  const replaced = template
    .replaceAll("{nome}", vars.nome)
    .replaceAll("{pedido}", vars.pedido)
    .replaceAll("{saldo}", vars.saldo)
    .replaceAll("{pix}", vars.pix);
  return replaced
    .split("\n")
    .filter((line, index, lines) => line.trim() !== "" || (index > 0 && lines[index - 1].trim() !== ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface OrderReadyMessageInput {
  template: string;
  customerName: string;
  orderTitle: string;
  remainingCents: number;
  pixKey?: string;
}

/**
 * Aviso "pedido pronto": com saldo aberto, informa o valor a pagar na
 * retirada e inclui a chave Pix; quitado, só anuncia que está pronto.
 */
export function buildOrderReadyMessage(input: OrderReadyMessageInput): string {
  const pixKey = input.pixKey?.trim();
  const hasBalance = input.remainingCents > 0;
  return renderOrderReadyTemplate(input.template, {
    nome: firstName(input.customerName),
    pedido: input.orderTitle,
    saldo: hasBalance
      ? `Saldo a pagar na retirada: ${formatMoneyCents(input.remainingCents)}`
      : "Está tudo pago, é só retirar.",
    pix: hasBalance && pixKey ? `Chave Pix para pagamento: ${pixKey}` : "",
  });
}
