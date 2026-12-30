import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
  type FieldValue,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import {
  CreditPayment,
  type CreditPaymentAllocation,
} from "../../domain/entities/CreditPayment";
import {
  Transaction,
  type PaymentMethod,
} from "../../domain/entities/Transaction";
import type {
  ICreditPaymentRepository,
  RegisterCreditPaymentInput,
} from "../../domain/interfaces/CreditPaymentRepositoryInterface";
import {
  allocatePayment,
  isOpenCredit,
  normalizeNameKey,
  saleDescription,
} from "../../domain/services/fiado";
import {
  moneyChange,
  textChange,
  withCreditPaymentChange,
  withTransactionChanges,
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
  creditPaymentFromFirestore,
  creditPaymentToFirestore,
  transactionFromFirestore,
  type LockWriteMeta,
} from "./moneyMapping";
import { assertOwned, requireUid, type UidProvider } from "./owner";

export { creditPaymentFromFirestore, creditPaymentToFirestore };

const CORRECTION_RETRY_MESSAGE =
  "Os saldos mudaram enquanto a correção era preparada. Confira e tente de novo.";

function saleAfterPayment(
  sale: Transaction,
  amountCents: number,
  paymentId: string,
  dateCivil: string,
  paymentMethod: PaymentMethod
): Transaction {
  const newPaidAmount = sale.paidAmountCents + amountCents;
  const fullyPaid = newPaidAmount >= sale.valueCents;
  const lastPaymentAt =
    sale.lastPaymentAtCivil && sale.lastPaymentAtCivil > dateCivil
      ? sale.lastPaymentAtCivil
      : dateCivil;
  // Forma conhecida define o lugar: a classificação manual feita
  // sobre o recebido legado sai de cena. Com "outro", ela fica.
  const methodDefinesPlace =
    paymentMethod === "pix" ||
    paymentMethod === "dinheiro" ||
    paymentMethod === "cartao";
  return new Transaction({
    ...sale.toDTO(),
    paidAmountCents: newPaidAmount,
    isPaid: fullyPaid,
    paidAt: fullyPaid ? lastPaymentAt : undefined,
    lastPaymentAt,
    paymentMethod,
    moneyPlace: methodDefinesPlace ? undefined : sale.moneyPlace,
    placeAssignedAt: methodDefinesPlace ? undefined : sale.placeAssignedAt,
    creditPaymentIds: [...sale.creditPaymentIds, paymentId],
  });
}

/**
 * Campos da baixa de uma venda fiado, para atualização parcial.
 *
 * A baixa NUNCA reescreve o documento inteiro: venda antiga migrada
 * guarda base/acréscimo/itens no formato da época, e a entidade deriva
 * esses valores ao reler. Reescrever com os derivados muda campos de
 * dinheiro de um dia já fechado e as regras negam o recebimento
 * (permission-denied). Só os campos do recebimento andam; o resto do
 * documento fica exatamente como estava gravado.
 */
function salePaymentUpdateFields(
  updated: Transaction,
  meta: LockWriteMeta,
  clearPlace: boolean
): Record<string, string | number | boolean | string[] | FieldValue> {
  const dto = updated.toDTO();
  const fields: Record<
    string,
    string | number | boolean | string[] | FieldValue
  > = {
    paidAmountCents: dto.paidAmountCents,
    isPaid: dto.isPaid ?? false,
    paidAt: dto.paidAt ?? deleteField(),
    lastPaymentAt: dto.lastPaymentAt ?? deleteField(),
    paymentMethod: dto.paymentMethod,
    creditPaymentIds: dto.creditPaymentIds,
    updatedAt: new Date().toISOString(),
  };
  if (clearPlace) {
    // Forma conhecida define o lugar: a classificação manual antiga
    // (feita sobre o recebido legado) sai de cena.
    fields.moneyPlace = deleteField();
    fields.placeAssignedAt = deleteField();
  }
  if (meta.correctionId !== undefined) {
    fields.cashClosingCorrectionId = meta.correctionId;
  }
  if (meta.cashMovementDate !== undefined) {
    fields.cashMovementDate = meta.cashMovementDate;
  }
  if (meta.cashMovementPaymentId !== undefined) {
    fields.cashMovementPaymentId = meta.cashMovementPaymentId;
  }
  return fields;
}

function matchesCustomer(
  transaction: Transaction,
  customerId: string | undefined,
  customerName: string
): boolean {
  if (customerId && transaction.customerId === customerId) return true;
  if (!transaction.customerId) {
    return (
      normalizeNameKey(transaction.customerName ?? "") ===
      normalizeNameKey(customerName)
    );
  }
  return false;
}

export class CreditPaymentRepository implements ICreditPaymentRepository {
  private readonly collectionName = "creditPayments";
  private readonly transactionsCollection = "transactions";

  constructor(private readonly getUid: UidProvider) {}

  private ownerQuery(uid: string) {
    return query(
      collection(db, this.collectionName),
      where("userId", "==", uid)
    );
  }

  private mapDocs(docs: QueryDocumentSnapshot[]): CreditPayment[] {
    return docs
      .map((d) => creditPaymentFromFirestore(d.data(), d.id))
      .sort((a, b) => (a.dateCivil < b.dateCivil ? 1 : -1));
  }

  async getAll(): Promise<CreditPayment[]> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDocs(this.ownerQuery(uid));
      return this.mapDocs(snap.docs);
    } catch (error) {
      console.error("Erro ao buscar pagamentos de fiado:", error);
      throw new Error("Erro ao carregar os pagamentos de fiado.");
    }
  }

  async getAllFromCache(): Promise<CreditPayment[]> {
    const uid = requireUid(this.getUid);
    const snap = await getDocsFromCache(this.ownerQuery(uid));
    return this.mapDocs(snap.docs);
  }

  async getByPeriod(
    startCivil: string,
    endCivil: string
  ): Promise<CreditPayment[]> {
    const uid = requireUid(this.getUid);
    try {
      const q = query(
        collection(db, this.collectionName),
        where("userId", "==", uid),
        where("date", ">=", startCivil),
        where("date", "<=", endCivil),
        orderBy("date", "desc")
      );
      const snap = await getDocs(q);
      return this.mapDocs(snap.docs);
    } catch (error) {
      console.error("Erro ao buscar pagamentos do período:", error);
      throw new Error("Erro ao carregar os pagamentos de fiado.");
    }
  }

  subscribe(
    onData: (payments: CreditPayment[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    return onSnapshot(
      this.ownerQuery(uid),
      (snap) => onData(this.mapDocs(snap.docs)),
      (error) => {
        console.error("Erro ao ouvir pagamentos de fiado:", error);
        onError?.(new Error("Erro ao carregar os pagamentos de fiado."));
      }
    );
  }

  async registerPayment(
    input: RegisterCreditPaymentInput
  ): Promise<CreditPayment> {
    const uid = requireUid(this.getUid);
    // Candidatas: fiados em aberto do cliente (a alocação final é
    // recalculada dentro da transação, com os saldos relidos). A leitura é
    // escopada aos tipos fiado; o filtro fino continua em memória.
    const txSnap = await getDocs(
      query(
        collection(db, this.transactionsCollection),
        where("userId", "==", uid),
        where("type", "in", ["credit_sale", "credit_service"])
      )
    );
    const candidates = txSnap.docs
      .map((d) => transactionFromFirestore(d.data(), d.id))
      .filter(
        (t) =>
          isOpenCredit(t) &&
          matchesCustomer(t, input.customerId, input.customerName)
      );
    if (candidates.length === 0) {
      throw new Error("Este cliente não tem fiado em aberto.");
    }

    const paymentRef = doc(collection(db, this.collectionName));

    // A trava olha a data do recebimento: pagamento em dia aberto pode
    // baixar o saldo de uma venda de dia fechado (só alocação, sem
    // mover o caixa daquele dia). Pagamento datado em dia fechado é
    // correção, com motivo.
    const guard = await guardLock(uid, [input.dateCivil], input.correction);
    let plan: CorrectionPlan | null = null;
    let simulatedAllocations: CreditPaymentAllocation[] | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const simPlan = allocatePayment(candidates, input.amountCents);
      simulatedAllocations = simPlan.map((step) => ({
        transactionId: step.transaction.id!,
        amountCents: step.amountCents,
        description: saleDescription(step.transaction),
        remainingAfterCents: step.remainingAfterCents,
      }));
      const totalOpenBefore = candidates.reduce(
        (sum, t) => sum + t.remainingCents,
        0
      );
      const simulatedPayment = new CreditPayment({
        id: paymentRef.id,
        userId: uid,
        customerId: input.customerId,
        customerName: input.customerName,
        amountCents: input.amountCents,
        date: input.dateCivil,
        paymentMethod: input.paymentMethod,
        moneyPlace: input.moneyPlace,
        placeAssignedAt: input.moneyPlace ? new Date() : undefined,
        allocations: simulatedAllocations,
        remainingAfterCents: totalOpenBefore - input.amountCents,
        status: "active",
      });
      const simulatedSales = simPlan.map((step) =>
        saleAfterPayment(
          step.transaction,
          step.amountCents,
          paymentRef.id,
          input.dateCivil,
          input.paymentMethod as PaymentMethod
        )
      );
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_fiado_registrado",
        summary: `Fiado recebido de ${input.customerName}`,
        changes: [
          moneyChange("Fiado recebido", null, input.amountCents),
          textChange("Cliente", null, input.customerName),
        ],
        affectedDates: [input.dateCivil],
        targets: [
          { collection: this.collectionName, id: paymentRef.id },
          ...simulatedSales.map((sale) => ({
            collection: this.transactionsCollection,
            id: sale.id!,
          })),
        ],
        entriesAfter: withCreditPaymentChange(
          withTransactionChanges(entries, simulatedSales),
          simulatedPayment
        ),
      });
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snaps = await Promise.all(
        candidates.map((sale) =>
          firestoreTx.get(doc(db, this.transactionsCollection, sale.id!))
        )
      );
      const sales = snaps.map((snap, index) => {
        if (!snap.exists()) {
          throw new Error("Uma das vendas do fiado não foi encontrada.");
        }
        assertOwned(snap.data(), uid);
        return transactionFromFirestore(snap.data(), candidates[index].id!);
      });
      const openSales = sales.filter(isOpenCredit);
      const allocationPlan = allocatePayment(openSales, input.amountCents);
      for (const step of allocationPlan) {
        if (input.dateCivil < step.transaction.dateCivil) {
          throw new Error(
            "A data do pagamento não pode ser anterior à data da venda."
          );
        }
      }
      const totalOpenBefore = openSales.reduce(
        (sum, t) => sum + t.remainingCents,
        0
      );
      const allocations: CreditPaymentAllocation[] = allocationPlan.map((step) => ({
        transactionId: step.transaction.id!,
        amountCents: step.amountCents,
        description: saleDescription(step.transaction),
        remainingAfterCents: step.remainingAfterCents,
      }));
      if (plan) {
        const sameAllocation =
          simulatedAllocations !== null &&
          simulatedAllocations.length === allocations.length &&
          simulatedAllocations.every(
            (sim, index) =>
              sim.transactionId === allocations[index].transactionId &&
              sim.amountCents === allocations[index].amountCents
          );
        if (!sameAllocation) throw new Error(CORRECTION_RETRY_MESSAGE);
        await readCorrectionPlan(firestoreTx, uid, plan);
      }
      const payment = new CreditPayment({
        id: paymentRef.id,
        userId: uid,
        customerId: input.customerId,
        customerName: input.customerName,
        amountCents: input.amountCents,
        date: input.dateCivil,
        paymentMethod: input.paymentMethod,
        moneyPlace: input.moneyPlace,
        placeAssignedAt: input.moneyPlace ? new Date() : undefined,
        allocations,
        remainingAfterCents: totalOpenBefore - input.amountCents,
        status: "active",
      });

      const paymentMeta: LockWriteMeta | undefined = plan
        ? { correctionId: plan.correctionId }
        : undefined;
      const saleMeta: LockWriteMeta = plan
        ? { correctionId: plan.correctionId }
        : {
            cashMovementDate: input.dateCivil,
            cashMovementPaymentId: paymentRef.id,
          };
      firestoreTx.set(paymentRef, creditPaymentToFirestore(payment, uid, paymentMeta));
      for (const step of allocationPlan) {
        const updated = saleAfterPayment(
          step.transaction,
          step.amountCents,
          paymentRef.id,
          input.dateCivil,
          input.paymentMethod as PaymentMethod
        );
        firestoreTx.update(
          doc(db, this.transactionsCollection, step.transaction.id!),
          salePaymentUpdateFields(
            updated,
            saleMeta,
            input.paymentMethod === "pix" ||
              input.paymentMethod === "dinheiro" ||
              input.paymentMethod === "cartao"
          )
        );
      }
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return payment;
    });
  }

  async undoPayment(
    paymentId: string,
    correction?: CorrectionInput
  ): Promise<CreditPayment> {
    const uid = requireUid(this.getUid);
    const paymentRef = doc(db, this.collectionName, paymentId);

    const preSnap = await getDoc(paymentRef);
    if (!preSnap.exists()) throw new Error("Pagamento não encontrado.");
    assertOwned(preSnap.data(), uid);
    const prePayment = creditPaymentFromFirestore(preSnap.data(), paymentId);
    if (!prePayment.isActive) {
      throw new Error("Este pagamento já foi desfeito.");
    }

    // Desfazer move o caixa da data do pagamento: se ela está fechada,
    // é correção com motivo. Se está aberta, as vendas antigas só
    // voltam de saldo (alocação).
    const guard = await guardLock(uid, [prePayment.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const reversed = new CreditPayment(prePayment.toDTO());
      reversed.markReversed();
      const otherPayments = entries.creditPayments.filter(
        (p) => p.isActive && p.id !== paymentId
      );
      const restoredSales: Transaction[] = [];
      for (const allocation of prePayment.allocations) {
        const sale = entries.transactions.find(
          (t) => t.id === allocation.transactionId
        );
        if (!sale) throw new Error("Uma das vendas do pagamento não foi encontrada.");
        const newPaidAmount = sale.paidAmountCents - allocation.amountCents;
        if (newPaidAmount < 0) {
          throw new Error(
            "O saldo da venda não confere com este pagamento. Confira o histórico antes de desfazer."
          );
        }
        const remainingPayments = otherPayments.filter((p) =>
          p.allocations.some((a) => a.transactionId === sale.id)
        );
        const latestRemaining = remainingPayments
          .map((p) => p.dateCivil)
          .sort()
          .at(-1);
        const fullyPaid = newPaidAmount >= sale.valueCents && sale.valueCents > 0;
        const lastPaymentAt =
          newPaidAmount > 0
            ? latestRemaining ?? sale.lastPaymentAtCivil ?? sale.paidAtCivil
            : undefined;
        const latestMethod = remainingPayments
          .filter((p) => p.dateCivil === latestRemaining)
          .at(-1)?.paymentMethod;
        restoredSales.push(
          new Transaction({
            ...sale.toDTO(),
            paidAmountCents: newPaidAmount,
            isPaid: fullyPaid,
            paidAt: fullyPaid ? lastPaymentAt : undefined,
            lastPaymentAt,
            paymentMethod:
              newPaidAmount === 0
                ? "fiado"
                : (latestMethod ?? sale.paymentMethod),
            creditPaymentIds: sale.creditPaymentIds.filter((id) => id !== paymentId),
          })
        );
      }
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_fiado_desfeito",
        summary: `Pagamento de fiado desfeito (${prePayment.customerName})`,
        changes: [
          moneyChange("Fiado recebido", prePayment.amountCents, null),
          textChange("Cliente", prePayment.customerName, null),
        ],
        affectedDates: [prePayment.dateCivil],
        targets: [
          { collection: this.collectionName, id: paymentId },
          ...restoredSales.map((sale) => ({
            collection: this.transactionsCollection,
            id: sale.id!,
          })),
        ],
        entriesAfter: withCreditPaymentChange(
          withTransactionChanges(entries, restoredSales),
          reversed
        ),
      });
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      const paymentSnap = await firestoreTx.get(paymentRef);
      if (!paymentSnap.exists()) throw new Error("Pagamento não encontrado.");
      assertOwned(paymentSnap.data(), uid);
      const payment = creditPaymentFromFirestore(paymentSnap.data(), paymentId);
      if (!payment.isActive) {
        throw new Error("Este pagamento já foi desfeito.");
      }

      const saleSnaps = await Promise.all(
        payment.allocations.map((allocation) =>
          firestoreTx.get(
            doc(db, this.transactionsCollection, allocation.transactionId)
          )
        )
      );
      const sales = saleSnaps.map((snap, index) => {
        if (!snap.exists()) {
          throw new Error("Uma das vendas do pagamento não foi encontrada.");
        }
        assertOwned(snap.data(), uid);
        return transactionFromFirestore(
          snap.data(),
          payment.allocations[index].transactionId
        );
      });

      // Outros pagamentos das mesmas vendas, para recomputar as datas.
      const otherPaymentIds = [
        ...new Set(
          sales.flatMap((sale) =>
            sale.creditPaymentIds.filter((id) => id !== paymentId)
          )
        ),
      ];
      const otherSnaps = await Promise.all(
        otherPaymentIds.map((id) => firestoreTx.get(doc(db, this.collectionName, id)))
      );
      const otherPayments = otherSnaps
        .filter((snap) => snap.exists())
        .map((snap) => {
          assertOwned(snap.data(), uid);
          return creditPaymentFromFirestore(snap.data(), snap.id);
        })
        .filter((p) => p.isActive);

      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const paymentMeta: LockWriteMeta | undefined = plan
        ? { correctionId: plan.correctionId }
        : undefined;
      const saleMeta: LockWriteMeta = plan
        ? { correctionId: plan.correctionId }
        : {
            cashMovementDate: payment.dateCivil,
            cashMovementPaymentId: paymentId,
          };

      sales.forEach((sale, index) => {
        const allocation = payment.allocations[index];
        const newPaidAmount = sale.paidAmountCents - allocation.amountCents;
        if (newPaidAmount < 0) {
          throw new Error(
            "O saldo da venda não confere com este pagamento. Confira o histórico antes de desfazer."
          );
        }
        const remainingPayments = otherPayments.filter((p) =>
          p.allocations.some((a) => a.transactionId === sale.id)
        );
        const latestRemaining = remainingPayments
          .map((p) => p.dateCivil)
          .sort()
          .at(-1);
        const fullyPaid = newPaidAmount >= sale.valueCents && sale.valueCents > 0;
        const lastPaymentAt =
          newPaidAmount > 0
            ? latestRemaining ?? sale.lastPaymentAtCivil ?? sale.paidAtCivil
            : undefined;
        const latestMethod = remainingPayments
          .filter((p) => p.dateCivil === latestRemaining)
          .at(-1)?.paymentMethod;
        const updated = new Transaction({
          ...sale.toDTO(),
          paidAmountCents: newPaidAmount,
          isPaid: fullyPaid,
          paidAt: fullyPaid ? lastPaymentAt : undefined,
          lastPaymentAt,
          paymentMethod:
            newPaidAmount === 0
              ? "fiado"
              : (latestMethod ?? sale.paymentMethod),
          creditPaymentIds: sale.creditPaymentIds.filter((id) => id !== paymentId),
        });
        firestoreTx.update(
          doc(db, this.transactionsCollection, sale.id!),
          salePaymentUpdateFields(updated, saleMeta, false)
        );
      });

      payment.markReversed();
      firestoreTx.set(
        paymentRef,
        creditPaymentToFirestore(payment, uid, paymentMeta)
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return payment;
    });
  }

  async deleteAllForOwner(): Promise<void> {
    const uid = requireUid(this.getUid);
    const snap = await getDocs(
      query(collection(db, this.collectionName), where("userId", "==", uid))
    );
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of snap.docs.slice(i, i + 400)) batch.delete(d.ref);
      await batch.commit();
    }
  }
}
