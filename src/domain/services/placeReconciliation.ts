import { assertCivilDate } from "../civilDate";
import {
  MONEY_PLACES,
  type MoneyPlace,
} from "../entities/MoneyTransfer";
import type { CreateMoneyTransferInput } from "../interfaces/MoneyTransferRepositoryInterface";
import type { PlaceBalances } from "./moneyPlaces";

/**
 * Reconciliação guiada dos lugares: a esposa conta quanto tem hoje em
 * cada lugar (Gaveta contada, Conta pelo extrato, Maquininha a
 * receber) e o app calcula as movimentações de hoje que fazem os
 * saldos exibidos baterem com o contado.
 *
 * Movimentação nunca cria nem destrói dinheiro: se o total contado
 * não bater com o Saldo em caixa do app, o ajuste acerta Gaveta e
 * Maquininha e deixa a diferença na Conta, visível, para conferir
 * depois — nenhum lançamento de venda/despesa é inventado.
 */

export interface DeclaredPlaceBalances {
  gavetaCents: number;
  contaCents: number;
  maquininhaCents: number;
}

export interface PlaceReconciliationPlan {
  current: DeclaredPlaceBalances;
  declared: DeclaredPlaceBalances;
  /** Saldo em caixa do app (soma dos três lugares + não informado). */
  currentTotalCents: number;
  declaredTotalCents: number;
  /** Contado − app: positivo = contou a mais; negativo = a menos. */
  differenceCents: number;
  /**
   * Saldos que o ajuste persegue. Sem diferença de total, são os
   * contados; com diferença, Gaveta e Maquininha são os contados e a
   * Conta absorve a diferença (distribuição apenas).
   */
  adjustedTargets: DeclaredPlaceBalances;
  /** true quando o total contado diverge e só a distribuição é ajustada. */
  distributionOnly: boolean;
  /** Conta depois do ajuste − Conta contada (a diferença que sobra). */
  contaDifferenceCents: number;
  transfers: CreateMoneyTransferInput[];
  finalBalances: DeclaredPlaceBalances;
  canApply: boolean;
  blockedReason?: string;
}

const SOURCE_ORDER: MoneyPlace[] = ["conta", "gaveta", "maquininha"];
const SINK_ORDER: MoneyPlace[] = ["gaveta", "maquininha", "conta"];

function balanceOf(balances: DeclaredPlaceBalances, place: MoneyPlace): number {
  if (place === "gaveta") return balances.gavetaCents;
  if (place === "conta") return balances.contaCents;
  return balances.maquininhaCents;
}

function assertDeclared(declared: DeclaredPlaceBalances): void {
  for (const place of MONEY_PLACES) {
    const value = balanceOf(declared, place);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("Confira os valores contados: nenhum lugar pode ficar negativo.");
    }
  }
}

function buildTransfers(
  current: DeclaredPlaceBalances,
  targets: DeclaredPlaceBalances,
  dateCivil: string
): CreateMoneyTransferInput[] {
  const deltas = new Map<MoneyPlace, number>(
    MONEY_PLACES.map((place) => [
      place,
      balanceOf(targets, place) - balanceOf(current, place),
    ])
  );
  const transfers: CreateMoneyTransferInput[] = [];

  for (const fromPlace of SOURCE_ORDER) {
    let available = -(deltas.get(fromPlace) ?? 0);
    if (available <= 0) continue;
    for (const toPlace of SINK_ORDER) {
      if (available <= 0) break;
      if (toPlace === fromPlace) continue;
      const needed = deltas.get(toPlace) ?? 0;
      if (needed <= 0) continue;
      const amountCents = Math.min(available, needed);
      transfers.push({
        kind: "ajuste_inicial",
        fromPlace,
        toPlace,
        amountCents,
        feeCents: 0,
        dateCivil,
        note: "Ajuste inicial dos lugares — conferência do dinheiro de hoje",
      });
      deltas.set(fromPlace, (deltas.get(fromPlace) ?? 0) + amountCents);
      deltas.set(toPlace, needed - amountCents);
      available -= amountCents;
    }
  }
  return transfers;
}

function applyTransfers(
  current: DeclaredPlaceBalances,
  transfers: CreateMoneyTransferInput[]
): DeclaredPlaceBalances {
  const final = { ...current };
  for (const transfer of transfers) {
    if (transfer.fromPlace === "gaveta") final.gavetaCents -= transfer.amountCents;
    else if (transfer.fromPlace === "conta") final.contaCents -= transfer.amountCents;
    else final.maquininhaCents -= transfer.amountCents;

    if (transfer.toPlace === "gaveta") final.gavetaCents += transfer.amountCents;
    else if (transfer.toPlace === "conta") final.contaCents += transfer.amountCents;
    else final.maquininhaCents += transfer.amountCents;
  }
  return final;
}

export function planPlaceReconciliation(
  balances: PlaceBalances,
  declared: DeclaredPlaceBalances,
  dateCivil: string,
  options: { unorganizedCount?: number } = {}
): PlaceReconciliationPlan {
  assertCivilDate(dateCivil, "data do ajuste");
  assertDeclared(declared);

  const current: DeclaredPlaceBalances = {
    gavetaCents: balances.gavetaCents,
    contaCents: balances.contaCents,
    maquininhaCents: balances.maquininhaCents,
  };
  const currentTotalCents = balances.totalCents;
  const declaredTotalCents =
    declared.gavetaCents + declared.contaCents + declared.maquininhaCents;
  const differenceCents = declaredTotalCents - currentTotalCents;
  const distributionOnly = differenceCents !== 0;

  const adjustedTargets: DeclaredPlaceBalances = distributionOnly
    ? {
        gavetaCents: declared.gavetaCents,
        contaCents:
          currentTotalCents - declared.gavetaCents - declared.maquininhaCents,
        maquininhaCents: declared.maquininhaCents,
      }
    : { ...declared };

  const base = {
    current,
    declared,
    currentTotalCents,
    declaredTotalCents,
    differenceCents,
    adjustedTargets,
    distributionOnly,
    contaDifferenceCents: adjustedTargets.contaCents - declared.contaCents,
  };

  if ((options.unorganizedCount ?? 0) > 0) {
    return {
      ...base,
      transfers: [],
      finalBalances: current,
      canApply: false,
      blockedReason:
        "Primeiro coloque tudo na Conta (Pix) em Organizar lugares. Depois o ajuste acerta Gaveta e Maquininha com movimentações de hoje.",
    };
  }

  if (adjustedTargets.contaCents < 0) {
    return {
      ...base,
      transfers: [],
      finalBalances: current,
      canApply: false,
      blockedReason:
        "A Gaveta e a Maquininha contadas somam mais do que todo o dinheiro que o app conhece. Confira as contagens ou corrija os lançamentos antes de ajustar.",
    };
  }

  const transfers = buildTransfers(current, adjustedTargets, dateCivil);
  return {
    ...base,
    transfers,
    finalBalances: applyTransfers(current, transfers),
    canApply: true,
  };
}
