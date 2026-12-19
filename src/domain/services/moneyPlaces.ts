import { addDaysCivil } from "../civilDate";
import type { CreditPayment } from "../entities/CreditPayment";
import {
  MONEY_PLACE_LABELS,
  type MoneyPlace,
  type MoneyTransfer,
} from "../entities/MoneyTransfer";
import type { OrderPayment } from "../entities/OrderPayment";
import type { Transaction } from "../entities/Transaction";

/**
 * Onde está o dinheiro: Gaveta (dinheiro vivo), Conta (Pix que já
 * caiu) e Maquininha (cartão que ainda vai cair).
 *
 * Regra de derivação (vale também para lançamentos antigos, sem
 * migração): dinheiro → Gaveta; Pix → Conta; cartão → Maquininha;
 * outro/não informado → "não informado" (visível e corrigível pelo
 * lançamento). Transferências movem dinheiro entre lugares sem virar
 * venda nova. A liquidação da maquininha move o líquido para a Conta
 * e a taxa sai do total — o dinheiro que nunca chega não é caixa.
 */

export type PlaceFilter = MoneyPlace | "nao_informado" | "todos";

export const PLACE_FILTERS: { id: PlaceFilter; label: string }[] = [
  { id: "todos", label: "Todos os lugares" },
  { id: "gaveta", label: "Gaveta" },
  { id: "conta", label: "Conta" },
  { id: "maquininha", label: "Maquininha" },
  { id: "nao_informado", label: "Não informado" },
];

export function placeOfMethod(
  method: string | undefined
): MoneyPlace | "nao_informado" {
  switch (method) {
    case "dinheiro":
      return "gaveta";
    case "pix":
      return "conta";
    case "cartao":
      return "maquininha";
    default:
      return "nao_informado";
  }
}

/**
 * Lugar efetivo de um movimento: a classificação manual
 * (`moneyPlace`, da tela "Organizar lugares") manda; sem ela, vale o
 * lugar derivado da forma de pagamento.
 */
export function effectivePlaceOf(entry: {
  moneyPlace?: MoneyPlace;
  paymentMethod?: string;
}): MoneyPlace | "nao_informado" {
  return entry.moneyPlace ?? placeOfMethod(entry.paymentMethod);
}

export function placeLabel(place: MoneyPlace | "nao_informado"): string {
  return place === "nao_informado" ? "Não informado" : MONEY_PLACE_LABELS[place];
}

/**
 * Erro de seleção de forma/lugar para um recebimento novo. Pix,
 * dinheiro e cartão já dizem o lugar; "outro" só vale com o lugar
 * escolhido à mão — nada novo nasce "não informado" em silêncio.
 */
export function receiptPlaceError(
  paymentMethod: string | undefined,
  moneyPlace: MoneyPlace | undefined
): string | null {
  if (!paymentMethod) {
    return "Escolha como o dinheiro foi recebido: Pix, dinheiro, cartão ou outro.";
  }
  if (paymentMethod === "pix" || paymentMethod === "dinheiro" || paymentMethod === "cartao") {
    return null;
  }
  if (paymentMethod === "outro") {
    return moneyPlace
      ? null
      : "Escolha onde esse dinheiro ficou: Gaveta, Conta ou Maquininha.";
  }
  return "Escolha como o dinheiro foi recebido: Pix, dinheiro, cartão ou outro.";
}

export function assertReceiptPlace(
  paymentMethod: string | undefined,
  moneyPlace: MoneyPlace | undefined
): void {
  const error = receiptPlaceError(paymentMethod, moneyPlace);
  if (error) throw new Error(error);
}

/**
 * Trava dos lançamentos novos: todo movimento de dinheiro precisa de
 * forma conhecida ou de "outro" com lugar escolhido. Fiado ainda não
 * recebido não é movimento e fica fora da trava.
 */
export function assertNewTransactionPaymentPlace(transaction: Transaction): void {
  if (transaction.type === "adjustment") return;
  if (transaction.isCredit && transaction.paidAmountCents === 0) return;
  assertReceiptPlace(transaction.paymentMethod, transaction.moneyPlace);
}

export interface PlaceBalances {
  gavetaCents: number;
  contaCents: number;
  maquininhaCents: number;
  naoInformadoCents: number;
  /** Taxas de maquininha já descontadas nas liquidações. */
  settledFeesCents: number;
  /** Soma dos lugares: é o Saldo em caixa. */
  totalCents: number;
}

export interface CardSettlementSource {
  sourceKind: "transaction" | "creditPayment" | "orderPayment";
  sourceId: string;
  title: string;
  dateCivil: string;
  grossCents: number;
  feeCents: number;
  netCents: number;
  expectedDateCivil: string;
  settled: boolean;
  settledDateCivil?: string;
}

export interface MoneyEntries {
  transactions: Transaction[];
  creditPayments: CreditPayment[];
  orderPayments: OrderPayment[];
  moneyTransfers?: MoneyTransfer[];
}

interface Inflow {
  place: MoneyPlace | "nao_informado";
  method: string | undefined;
  cents: number;
  dateCivil: string;
}

function collectInflows(entries: MoneyEntries): Inflow[] {
  const inflows: Inflow[] = [];
  for (const t of entries.transactions) {
    if (t.type === "sale" || t.type === "service" || t.type === "aporte") {
      inflows.push({
        place: effectivePlaceOf(t),
        method: t.paymentMethod,
        cents: t.valueCents,
        dateCivil: t.dateCivil,
      });
    }
  }
  const allocatedBySale = new Map<string, number>();
  for (const p of entries.creditPayments) {
    if (!p.isActive) continue;
    inflows.push({
      place: effectivePlaceOf(p),
      method: p.paymentMethod,
      cents: p.amountCents,
      dateCivil: p.dateCivil,
    });
    for (const a of p.allocations) {
      allocatedBySale.set(
        a.transactionId,
        (allocatedBySale.get(a.transactionId) ?? 0) + a.amountCents
      );
    }
  }
  for (const t of entries.transactions) {
    if (!t.isCredit || !t.id) continue;
    const legacyPaid = t.paidAmountCents - (allocatedBySale.get(t.id) ?? 0);
    if (legacyPaid <= 0 || !t.cashDateCivil) continue;
    inflows.push({
      place: effectivePlaceOf(t),
      method: t.paymentMethod,
      cents: legacyPaid,
      dateCivil: t.cashDateCivil,
    });
  }
  for (const p of entries.orderPayments) {
    if (!p.isActive) continue;
    inflows.push({
      place: effectivePlaceOf(p),
      method: p.paymentMethod,
      cents: p.amountCents,
      dateCivil: p.dateCivil,
    });
  }
  return inflows;
}

function collectOutflows(entries: MoneyEntries): Inflow[] {
  const outflows: Inflow[] = [];
  for (const t of entries.transactions) {
    if (t.type === "purchase" || t.type === "payment") {
      outflows.push({
        place: effectivePlaceOf(t),
        method: t.paymentMethod,
        cents: t.valueCents,
        dateCivil: t.dateCivil,
      });
    }
  }
  return outflows;
}

export function computePlaceBalances(entries: MoneyEntries): PlaceBalances {
  const balances: Record<MoneyPlace | "nao_informado", number> = {
    gaveta: 0,
    conta: 0,
    maquininha: 0,
    nao_informado: 0,
  };
  for (const inflow of collectInflows(entries)) {
    balances[inflow.place] += inflow.cents;
  }
  for (const outflow of collectOutflows(entries)) {
    balances[outflow.place] -= outflow.cents;
  }
  let settledFeesCents = 0;
  for (const transfer of entries.moneyTransfers ?? []) {
    if (!transfer.isActive) continue;
    balances[transfer.fromPlace] -= transfer.grossCents;
    balances[transfer.toPlace] += transfer.amountCents;
    settledFeesCents += transfer.feeCents;
  }
  return {
    gavetaCents: balances.gaveta,
    contaCents: balances.conta,
    maquininhaCents: balances.maquininha,
    naoInformadoCents: balances.nao_informado,
    settledFeesCents,
    totalCents:
      balances.gaveta + balances.conta + balances.maquininha + balances.nao_informado,
  };
}

export interface SettlementConfig {
  cardFeePercentage: number;
  cardSettlementDays: number;
}

/**
 * Recebimentos no cartão e sua previsão de queda na conta.
 *
 * Só a forma de pagamento "cartao" cria previsão de liquidação:
 * organizar um lançamento antigo para a Maquininha (moneyPlace) é
 * classificação de saldo — não cria previsão de queda nem taxa.
 */
export function cardSettlements(
  entries: MoneyEntries,
  config: SettlementConfig
): CardSettlementSource[] {
  const settledBySource = new Map<string, MoneyTransfer>();
  for (const transfer of entries.moneyTransfers ?? []) {
    if (!transfer.isActive || transfer.kind !== "liquidacao") continue;
    if (transfer.sourceId) settledBySource.set(transfer.sourceId, transfer);
  }

  const feeOf = (grossCents: number) =>
    Math.round((grossCents * config.cardFeePercentage) / 100);

  const sources: CardSettlementSource[] = [];
  const push = (
    sourceKind: CardSettlementSource["sourceKind"],
    sourceId: string | undefined,
    title: string,
    dateCivil: string,
    grossCents: number
  ) => {
    if (!sourceId) return;
    const feeCents = feeOf(grossCents);
    const settlement = settledBySource.get(sourceId);
    sources.push({
      sourceKind,
      sourceId,
      title,
      dateCivil,
      grossCents,
      feeCents,
      netCents: grossCents - feeCents,
      expectedDateCivil: addDaysCivil(dateCivil, config.cardSettlementDays),
      settled: settlement !== undefined,
      settledDateCivil: settlement?.dateCivil,
    });
  };

  for (const t of entries.transactions) {
    if ((t.type === "sale" || t.type === "service") && t.paymentMethod === "cartao") {
      push(
        "transaction",
        t.id,
        t.customerName || t.description || (t.type === "sale" ? "Venda no cartão" : "Serviço no cartão"),
        t.dateCivil,
        t.valueCents
      );
    }
  }
  for (const p of entries.creditPayments) {
    if (p.isActive && p.paymentMethod === "cartao") {
      push("creditPayment", p.id, `Fiado de ${p.customerName}`, p.dateCivil, p.amountCents);
    }
  }
  for (const p of entries.orderPayments) {
    if (p.isActive && p.paymentMethod === "cartao") {
      push("orderPayment", p.id, p.orderTitle, p.dateCivil, p.amountCents);
    }
  }

  return sources.sort(
    (a, b) =>
      a.expectedDateCivil.localeCompare(b.expectedDateCivil) ||
      a.dateCivil.localeCompare(b.dateCivil)
  );
}

export interface PlaceDayMovements {
  gavetaInCents: number;
  gavetaOutCents: number;
  /** Esperado na gaveta pelo movimento do dia (entradas − saídas − depósitos + entradas de transferência). */
  gavetaExpectedCents: number;
  contaInCents: number;
  contaOutCents: number;
  contaNetCents: number;
  maquininhaInCents: number;
  /** Líquido previsto para cair neste dia (fontes com previsão = dia). */
  maquininhaExpectedTodayCents: number;
  /** Líquido que de fato caiu neste dia (liquidações confirmadas). */
  maquininhaSettledTodayCents: number;
  expectedSettlementsToday: CardSettlementSource[];
}

/** Movimento de cada lugar num dia — base do fechamento por lugar. */
export function placeDayMovements(
  dateCivil: string,
  entries: MoneyEntries,
  config: SettlementConfig
): PlaceDayMovements {
  let gavetaIn = 0;
  let gavetaOut = 0;
  let contaIn = 0;
  let contaOut = 0;
  let maquininhaIn = 0;

  for (const inflow of collectInflows(entries)) {
    if (inflow.dateCivil !== dateCivil) continue;
    if (inflow.place === "gaveta") gavetaIn += inflow.cents;
    else if (inflow.place === "conta") contaIn += inflow.cents;
    else if (inflow.place === "maquininha") maquininhaIn += inflow.cents;
  }
  for (const outflow of collectOutflows(entries)) {
    if (outflow.dateCivil !== dateCivil) continue;
    if (outflow.place === "gaveta") gavetaOut += outflow.cents;
    else if (outflow.place === "conta") contaOut += outflow.cents;
  }

  let gavetaTransfersOut = 0;
  let gavetaTransfersIn = 0;
  let contaTransfersIn = 0;
  let contaTransfersOut = 0;
  let settledToday = 0;
  for (const transfer of entries.moneyTransfers ?? []) {
    if (!transfer.isActive || transfer.dateCivil !== dateCivil) continue;
    if (transfer.fromPlace === "gaveta") gavetaTransfersOut += transfer.grossCents;
    if (transfer.toPlace === "gaveta") gavetaTransfersIn += transfer.amountCents;
    if (transfer.toPlace === "conta") contaTransfersIn += transfer.amountCents;
    if (transfer.fromPlace === "conta") contaTransfersOut += transfer.grossCents;
    if (transfer.kind === "liquidacao") settledToday += transfer.amountCents;
  }

  const settlements = cardSettlements(entries, config);
  const expectedToday = settlements.filter(
    (s) => s.expectedDateCivil === dateCivil
  );

  return {
    gavetaInCents: gavetaIn,
    gavetaOutCents: gavetaOut,
    gavetaExpectedCents: gavetaIn - gavetaOut - gavetaTransfersOut + gavetaTransfersIn,
    contaInCents: contaIn + contaTransfersIn,
    contaOutCents: contaOut + contaTransfersOut,
    contaNetCents: contaIn + contaTransfersIn - contaOut - contaTransfersOut,
    maquininhaInCents: maquininhaIn,
    maquininhaExpectedTodayCents: expectedToday.reduce(
      (s, x) => s + x.netCents,
      0
    ),
    maquininhaSettledTodayCents: settledToday,
    expectedSettlementsToday: expectedToday,
  };
}
