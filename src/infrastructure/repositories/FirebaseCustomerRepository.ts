import {
  doc,
  getDoc,
  collection,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import { Customer, type CustomerProps } from "../../domain/entities/Customer";
import type { ICustomerRepository } from "../../domain/interfaces/ICustomerRepository";
import { assertOwned, cleanObject, parseDateValue, requireUid, type UidProvider } from "./owner";

export class CustomerRepository implements ICustomerRepository {
  private readonly collectionName = "customers";

  constructor(private readonly getUid: UidProvider) {}

  async save(customer: Customer): Promise<string> {
    const uid = requireUid(this.getUid);
    if (customer.userId && customer.userId !== uid) {
      throw new Error("Não é possível salvar um cliente de outra conta.");
    }
    try {
      const dto = customer.toDTO();
      const docRef = customer.id
        ? doc(db, this.collectionName, customer.id)
        : doc(collection(db, this.collectionName));
      const cleaned = cleanObject({
        ...dto,
        userId: uid,
        createdAt: dto.createdAt
          ? dto.createdAt.toISOString()
          : new Date().toISOString(),
        updatedAt: dto.updatedAt
          ? dto.updatedAt.toISOString()
          : new Date().toISOString(),
      });
      await setDoc(docRef, cleaned, { merge: true });
      return docRef.id;
    } catch (error) {
      console.error("Erro ao salvar cliente:", error);
      throw new Error("Erro ao salvar o cliente. Tente novamente.");
    }
  }

  async getById(id: string): Promise<Customer | null> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDoc(doc(db, this.collectionName, id));
      if (!snap.exists()) return null;
      const data = snap.data();
      if (data.userId !== uid) return null;
      return this.mapData(data, snap.id);
    } catch (error) {
      console.error(`Erro ao buscar cliente ${id}:`, error);
      throw new Error("Erro ao buscar o cliente.");
    }
  }

  private ownerQuery(uid: string) {
    return query(
      collection(db, this.collectionName),
      where("userId", "==", uid)
    );
  }

  async getAll(): Promise<Customer[]> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDocs(this.ownerQuery(uid));
      return snap.docs.map((d) => this.mapData(d.data(), d.id));
    } catch (error) {
      console.error("Erro ao buscar clientes:", error);
      throw new Error("Erro ao carregar os clientes.");
    }
  }

  async getAllFromCache(): Promise<Customer[]> {
    const uid = requireUid(this.getUid);
    const snap = await getDocsFromCache(this.ownerQuery(uid));
    return snap.docs.map((d) => this.mapData(d.data(), d.id));
  }

  subscribe(
    onData: (customers: Customer[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    return onSnapshot(
      this.ownerQuery(uid),
      (snap) => onData(snap.docs.map((d) => this.mapData(d.data(), d.id))),
      (error) => {
        console.error("Erro ao ouvir clientes:", error);
        onError?.(new Error("Erro ao carregar os clientes."));
      }
    );
  }

  async update(customer: Customer): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      if (!customer.id) throw new Error("Cliente sem identificação.");
      if (customer.userId && customer.userId !== uid) {
        throw new Error("Não é possível alterar um cliente de outra conta.");
      }
      const docRef = doc(db, this.collectionName, customer.id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Cliente não encontrado.");
      assertOwned(snap.data(), uid);
      const dto = customer.toDTO();
      const cleaned = cleanObject({
        ...dto,
        userId: uid,
        updatedAt: new Date().toISOString(),
      });
      await updateDoc(docRef, cleaned);
    } catch (error) {
      console.error(`Erro ao atualizar cliente ${customer.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar o cliente.");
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
      console.error(`Erro ao excluir cliente ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao excluir o cliente.");
    }
  }

  private mapData(data: Record<string, unknown>, id: string): Customer {
    const createdAt = parseDateValue(data.createdAt);
    const updatedAt = parseDateValue(data.updatedAt);
    return new Customer({
      ...(data as unknown as CustomerProps),
      id,
      createdAt,
      updatedAt,
    });
  }
}
