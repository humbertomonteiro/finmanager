import {
  collection,
  doc,
  getDocs,
  query,
  where,
  type Firestore,
  type Transaction as FirestoreTransaction,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import { CashClosing } from "../../domain/entities/CashClosing";
import type {
  CashClosingChange,
  CashClosingCorrectionSummary,
} from "../../domain/entities/CashClosing";
import {
  assertCorrectionReason,
  assertDatesUnlocked,
  computeDaySummary,
  findLockingClosing,
  isDateLocked,
  lockedThroughOf,
  type CashEntries,
} from "../../domain/services/cashClosing";
import {
  assertNoUndefined,
  cashClosingDocId,
  cashClosingFromFirestore,
  cashClosingToFirestore,
  creditPaymentFromFirestore,
  moneyTransferFromFirestore,
  orderPaymentFromFirestore,
  transactionFromFirestore,
} from "./moneyMapping";
import { assertOwned } from "./owner";

/**
 * Trava do dia fechado na infraestrutura.
 *
 * Coleções:
 * - `cashClosings/{uid}__{data}`: o fechamento de cada dia (totais,
 *   contagem, diferença e histórico de correções);
 * - `cashClosingLocks/{uid}`: `lockedThrough`, o último dia fechado —
 *   um documento só para as regras consultarem a trava com um `get()`;
 * - `cashClosingCorrections/{id}`: o registro de cada correção
 *   (motivo, o que mudou, antes → depois), âncora das regras.
 *
 * Uma correção grava, na mesma transação do Firestore: a mudança no
 * lançamento/pagamento (com `cashClosingCorrectionId`), o documento da
 * correção e o(s) fechamento(s) com totais recalculados e a correção
 * anexada. As regras usam `getAfter()` para conferir esse conjunto.
 */

export const CASH_CLOSINGS_COLLECTION = "cashClosings";
export const CASH_CLOSING_LOCKS_COLLECTION = "cashClosingLocks";
export const CASH_CLOSING_CORRECTIONS_COLLECTION = "cashClosingCorrections";

export interface LockState {
  closings: CashClosing[];
  lockedThrough: string | null;
}

export async function loadLockState(uid: string): Promise<LockState> {
  const snap = await getDocs(
    query(collection(db, CASH_CLOSINGS_COLLECTION), where("userId", "==", uid))
  );
  // IDs determinísticos ({uid}__{data}): qualquer outro documento na
  // coleção não é um fechamento desta conta.
  const closings = snap.docs
    .filter((d) => d.id.startsWith(`${uid}__`))
    .map((d) => cashClosingFromFirestore(d.data(), d.id))
    .sort((a, b) => (a.dateCivil < b.dateCivil ? -1 : 1));
  return { closings, lockedThrough: lockedThroughOf(closings) };
}

export async function loadCashEntries(uid: string): Promise<CashEntries> {
  const [transactions, creditPayments, orderPayments, moneyTransfers] =
    await Promise.all([
      getDocs(query(collection(db, "transactions"), where("userId", "==", uid))),
      getDocs(query(collection(db, "creditPayments"), where("userId", "==", uid))),
      getDocs(query(collection(db, "orderPayments"), where("userId", "==", uid))),
      getDocs(query(collection(db, "moneyTransfers"), where("userId", "==", uid))),
    ]);
  return {
    transactions: transactions.docs.map((d) =>
      transactionFromFirestore(d.data(), d.id)
    ),
    creditPayments: creditPayments.docs.map((d) =>
      creditPaymentFromFirestore(d.data(), d.id)
    ),
    orderPayments: orderPayments.docs.map((d) =>
      orderPaymentFromFirestore(d.data(), d.id)
    ),
    moneyTransfers: moneyTransfers.docs.map((d) =>
      moneyTransferFromFirestore(d.data(), d.id)
    ),
  };
}

export interface LockGuard {
  state: LockState;
  /** true quando alguma data afetada está travada (correção necessária). */
  locked: boolean;
  /** Motivo validado, quando a correção foi informada. */
  reason?: string;
}

/**
 * Confere a trava para as datas afetadas. Sem correção informada e com
 * data travada, lança `LockedDayError` com a mensagem amigável.
 */
export async function guardLock(
  uid: string,
  dates: string[],
  correction?: { reason: string }
): Promise<LockGuard> {
  const state = await loadLockState(uid);
  const locked = dates.some((date) => isDateLocked(date, state.closings));
  if (!locked) return { state, locked: false };
  if (!correction) {
    assertDatesUnlocked(dates, state.closings);
  }
  return { state, locked: true, reason: assertCorrectionReason(correction?.reason) };
}

export interface CorrectionTarget {
  collection: string;
  id: string;
}

export interface CorrectionPlanInput {
  reason: string;
  action: string;
  summary: string;
  changes: CashClosingChange[];
  /** Datas financeiras tocadas pela mudança. */
  affectedDates: string[];
  targets: CorrectionTarget[];
  /** Lançamentos/pagamentos como ficam depois da mudança. */
  entriesAfter: CashEntries;
  /** Nova contagem por fechamento (correção da contagem). */
  countedCashOverrides?: Map<string, number>;
}

export interface CorrectionPlan {
  uid: string;
  correctionId: string;
  correctionPayload: Record<string, unknown>;
  closingWrites: Array<{
    id: string;
    payload: Record<string, unknown>;
    expectedCorrectionCount: number;
    updated: CashClosing;
  }>;
  lockedThrough: string | null;
}

export function buildCorrectionPlan(
  uid: string,
  state: LockState,
  input: CorrectionPlanInput
): CorrectionPlan {
  const reason = assertCorrectionReason(input.reason);
  const correctionId = doc(collection(db, CASH_CLOSING_CORRECTIONS_COLLECTION)).id;
  const createdAt = new Date().toISOString();
  const affectedDates = [...new Set(input.affectedDates)].sort();

  const affected = new Map<string, CashClosing>();
  for (const date of affectedDates) {
    const locking = findLockingClosing(date, state.closings);
    if (locking?.id) affected.set(locking.id, locking);
    const exact = state.closings.find((c) => c.dateCivil === date);
    if (exact?.id) affected.set(exact.id, exact);
  }
  if (affected.size === 0) {
    throw new Error("Nenhum fechamento cobre as datas desta correção.");
  }

  const correctionSummary: CashClosingCorrectionSummary = {
    id: correctionId,
    reason,
    action: input.action,
    summary: input.summary,
    createdAt,
    changes: input.changes,
  };

  const closingWrites = [...affected.values()].map((closing) => {
    const updated = new CashClosing(closing.toDTO());
    const totals = affectedDates.includes(closing.dateCivil)
      ? computeDaySummary(closing.dateCivil, input.entriesAfter)
      : closing.totals;
    const counted =
      input.countedCashOverrides?.get(closing.id!) ?? closing.countedCashCents;
    updated.applyCorrection(correctionSummary, totals, counted);
    return {
      id: closing.id!,
      payload: cashClosingToFirestore(updated, uid),
      expectedCorrectionCount: closing.corrections.length,
      updated,
    };
  });

  const closingDate = [...affected.values()]
    .map((c) => c.dateCivil)
    .sort()[0];
  const correctionPayload: Record<string, unknown> = {
    userId: uid,
    closingDate,
    affectedClosingIds: [...affected.keys()],
    affectedDates,
    action: input.action,
    summary: input.summary,
    reason,
    changes: input.changes.map((change) => ({ ...change })),
    targetIds: input.targets.map((t) => t.id),
    targetCollections: input.targets.map((t) => t.collection),
    createdAt,
    updatedAt: createdAt,
  };
  assertNoUndefined(correctionPayload, "cashClosingCorrection");

  return {
    uid,
    correctionId,
    correctionPayload,
    closingWrites,
    lockedThrough: state.lockedThrough,
  };
}

const RETRY_MESSAGE =
  "Os fechamentos mudaram enquanto a correção era preparada. Confira e tente de novo.";

/**
 * Leituras de conferência do plano dentro da transação (antes das
 * escritas): trava e fechamentos precisam estar como foram lidos.
 */
export async function readCorrectionPlan(
  firestoreTx: FirestoreTransaction,
  uid: string,
  plan: CorrectionPlan
): Promise<void> {
  const lockSnap = await firestoreTx.get(
    doc(db, CASH_CLOSING_LOCKS_COLLECTION, uid)
  );
  const lockedThrough = lockSnap.exists()
    ? (lockSnap.data().lockedThrough as string | undefined) ?? null
    : null;
  if (lockedThrough !== plan.lockedThrough) throw new Error(RETRY_MESSAGE);
  for (const write of plan.closingWrites) {
    const snap = await firestoreTx.get(doc(db, CASH_CLOSINGS_COLLECTION, write.id));
    if (!snap.exists()) throw new Error(RETRY_MESSAGE);
    assertOwned(snap.data(), uid);
    const ids = Array.isArray(snap.data().correctionIds)
      ? snap.data().correctionIds
      : [];
    if (ids.length !== write.expectedCorrectionCount) {
      throw new Error(RETRY_MESSAGE);
    }
  }
}

export function writeCorrectionPlan(
  firestoreTx: FirestoreTransaction,
  plan: CorrectionPlan
): void {
  firestoreTx.set(
    doc(db, CASH_CLOSING_CORRECTIONS_COLLECTION, plan.correctionId),
    plan.correctionPayload
  );
  for (const write of plan.closingWrites) {
    firestoreTx.set(doc(db, CASH_CLOSINGS_COLLECTION, write.id), write.payload);
  }
  // A trava aponta para a correção mais recente: é assim que as regras
  // reconhecem uma exclusão feita como correção (o documento excluído
  // não carrega marcador).
  if (plan.lockedThrough) {
    firestoreTx.set(
      doc(db, CASH_CLOSING_LOCKS_COLLECTION, plan.uid),
      lockDocPayload(plan.uid, plan.lockedThrough, plan.correctionId)
    );
  }
}

export function lockDocPayload(
  uid: string,
  lockedThrough: string,
  lastCorrectionId?: string
) {
  const payload: Record<string, unknown> = {
    userId: uid,
    lockedThrough,
    updatedAt: new Date().toISOString(),
  };
  if (lastCorrectionId !== undefined) {
    payload.lastCorrectionId = lastCorrectionId;
  }
  assertNoUndefined(payload, "cashClosingLock");
  return payload;
}

export function closingRef(uid: string, dateCivil: string) {
  return doc(db, CASH_CLOSINGS_COLLECTION, cashClosingDocId(uid, dateCivil));
}

export type { Firestore };
