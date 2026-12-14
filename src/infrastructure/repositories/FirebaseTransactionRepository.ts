import {
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { db } from "../../infrastructure/config/firebaseConfig";
import type { ITransactionRepository } from "../../domain/interfaces/TransactionRepositoryInterface";
import {
  Transaction,
  type TransactionProps,
} from "../../domain/entities/Transaction";
import { assertOwned, cleanObject, parseDateValue, requireUid, type UidProvider } from "./owner";

export class TransactionRepository implements ITransactionRepository {
  private readonly collectionName = "transactions";

  constructor(private readonly getUid: UidProvider) {}

  async save(transaction: Transaction) {
    const uid = requireUid(this.getUid);
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível salvar uma transação de outra conta.");
    }
    try {
      const dto = transaction.toDTO();
      const docRef = transaction.id
        ? doc(db, this.collectionName, transaction.id)
        : doc(collection(db, this.collectionName));
      const cleaned = cleanObject({
        ...dto,
        userId: uid,
        date: dto.date ? dto.date.toISOString() : new Date().toISOString(),
        updatedAt: dto.updatedAt
          ? dto.updatedAt.toISOString()
          : new Date().toISOString(),
        paidAt: dto.paidAt ? dto.paidAt.toISOString() : undefined,
      });
      await setDoc(docRef, cleaned, { merge: true });
      return docRef.id;
    } catch (error) {
      console.error("Erro ao criar transação:", error);
      throw new Error("Erro ao salvar a transação. Tente novamente.");
    }
  }

  async getById(id: string) {
    const uid = requireUid(this.getUid);
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, id));
      if (!docSnap.exists()) return null;
      const data = docSnap.data();
      if (data.userId !== uid) return null;
      return this.mapTransactionData(data, docSnap.id);
    } catch (error) {
      console.error(`Erro ao buscar transação ${id}:`, error);
      throw new Error("Erro ao buscar a transação.");
    }
  }

  async getAll() {
    const uid = requireUid(this.getUid);
    try {
      const q = query(
        collection(db, this.collectionName),
        where("userId", "==", uid)
      );
      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map((d) =>
        this.mapTransactionData(d.data(), d.id)
      );
    } catch (error) {
      console.error("Erro ao buscar transações:", error);
      throw new Error("Erro ao carregar as transações.");
    }
  }

  async update(transaction: Transaction): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      if (!transaction.id) throw new Error("Transação sem identificação.");
      if (transaction.userId && transaction.userId !== uid) {
        throw new Error("Não é possível alterar uma transação de outra conta.");
      }
      const docRef = doc(db, this.collectionName, transaction.id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      const dto = transaction.toDTO();
      const cleaned = cleanObject({
        ...dto,
        userId: uid,
        date: dto.date ? dto.date.toISOString() : undefined,
        updatedAt: new Date().toISOString(),
        paidAt: dto.paidAt ? dto.paidAt.toISOString() : undefined,
      });
      await updateDoc(docRef, cleaned);
    } catch (error) {
      console.error(`Erro ao atualizar transação ${transaction.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar a transação.");
    }
  }

  async markAsPaid(id: string): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      await updateDoc(docRef, {
        isPaid: true,
        paidAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`Erro ao marcar transação ${id} como paga:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao registrar o pagamento.");
    }
  }

  async delete(id: string): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return;
      assertOwned(snap.data(), uid);
      await deleteDoc(docRef);
    } catch (error) {
      console.error(`Erro ao excluir transação ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao excluir a transação.");
    }
  }

  private mapTransactionData(
    data: Record<string, unknown>,
    id: string
  ): Transaction {
    const date = parseDateValue(data.date);
    const updatedAt = parseDateValue(data.updatedAt);
    const paidAt = data.paidAt ? parseDateValue(data.paidAt) : undefined;
    return new Transaction({
      ...(data as unknown as TransactionProps),
      id,
      date,
      updatedAt,
      paidAt,
      customerId: (data.customerId as string) ?? undefined,
    });
  }
}
