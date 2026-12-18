import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  where,
  writeBatch,
  type Firestore,
  type QuerySnapshot,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import { CashClosing } from "../../domain/entities/CashClosing";
import type {
  CloseDayInput,
  ICashClosingRepository,
} from "../../domain/interfaces/CashClosingRepositoryInterface";
import {
  assertClosableDate,
  computeDaySummary,
  moneyChange,
  type CorrectionInput,
} from "../../domain/services/cashClosing";
import {
  cashClosingDocId,
  cashClosingFromFirestore,
  cashClosingToFirestore,
} from "./moneyMapping";
import {
  buildCorrectionPlan,
  CASH_CLOSINGS_COLLECTION,
  CASH_CLOSING_CORRECTIONS_COLLECTION,
  CASH_CLOSING_LOCKS_COLLECTION,
  loadCashEntries,
  loadLockState,
  lockDocPayload,
  readCorrectionPlan,
  writeCorrectionPlan,
} from "./cashClosingLock";
import { placeDayMovements } from "../../domain/services/moneyPlaces";
import { requireUid, type UidProvider } from "./owner";

export class CashClosingRepository implements ICashClosingRepository {
  constructor(private readonly getUid: UidProvider) {}

  async getAll(): Promise<CashClosing[]> {
    const uid = requireUid(this.getUid);
    try {
      const state = await loadLockState(uid);
      return [...state.closings].sort((a, b) =>
        a.dateCivil < b.dateCivil ? 1 : -1
      );
    } catch (error) {
      console.error("Erro ao buscar fechamentos:", error);
      throw new Error("Erro ao carregar os fechamentos de caixa.");
    }
  }

  subscribe(
    onData: (closings: CashClosing[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    const unsubscribe = onSnapshot(
      query(collection(db, CASH_CLOSINGS_COLLECTION), where("userId", "==", uid)),
      (snapshot: QuerySnapshot) => {
        // IDs determinísticos ({uid}__{data}): qualquer outro documento
        // na coleção não é um fechamento desta conta.
        const closings = snapshot.docs
          .filter((d) => d.id.startsWith(`${uid}__`))
          .map((d) => cashClosingFromFirestore(d.data(), d.id))
          .sort((a, b) => (a.dateCivil < b.dateCivil ? 1 : -1));
        onData(closings);
      },
      (error) => {
        console.error("Erro ao ouvir fechamentos:", error);
        onError?.(new Error("Erro ao carregar os fechamentos de caixa."));
      }
    );
    return unsubscribe;
  }

  async closeDay(input: CloseDayInput): Promise<CashClosing> {
    const uid = requireUid(this.getUid);
    const dateCivil = assertClosableDate(input.dateCivil);
    if (!Number.isSafeInteger(input.countedCashCents) || input.countedCashCents < 0) {
      throw new Error("Informe o dinheiro contado na gaveta.");
    }

    const state = await loadLockState(uid);
    if (state.closings.some((c) => c.dateCivil === dateCivil)) {
      throw new Error("Este dia já está fechado. Para mudar algo nele, use a correção com motivo.");
    }
    const entries = await loadCashEntries(uid);
    const totals = computeDaySummary(dateCivil, entries);
    const accountExpectedCents = placeDayMovements(dateCivil, {
      transactions: entries.transactions,
      creditPayments: entries.creditPayments,
      orderPayments: entries.orderPayments,
      moneyTransfers: entries.moneyTransfers ?? [],
    }, { cardFeePercentage: 0, cardSettlementDays: 1 }).contaNetCents;
    const closing = new CashClosing({
      id: cashClosingDocId(uid, dateCivil),
      userId: uid,
      date: dateCivil,
      totals,
      countedCashCents: input.countedCashCents,
      differenceCents: input.countedCashCents - totals.expectedCashCents,
      accountExpectedCents,
      countedAccountCents: input.countedAccountCents,
      accountDifferenceCents:
        input.countedAccountCents !== undefined
          ? input.countedAccountCents - accountExpectedCents
          : undefined,
      note: input.note,
      closedAt: new Date().toISOString(),
      corrected: false,
      correctionIds: [],
      corrections: [],
    });

    const closingRef = doc(db, CASH_CLOSINGS_COLLECTION, closing.id!);
    const lockRef = doc(db, CASH_CLOSING_LOCKS_COLLECTION, uid);
    await runTransaction(db as Firestore, async (firestoreTx) => {
      const [closingSnap, lockSnap] = await Promise.all([
        firestoreTx.get(closingRef),
        firestoreTx.get(lockRef),
      ]);
      if (closingSnap.exists()) {
        throw new Error("Este dia já está fechado. Para mudar algo nele, use a correção com motivo.");
      }
      const currentLock = lockSnap.exists()
        ? (lockSnap.data().lockedThrough as string | undefined) ?? null
        : null;
      if (currentLock !== state.lockedThrough) {
        throw new Error(
          "Os fechamentos mudaram enquanto este era preparado. Confira e tente de novo."
        );
      }
      const lockedThrough =
        currentLock && currentLock > dateCivil ? currentLock : dateCivil;
      const lastCorrectionId = lockSnap.exists()
        ? (lockSnap.data().lastCorrectionId as string | undefined)
        : undefined;
      firestoreTx.set(closingRef, cashClosingToFirestore(closing, uid));
      firestoreTx.set(
        lockRef,
        lockDocPayload(uid, lockedThrough, lastCorrectionId)
      );
    });
    return closing;
  }

  async correctCountedCash(
    closingId: string,
    countedCashCents: number,
    correction: CorrectionInput
  ): Promise<CashClosing> {
    const uid = requireUid(this.getUid);
    if (!Number.isSafeInteger(countedCashCents) || countedCashCents < 0) {
      throw new Error("Informe o dinheiro contado na gaveta.");
    }
    const state = await loadLockState(uid);
    const closing = state.closings.find((c) => c.id === closingId);
    if (!closing) throw new Error("Fechamento não encontrado.");
    if (closing.countedCashCents === countedCashCents) {
      throw new Error("A contagem informada é a mesma já registrada.");
    }
    const entries = await loadCashEntries(uid);
    const plan = buildCorrectionPlan(uid, state, {
      reason: correction.reason,
      action: "contagem_corrigida",
      summary: "Contagem do dinheiro corrigida",
      changes: [
        moneyChange("Dinheiro contado", closing.countedCashCents, countedCashCents),
      ],
      affectedDates: [closing.dateCivil],
      targets: [{ collection: CASH_CLOSINGS_COLLECTION, id: closingId }],
      entriesAfter: entries,
      countedCashOverrides: new Map([[closingId, countedCashCents]]),
    });

    await runTransaction(db as Firestore, async (firestoreTx) => {
      await readCorrectionPlan(firestoreTx, uid, plan);
      writeCorrectionPlan(firestoreTx, plan);
    });
    return plan.closingWrites.find((w) => w.id === closingId)!.updated;
  }

  async deleteAllForOwner(): Promise<void> {
    const uid = requireUid(this.getUid);
    const [closingsSnap, correctionsSnap] = await Promise.all([
      getDocs(
        query(collection(db, CASH_CLOSINGS_COLLECTION), where("userId", "==", uid))
      ),
      getDocs(
        query(
          collection(db, CASH_CLOSING_CORRECTIONS_COLLECTION),
          where("userId", "==", uid)
        )
      ),
    ]);
    // A trava sai no primeiro lote junto dos fechamentos: as regras só
    // aceitam apagar fechamento/correção quando a trava também sai, e
    // a trava só sai junto do fechamento mais recente. Por isso os
    // fechamentos vão ordenados do mais recente para o mais antigo.
    const closingRefs = [...closingsSnap.docs]
      .sort((a, b) => {
        const dateA = String(a.data().date ?? "");
        const dateB = String(b.data().date ?? "");
        return dateA < dateB ? 1 : -1;
      })
      .map((d) => d.ref);
    const refs = [
      doc(db, CASH_CLOSING_LOCKS_COLLECTION, uid),
      ...closingRefs,
      ...correctionsSnap.docs.map((d) => d.ref),
    ];
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
      await batch.commit();
    }
  }
}
