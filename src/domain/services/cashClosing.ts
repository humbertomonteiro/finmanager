import {
  addDaysCivil,
  assertCivilDate,
  formatCivilDate,
  todayCivilDate,
} from "../civilDate";
import { formatMoneyCents } from "../money";
import type { CashClosing, CashClosingChange } from "../entities/CashClosing";
import type { CreditPayment } from "../entities/CreditPayment";
import type { OrderPayment } from "../entities/OrderPayment";
import type { MoneyTransfer } from "../entities/MoneyTransfer";
import type { PaymentMethod, Transaction } from "../entities/Transaction";
import { effectivePlaceOf } from "./moneyPlaces";

/**
 * Fechamento de caixa diário e trava do dia.
 *
 * O resumo do dia segue a visão de caixa da Etapa 1B: o dinheiro conta
 * na data em que se move — venda à vista e serviço na data do
 * lançamento, fiado e pedido em cada pagamento recebido. Fiado vendido
 * (ainda não recebido) é só informação: nunca entra no dinheiro
 * esperado da gaveta.
 *
 * Trava (decisão da usuária, 2026-12-15): dia fechado não muda em
 * silêncio. Criar, editar ou excluir lançamento/pagamento com data
 * até o último dia fechado exige o fluxo de correção, com motivo
 * escrito, registro no fechamento e totais recalculados.
 */

export type CashMethod = "pix" | "dinheiro" | "cartao" | "outro" | "nao_informado";

export const CASH_METHODS: CashMethod[] = [
  "pix",
  "dinheiro",
  "cartao",
  "outro",
  "nao_informado",
];

export const CASH_METHOD_LABELS: Record<CashMethod, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  outro: "Outro",
  nao_informado: "Não informado",
};

export type CashSource =
  | "vendas"
  | "servicos"
  | "fiados"
  | "pedidos_sinais"
  | "pedidos_saldos"
  | "aportes";

export const CASH_SOURCES: CashSource[] = [
  "vendas",
  "servicos",
  "fiados",
  "pedidos_sinais",
  "pedidos_saldos",
  "aportes",
];

export const CASH_SOURCE_LABELS: Record<CashSource, string> = {
  vendas: "Vendas à vista",
  servicos: "Serviços recebidos",
  fiados: "Fiados recebidos",
  pedidos_sinais: "Pedidos — sinais",
  pedidos_saldos: "Pedidos — saldos",
  aportes: "Aportes (capital)",
};

export interface CashClosingTotals {
  inflowByMethod: Record<CashMethod, number>;
  inflowBySource: Record<CashSource, number>;
  inflowByMethodSource: Record<CashMethod, Record<CashSource, number>>;
  outflowByMethod: Record<CashMethod, number>;
  netByMethod: Record<CashMethod, number>;
  /** Todas as entradas do dia (inclui aportes). */
  totalInflowCents: number;
  /** Entradas sem aportes (vendas, serviços, fiados e pedidos recebidos). */
  operationalInflowCents: number;
  aportesCents: number;
  totalOutflowCents: number;
  netCents: number;
  /** Dinheiro que deveria estar na gaveta pelo movimento do dia. */
  expectedCashCents: number;
  /** Fiado vendido no dia (informação; fora do esperado). */
  fiadoSoldCents: number;
  fiadoSoldCount: number;
  fiadoSoldRemainingCents: number;
  entriesCount: number;
}

export interface CashEntries {
  transactions: Transaction[];
  creditPayments: CreditPayment[];
  orderPayments: OrderPayment[];
  /** Movimentações entre lugares (depósitos/liquidações). */
  moneyTransfers?: MoneyTransfer[];
}

function emptyMethodRecord(): Record<CashMethod, number> {
  return { pix: 0, dinheiro: 0, cartao: 0, outro: 0, nao_informado: 0 };
}

function emptySourceRecord(): Record<CashSource, number> {
  return {
    vendas: 0,
    servicos: 0,
    fiados: 0,
    pedidos_sinais: 0,
    pedidos_saldos: 0,
    aportes: 0,
  };
}

export function toCashMethod(method: PaymentMethod | string | undefined): CashMethod {
  if (
    method === "pix" ||
    method === "dinheiro" ||
    method === "cartao" ||
    method === "outro"
  ) {
    return method;
  }
  return "nao_informado";
}

export function emptyTotals(): CashClosingTotals {
  const inflowByMethodSource = Object.fromEntries(
    CASH_METHODS.map((method) => [method, emptySourceRecord()])
  ) as Record<CashMethod, Record<CashSource, number>>;
  return {
    inflowByMethod: emptyMethodRecord(),
    inflowBySource: emptySourceRecord(),
    inflowByMethodSource,
    outflowByMethod: emptyMethodRecord(),
    netByMethod: emptyMethodRecord(),
    totalInflowCents: 0,
    operationalInflowCents: 0,
    aportesCents: 0,
    totalOutflowCents: 0,
    netCents: 0,
    expectedCashCents: 0,
    fiadoSoldCents: 0,
    fiadoSoldCount: 0,
    fiadoSoldRemainingCents: 0,
    entriesCount: 0,
  };
}

/** Resumo de caixa de um dia civil, a partir dos lançamentos e pagamentos. */
export function computeDaySummary(
  dateCivil: string,
  entries: CashEntries
): CashClosingTotals {
  assertCivilDate(dateCivil, "data do fechamento");
  const totals = emptyTotals();

  // O esperado na gaveta segue o lugar efetivo (classificação manual
  // manda): organizar um lançamento antigo para a Gaveta faz o
  // esperado do dia aberto enxergá-lo. Os totais por forma de
  // pagamento não mudam — classificar não muda valor nem forma.
  let gavetaNetCents = 0;
  const addInflow = (
    method: CashMethod,
    source: CashSource,
    cents: number,
    place: ReturnType<typeof effectivePlaceOf>
  ) => {
    totals.inflowByMethod[method] += cents;
    totals.inflowBySource[source] += cents;
    totals.inflowByMethodSource[method][source] += cents;
    if (place === "gaveta") gavetaNetCents += cents;
  };

  for (const t of entries.transactions) {
    if (t.dateCivil !== dateCivil) continue;
    if (t.type === "adjustment") continue;
    totals.entriesCount += 1;
    if (t.type === "sale") {
      addInflow(toCashMethod(t.paymentMethod), "vendas", t.valueCents, effectivePlaceOf(t));
    } else if (t.type === "service") {
      addInflow(toCashMethod(t.paymentMethod), "servicos", t.valueCents, effectivePlaceOf(t));
    } else if (t.type === "aporte") {
      addInflow(toCashMethod(t.paymentMethod), "aportes", t.valueCents, effectivePlaceOf(t));
    } else if (t.type === "purchase" || t.type === "payment") {
      totals.outflowByMethod[toCashMethod(t.paymentMethod)] += t.valueCents;
      if (effectivePlaceOf(t) === "gaveta") gavetaNetCents -= t.valueCents;
    } else if (t.isCredit) {
      totals.fiadoSoldCents += t.valueCents;
      totals.fiadoSoldCount += 1;
      totals.fiadoSoldRemainingCents += t.remainingCents;
    }
  }

  const activeCreditPayments = entries.creditPayments.filter((p) => p.isActive);
  const allocatedBySale = new Map<string, number>();
  for (const payment of activeCreditPayments) {
    if (payment.dateCivil === dateCivil) {
      totals.entriesCount += 1;
      addInflow(toCashMethod(payment.paymentMethod), "fiados", payment.amountCents, effectivePlaceOf(payment));
    }
    for (const allocation of payment.allocations) {
      allocatedBySale.set(
        allocation.transactionId,
        (allocatedBySale.get(allocation.transactionId) ?? 0) + allocation.amountCents
      );
    }
  }
  // Recebido legado sem registro de pagamento: conta pelo saldo recebido
  // na data do último recebimento (mesma regra do resumo financeiro).
  for (const t of entries.transactions) {
    if (!t.isCredit || !t.id) continue;
    const legacyPaid = t.paidAmountCents - (allocatedBySale.get(t.id) ?? 0);
    if (legacyPaid <= 0) continue;
    if (t.cashDateCivil === dateCivil) {
      addInflow(toCashMethod(t.paymentMethod), "fiados", legacyPaid, effectivePlaceOf(t));
    }
  }

  for (const payment of entries.orderPayments) {
    if (!payment.isActive || payment.dateCivil !== dateCivil) continue;
    totals.entriesCount += 1;
    addInflow(
      toCashMethod(payment.paymentMethod),
      payment.isDeposit ? "pedidos_sinais" : "pedidos_saldos",
      payment.amountCents,
      effectivePlaceOf(payment)
    );
  }

  for (const method of CASH_METHODS) {
    totals.netByMethod[method] =
      totals.inflowByMethod[method] - totals.outflowByMethod[method];
    totals.totalInflowCents += totals.inflowByMethod[method];
    totals.totalOutflowCents += totals.outflowByMethod[method];
  }
  // Transferências do dia mexem na gaveta física: depósito sai do
  // esperado, transferência para a gaveta entra. Sem transferências
  // (dias antigos), o esperado é exatamente o de sempre.
  let gavetaTransferNet = 0;
  for (const transfer of entries.moneyTransfers ?? []) {
    if (!transfer.isActive || transfer.dateCivil !== dateCivil) continue;
    totals.entriesCount += 1;
    if (transfer.fromPlace === "gaveta") gavetaTransferNet -= transfer.grossCents;
    if (transfer.toPlace === "gaveta") gavetaTransferNet += transfer.amountCents;
    // A taxa da maquininha é dinheiro que nunca chega: entra como
    // saída do cartão para o líquido do dia bater com o saldo real.
    if (transfer.feeCents > 0) {
      totals.outflowByMethod.cartao += transfer.feeCents;
      totals.netByMethod.cartao -= transfer.feeCents;
      totals.totalOutflowCents += transfer.feeCents;
    }
  }

  totals.aportesCents = totals.inflowBySource.aportes;
  totals.operationalInflowCents = totals.totalInflowCents - totals.aportesCents;
  totals.netCents = totals.totalInflowCents - totals.totalOutflowCents;
  // Sem classificação manual, gavetaNetCents é exatamente o líquido
  // em dinheiro de sempre (dinheiro → Gaveta).
  totals.expectedCashCents = gavetaNetCents + gavetaTransferNet;
  return totals;
}

/** Lançamentos e pagamentos que pertencem ao dia (para o detalhe). */
export function entriesForDate(
  dateCivil: string,
  entries: CashEntries
): CashEntries {
  return {
    transactions: entries.transactions.filter((t) => t.dateCivil === dateCivil),
    creditPayments: entries.creditPayments.filter(
      (p) => p.dateCivil === dateCivil
    ),
    orderPayments: entries.orderPayments.filter(
      (p) => p.dateCivil === dateCivil
    ),
    moneyTransfers: (entries.moneyTransfers ?? []).filter(
      (t) => t.dateCivil === dateCivil
    ),
  };
}

/** Datas com movimento de caixa (ajuste de estoque não conta). */
export function entryDatesOf(entries: CashEntries): Set<string> {
  const dates = new Set<string>();
  for (const t of entries.transactions) {
    if (t.type !== "adjustment") dates.add(t.dateCivil);
  }
  for (const p of entries.creditPayments) {
    if (p.isActive) dates.add(p.dateCivil);
  }
  for (const p of entries.orderPayments) {
    if (p.isActive) dates.add(p.dateCivil);
  }
  for (const t of entries.moneyTransfers ?? []) {
    if (t.isActive) dates.add(t.dateCivil);
  }
  return dates;
}

/**
 * Dias recentes (antes de hoje) com movimento e ainda sem fechamento —
 * alimenta o selo gentil do dashboard. Dias antigos de antes do
 * fechamento existir não viram cobrança eterna: a janela é curta.
 */
export function unclosedEntryDates(
  entries: CashEntries,
  closings: CashClosing[],
  today = todayCivilDate(),
  windowDays = 7
): string[] {
  const closed = new Set(closings.map((c) => c.dateCivil));
  const windowStart = addDaysCivil(today, -windowDays);
  return [...entryDatesOf(entries)]
    .filter((date) => date >= windowStart && date < today && !closed.has(date))
    .sort();
}

// ── Trava do dia ──────────────────────────────────────────────────────────

export class LockedDayError extends Error {
  readonly entryDate: string;
  readonly lockedThrough: string;
  readonly closingDate: string;
  readonly closingId?: string;

  constructor(entryDate: string, locking: CashClosing) {
    super(
      `O dia ${formatCivilDate(entryDate)} está fechado (fechamento de ${formatCivilDate(locking.dateCivil)}). ` +
        "Para corrigir, informe o motivo da correção — ela fica registrada no fechamento."
    );
    this.name = "LockedDayError";
    this.entryDate = entryDate;
    this.lockedThrough = locking.dateCivil;
    this.closingDate = locking.dateCivil;
    this.closingId = locking.id;
  }
}

export function lockedThroughOf(closings: CashClosing[]): string | null {
  if (closings.length === 0) return null;
  return closings.map((c) => c.dateCivil).sort().at(-1) ?? null;
}

/** Primeiro fechamento que trava a data (menor data de fechamento ≥ data). */
export function findLockingClosing(
  dateCivil: string,
  closings: CashClosing[]
): CashClosing | undefined {
  return closings
    .filter((c) => c.dateCivil >= dateCivil)
    .sort((a, b) => (a.dateCivil < b.dateCivil ? -1 : 1))[0];
}

export function isDateLocked(dateCivil: string, closings: CashClosing[]): boolean {
  return findLockingClosing(dateCivil, closings) !== undefined;
}

/** Lança LockedDayError se qualquer data estiver travada. */
export function assertDatesUnlocked(
  dates: string[],
  closings: CashClosing[]
): void {
  for (const date of [...new Set(dates)].sort()) {
    const locking = findLockingClosing(date, closings);
    if (locking) throw new LockedDayError(date, locking);
  }
}

export function isLockedDayError(error: unknown): error is LockedDayError {
  return error instanceof LockedDayError;
}

// ── Correções ─────────────────────────────────────────────────────────────

export interface CorrectionInput {
  reason: string;
}

export function assertCorrectionReason(reason: string | undefined): string {
  const trimmed = (reason ?? "").trim();
  if (trimmed.length < 3) {
    throw new Error(
      "Para corrigir um dia fechado, escreva o motivo da correção (ex.: \"venda lançada com valor errado\")."
    );
  }
  return trimmed;
}

export function moneyChange(
  label: string,
  beforeCents: number | null,
  afterCents: number | null
): CashClosingChange {
  return {
    label,
    before: beforeCents === null ? "—" : formatMoneyCents(beforeCents),
    after: afterCents === null ? "—" : formatMoneyCents(afterCents),
  };
}

export function textChange(
  label: string,
  before: string | null | undefined,
  after: string | null | undefined
): CashClosingChange {
  return { label, before: before?.trim() ? before : "—", after: after?.trim() ? after : "—" };
}

export function dateChange(
  label: string,
  before: string | null | undefined,
  after: string | null | undefined
): CashClosingChange {
  return {
    label,
    before: before ? formatCivilDate(before) : "—",
    after: after ? formatCivilDate(after) : "—",
  };
}

/** Frase curta da diferença da contagem, em palavras simples. */
export function differenceLabel(differenceCents: number): string {
  if (differenceCents === 0) return "bateu certinho";
  if (differenceCents < 0) {
    return `faltaram ${formatMoneyCents(-differenceCents)}`;
  }
  return `sobraram ${formatMoneyCents(differenceCents)}`;
}

const PAYMENT_METHOD_SHORT: Record<string, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  fiado: "Fiado",
  outro: "Outro",
  nao_informado: "Não informado",
};

export function paymentMethodLabel(method: string | undefined): string {
  return PAYMENT_METHOD_SHORT[method ?? ""] ?? "Não informado";
}

/** Mudanças legíveis de um lançamento (antes → depois) para o registro. */
export function describeTransactionChange(
  before: Transaction | null,
  after: Transaction | null
): CashClosingChange[] {
  if (!before && after) {
    return [
      moneyChange("Lançamento criado", null, after.valueCents),
      dateChange("Data", null, after.dateCivil),
    ];
  }
  if (before && !after) {
    return [
      moneyChange("Lançamento excluído", before.valueCents, null),
      dateChange("Data", before.dateCivil, null),
    ];
  }
  if (!before || !after) return [];
  const changes: CashClosingChange[] = [];
  if (before.valueCents !== after.valueCents) {
    changes.push(moneyChange("Valor", before.valueCents, after.valueCents));
  }
  if (before.dateCivil !== after.dateCivil) {
    changes.push(dateChange("Data", before.dateCivil, after.dateCivil));
  }
  if (before.paymentMethod !== after.paymentMethod) {
    changes.push(
      textChange(
        "Forma de pagamento",
        paymentMethodLabel(before.paymentMethod),
        paymentMethodLabel(after.paymentMethod)
      )
    );
  }
  if ((before.description ?? "") !== (after.description ?? "")) {
    changes.push(textChange("Descrição", before.description, after.description));
  }
  if (before.dueDateCivil !== after.dueDateCivil) {
    changes.push(dateChange("Vencimento", before.dueDateCivil, after.dueDateCivil));
  }
  if (before.paidAmountCents !== after.paidAmountCents) {
    changes.push(
      moneyChange("Recebido do fiado", before.paidAmountCents, after.paidAmountCents)
    );
  }
  if (changes.length === 0) {
    changes.push(textChange("Lançamento", "sem mudança de valor", "editado"));
  }
  return changes;
}

/** Cópia dos lançamentos com um lançamento criado/editado/excluído. */
export function withTransactionChange(
  entries: CashEntries,
  after: Transaction | null,
  removedId?: string
): CashEntries {
  const id = after?.id ?? removedId;
  const transactions = entries.transactions.filter((t) => t.id !== id);
  if (after) transactions.push(after);
  return { ...entries, transactions };
}

export function withCreditPaymentChange(
  entries: CashEntries,
  after: CreditPayment | null,
  removedId?: string
): CashEntries {
  const id = after?.id ?? removedId;
  const creditPayments = entries.creditPayments.filter((p) => p.id !== id);
  if (after) creditPayments.push(after);
  return { ...entries, creditPayments };
}

export function withOrderPaymentChange(
  entries: CashEntries,
  after: OrderPayment | null,
  removedId?: string
): CashEntries {
  const id = after?.id ?? removedId;
  const orderPayments = entries.orderPayments.filter((p) => p.id !== id);
  if (after) orderPayments.push(after);
  return { ...entries, orderPayments };
}

export function withMoneyTransferChange(
  entries: CashEntries,
  after: MoneyTransfer | null,
  removedId?: string
): CashEntries {
  const id = after?.id ?? removedId;
  const moneyTransfers = (entries.moneyTransfers ?? []).filter((t) => t.id !== id);
  if (after) moneyTransfers.push(after);
  return { ...entries, moneyTransfers };
}

export function withTransactionChanges(
  entries: CashEntries,
  afterList: Transaction[]
): CashEntries {
  let result = entries;
  for (const after of afterList) result = withTransactionChange(result, after);
  return result;
}

export function assertClosableDate(
  dateCivil: string,
  today = todayCivilDate()
): string {
  assertCivilDate(dateCivil, "data do fechamento");
  if (dateCivil > today) {
    throw new Error("Não dá para fechar um dia que ainda não aconteceu.");
  }
  return dateCivil;
}
