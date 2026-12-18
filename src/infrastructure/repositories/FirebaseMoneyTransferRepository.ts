import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  where,
  type Firestore,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import { MoneyTransfer } from "../../domain/entities/MoneyTransfer";
import type {
  CreateMoneyTransferInput,
  IMoneyTransferRepository,
} from "../../domain/interfaces/MoneyTransferRepositoryInterface";
import {
  moneyChange,
  textChange,
  withMoneyTransferChange,
  type CorrectionInput,
} from "../../domain/services/cashClosing";
import {
  buildCorrectionPlan,
  guardLock,
  loadCashEntries,
  readCorrectionPlan,
  writeCorrectionPlan,
  type CorrectionPlan,
} from "./cashClosingLock";
import {
  moneyTransferFromFirestore,
  moneyTransferToFirestore,
} from "./moneyMapping";
import { assertOwned, requireUid, type UidProvider } from "./owner";

export { moneyTransferFromFirestore, moneyTransferToFirestore };

/**
 * Movimentações entre lugares (depósitos, liquidações da maquininha e
 * transferências). A data da movimentação é caixa: se ela cai num dia
 * fechado, criar/desfazer é correção com motivo, como nos pagamentos.
 */
export class MoneyTransferRepository implements IMoneyTransferRepository {
  private readonly collectionName = "moneyTransfers";

  constructor(private readonly getUid: UidProvider) {}

  async getAll(): Promise<MoneyTransfer[]> {
    const uid = requireUid(this.getUid);
    const snap = await getDocs(
      query(collection(db, this.collectionName), where("userId", "==", uid))
    );
    return snap.docs
      .map((d) => moneyTransferFromFirestore(d.data(), d.id))
      .sort((a, b) => b.dateCivil.localeCompare(a.dateCivil));
  }

  async create(input: CreateMoneyTransferInput): Promise<MoneyTransfer> {
    const uid = requireUid(this.getUid);
    const ref = doc(collection(db, this.collectionName));
    const transfer = new MoneyTransfer({
      id: ref.id,
      userId: uid,
      kind: input.kind,
      fromPlace: input.fromPlace,
      toPlace: input.toPlace,
      amountCents: input.amountCents,
      feeCents: input.feeCents ?? 0,
      date: input.dateCivil,
      note: input.note,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      status: "active",
    });

    const guard = await guardLock(uid, [transfer.dateCivil], input.correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "transferencia_registrada",
        summary: transfer.label,
        changes: [
          moneyChange("Valor movimentado", null, transfer.amountCents),
          textChange("Movimentação", null, transfer.label),
        ],
        affectedDates: [transfer.dateCivil],
        targets: [{ collection: this.collectionName, id: ref.id }],
        entriesAfter: withMoneyTransferChange(entries, transfer),
      });
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      firestoreTx.set(
        ref,
        moneyTransferToFirestore(
          transfer,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return transfer;
    });
  }

  async reverse(
    transferId: string,
    correction?: CorrectionInput
  ): Promise<MoneyTransfer> {
    const uid = requireUid(this.getUid);
    const ref = doc(db, this.collectionName, transferId);

    const existing = (await this.getAll()).find((t) => t.id === transferId);
    if (!existing) throw new Error("Movimentação não encontrada.");

    const guard = await guardLock(uid, [existing.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const reversed = new MoneyTransfer(existing.toDTO());
      reversed.markReversed();
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "transferencia_desfeita",
        summary: `Movimentação desfeita (${existing.label})`,
        changes: [moneyChange("Valor movimentado", existing.amountCents, null)],
        affectedDates: [existing.dateCivil],
        targets: [{ collection: this.collectionName, id: transferId }],
        entriesAfter: withMoneyTransferChange(entries, reversed),
      });
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(ref);
      if (!snap.exists()) throw new Error("Movimentação não encontrada.");
      assertOwned(snap.data(), uid);
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const transfer = moneyTransferFromFirestore(snap.data(), transferId);
      transfer.markReversed();
      firestoreTx.set(
        ref,
        moneyTransferToFirestore(
          transfer,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return transfer;
    });
  }
}
