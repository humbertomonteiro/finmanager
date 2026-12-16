import { diffDaysCivil, monthKeyCivil, todayCivilDate } from "../civilDate";
import type { Customer } from "../entities/Customer";
import type { FiadoCharge } from "../entities/FiadoCharge";
import type { Transaction } from "../entities/Transaction";

export function normalizeNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function saleDescription(transaction: Transaction): string {
  if (transaction.items.length > 0) {
    return transaction.items
      .map((item) => `${item.quantity}× ${item.name}`)
      .join(", ");
  }
  if (transaction.description?.trim()) return transaction.description.trim();
  return transaction.type === "credit_service" ? "Serviço fiado" : "Venda fiado";
}

export function isOpenCredit(transaction: Transaction): boolean {
  return transaction.isCredit && transaction.remainingCents > 0;
}

export function sortOpenSales(sales: Transaction[]): Transaction[] {
  return [...sales].sort((a, b) => {
    if (a.dateCivil !== b.dateCivil) return a.dateCivil < b.dateCivil ? -1 : 1;
    const dueA = a.dueDateCivil ?? "";
    const dueB = b.dueDateCivil ?? "";
    if (dueA !== dueB) return dueA < dueB ? -1 : 1;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });
}

export function isOverdueSale(
  transaction: Transaction,
  today = todayCivilDate()
): boolean {
  const due = transaction.dueDateCivil;
  return isOpenCredit(transaction) && !!due && due < today;
}

export function dueLabel(
  transaction: Transaction,
  today = todayCivilDate()
): string {
  const due = transaction.dueDateCivil;
  if (!due) return "Sem vencimento";
  const diff = diffDaysCivil(today, due);
  if (diff < 0) {
    const days = Math.abs(diff);
    return days === 1 ? "Atrasado há 1 dia" : `Atrasado há ${days} dias`;
  }
  if (diff === 0) return "Vence hoje";
  if (diff === 1) return "Vence amanhã";
  return `Vence em ${diff} dias`;
}

export interface PaymentAllocationPlan {
  transaction: Transaction;
  amountCents: number;
  remainingAfterCents: number;
}

/**
 * Aloca um pagamento da venda mais antiga para a mais nova.
 * Recusa valor acima do saldo aberto (nada de crédito adiantado aqui).
 */
export function allocatePayment(
  openSales: Transaction[],
  amountCents: number
): PaymentAllocationPlan[] {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new Error("Informe um valor de pagamento maior que zero.");
  }
  const sorted = sortOpenSales(openSales.filter(isOpenCredit));
  const totalOpen = sorted.reduce((sum, t) => sum + t.remainingCents, 0);
  if (totalOpen <= 0) {
    throw new Error("Este cliente não tem fiado em aberto.");
  }
  if (amountCents > totalOpen) {
    throw new Error(
      "O valor é maior que o saldo em aberto. Confira o valor recebido."
    );
  }
  const plan: PaymentAllocationPlan[] = [];
  let left = amountCents;
  for (const sale of sorted) {
    if (left <= 0) break;
    const amount = Math.min(sale.remainingCents, left);
    plan.push({
      transaction: sale,
      amountCents: amount,
      remainingAfterCents: sale.remainingCents - amount,
    });
    left -= amount;
  }
  return plan;
}

export interface FiadoCustomerGroup {
  key: string;
  customer?: Customer;
  customerId?: string;
  customerName: string;
  phone?: string;
  openSales: Transaction[];
  settledSales: Transaction[];
  totalRemainingCents: number;
  totalValueCents: number;
  totalPaidCents: number;
  earliestDue?: string;
  hasOverdue: boolean;
  maxOverdueDays: number;
  lastCharge?: FiadoCharge;
}

export function groupKeyForSale(transaction: Transaction): string {
  if (transaction.customerId) return `id:${transaction.customerId}`;
  return `name:${normalizeNameKey(transaction.customerName ?? "Sem cliente")}`;
}

export function buildFiadoGroups(
  transactions: Transaction[],
  customers: Customer[],
  charges: FiadoCharge[] = [],
  today = todayCivilDate()
): FiadoCustomerGroup[] {
  const customerById = new Map(customers.filter((c) => c.id).map((c) => [c.id!, c]));
  const customerByName = new Map(
    customers.map((c) => [normalizeNameKey(c.name), c])
  );
  const groups = new Map<string, FiadoCustomerGroup>();

  const ensureGroup = (transaction: Transaction): FiadoCustomerGroup => {
    const key = groupKeyForSale(transaction);
    const existing = groups.get(key);
    if (existing) return existing;
    const customer = transaction.customerId
      ? customerById.get(transaction.customerId)
      : customerByName.get(normalizeNameKey(transaction.customerName ?? ""));
    const group: FiadoCustomerGroup = {
      key,
      customer,
      customerId: transaction.customerId ?? customer?.id,
      customerName: customer?.name ?? transaction.customerName ?? "Sem cliente",
      phone: customer?.phone,
      openSales: [],
      settledSales: [],
      totalRemainingCents: 0,
      totalValueCents: 0,
      totalPaidCents: 0,
      hasOverdue: false,
      maxOverdueDays: 0,
    };
    groups.set(key, group);
    return group;
  };

  for (const transaction of transactions) {
    if (!transaction.isCredit) continue;
    const group = ensureGroup(transaction);
    if (isOpenCredit(transaction)) group.openSales.push(transaction);
    else group.settledSales.push(transaction);
  }

  const chargesByKey = new Map<string, FiadoCharge>();
  for (const charge of charges) {
    const key = charge.customerId
      ? `id:${charge.customerId}`
      : `name:${normalizeNameKey(charge.customerName)}`;
    const current = chargesByKey.get(key);
    if (!current || charge.sentAt > current.sentAt) chargesByKey.set(key, charge);
    // Cobrança registrada por nome também casa com o grupo por ID.
    const nameKey = `name:${normalizeNameKey(charge.customerName)}`;
    const byName = chargesByKey.get(nameKey);
    if (!byName || charge.sentAt > byName.sentAt) chargesByKey.set(nameKey, charge);
  }

  for (const group of groups.values()) {
    group.openSales = sortOpenSales(group.openSales);
    group.settledSales = [...group.settledSales].sort((a, b) =>
      a.dateCivil < b.dateCivil ? 1 : -1
    );
    group.totalRemainingCents = group.openSales.reduce(
      (sum, t) => sum + t.remainingCents,
      0
    );
    group.totalValueCents = [...group.openSales, ...group.settledSales].reduce(
      (sum, t) => sum + t.valueCents,
      0
    );
    group.totalPaidCents = [...group.openSales, ...group.settledSales].reduce(
      (sum, t) => sum + t.paidAmountCents,
      0
    );
    group.earliestDue = group.openSales
      .map((t) => t.dueDateCivil)
      .filter((d): d is string => !!d)
      .sort()[0];
    group.hasOverdue = group.openSales.some((t) => isOverdueSale(t, today));
    group.maxOverdueDays = group.openSales.reduce((max, t) => {
      const due = t.dueDateCivil;
      return due && due < today ? Math.max(max, diffDaysCivil(due, today)) : max;
    }, 0);
    group.lastCharge =
      chargesByKey.get(group.key) ??
      chargesByKey.get(`name:${normalizeNameKey(group.customerName)}`);
  }

  return [...groups.values()].sort((a, b) => {
    if (a.hasOverdue !== b.hasOverdue) return a.hasOverdue ? -1 : 1;
    const dueA = a.earliestDue ?? "9999-12-31";
    const dueB = b.earliestDue ?? "9999-12-31";
    if (dueA !== dueB) return dueA < dueB ? -1 : 1;
    if (a.totalRemainingCents !== b.totalRemainingCents) {
      return b.totalRemainingCents - a.totalRemainingCents;
    }
    return a.customerName.localeCompare(b.customerName, "pt-BR");
  });
}

export interface FiadoSummary {
  totalReceivableCents: number;
  overdueCents: number;
  dueThisMonthCents: number;
  openSaleCount: number;
  overdueSaleCount: number;
  customerCount: number;
}

export function summarizeFiado(
  transactions: Transaction[],
  today = todayCivilDate()
): FiadoSummary {
  const open = transactions.filter(isOpenCredit);
  const currentMonth = monthKeyCivil(today);
  let overdueCents = 0;
  let dueThisMonthCents = 0;
  let overdueSaleCount = 0;
  const customers = new Set<string>();
  for (const sale of open) {
    customers.add(groupKeyForSale(sale));
    const due = sale.dueDateCivil;
    if (!due) continue;
    if (due < today) {
      overdueCents += sale.remainingCents;
      overdueSaleCount += 1;
    } else if (monthKeyCivil(due) === currentMonth) {
      dueThisMonthCents += sale.remainingCents;
    }
  }
  return {
    totalReceivableCents: open.reduce((sum, t) => sum + t.remainingCents, 0),
    overdueCents,
    dueThisMonthCents,
    openSaleCount: open.length,
    overdueSaleCount,
    customerCount: customers.size,
  };
}
