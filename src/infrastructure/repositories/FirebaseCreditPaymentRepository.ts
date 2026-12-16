import {
  collection,
  doc,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import {
  CreditPayment,
  isReceiptPaymentMethod,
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
  assertNoUndefined,
  transactionFromFirestore,
  transactionToFirestore,
} from "./moneyMapping";
import { assertOwned, parseDateValue, requireUid, type UidProvider } from "./owner";

export function creditPaymentFromFirestore(
  data: Record<string, unknown>,
  id: string
): CreditPayment {
  const rawAllocations = Array.isArray(data.allocations) ? data.allocations : [];
  return new CreditPayment({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    customerName: String(data.customerName ?? ""),
    amountCents: typeof data.amountCents === "number" ? data.amountCents : 0,
    date: typeof data.date === "string" ? data.date : "",
    paymentMethod: isReceiptPaymentMethod(data.paymentMethod)
      ? data.paymentMethod
      : "outro",
    allocations: rawAllocations.map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      return {
        transactionId: String(item.transactionId ?? ""),
        amountCents: typeof item.amountCents === "number" ? item.amountCents : 0,
        description: String(item.description ?? ""),
        remainingAfterCents:
          typeof item.remainingAfterCents === "number" ? item.remainingAfterCents : 0,
      };
    }),
    remainingAfterCents:
      typeof data.remainingAfterCents === "number" ? data.remainingAfterCents : 0,
    status: data.status === "reversed" ? "reversed" : "active",
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
    reversedAt:
      data.reversedAt !== undefined ? parseDateValue(data.reversedAt) : undefined,
  });
}

export function creditPaymentToFirestore(
  payment: CreditPayment,
  uid: string
): Record<string, unknown> {
  const dto = payment.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    customerName: dto.customerName,
    amountCents: dto.amountCents,
    date: dto.date,
    paymentMethod: dto.paymentMethod,
    allocations: dto.allocations.map((allocation) => ({ ...allocation })),
    remainingAfterCents: dto.remainingAfterCents,
    status: dto.status,
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.reversedAt !== undefined) payload.reversedAt = dto.reversedAt.toISOString();
  assertNoUndefined(payload, "creditPayment");
  return payload;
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
      const plan = allocatePayment(openSales, input.amountCents);
      for (const step of plan) {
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
      const allocations: CreditPaymentAllocation[] = plan.map((step) => ({
        transactionId: step.transaction.id!,
        amountCents: step.amountCents,
        description: saleDescription(step.transaction),
        remainingAfterCents: step.remainingAfterCents,
      }));
      const payment = new CreditPayment({
        id: paymentRef.id,
        userId: uid,
        customerId: input.customerId,
        customerName: input.customerName,
        amountCents: input.amountCents,
        date: input.dateCivil,
        paymentMethod: input.paymentMethod,
        allocations,
        remainingAfterCents: totalOpenBefore - input.amountCents,
        status: "active",
      });

      firestoreTx.set(paymentRef, creditPaymentToFirestore(payment, uid));
      for (const step of plan) {
        const sale = step.transaction;
        const newPaidAmount = sale.paidAmountCents + step.amountCents;
        const fullyPaid = newPaidAmount >= sale.valueCents;
        const lastPaymentAt =
          sale.lastPaymentAtCivil && sale.lastPaymentAtCivil > input.dateCivil
            ? sale.lastPaymentAtCivil
            : input.dateCivil;
        const updated = new Transaction({
          ...sale.toDTO(),
          paidAmountCents: newPaidAmount,
          isPaid: fullyPaid,
          paidAt: fullyPaid ? lastPaymentAt : undefined,
          lastPaymentAt,
          paymentMethod: input.paymentMethod as PaymentMethod,
          creditPaymentIds: [...sale.creditPaymentIds, paymentRef.id],
        });
        firestoreTx.set(
          doc(db, this.transactionsCollection, sale.id!),
          transactionToFirestore(updated, uid)
        );
      }
      return payment;
    });
  }

  async undoPayment(paymentId: string): Promise<CreditPayment> {
    const uid = requireUid(this.getUid);
    const paymentRef = doc(db, this.collectionName, paymentId);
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
        firestoreTx.set(
          doc(db, this.transactionsCollection, sale.id!),
          transactionToFirestore(updated, uid)
        );
      });

      payment.markReversed();
      firestoreTx.set(paymentRef, creditPaymentToFirestore(payment, uid));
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
