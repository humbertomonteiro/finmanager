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
import { Product, type ProductProps } from "../../domain/entities/Product";
import type { IProductRepository } from "../../domain/interfaces/ProductReposiryInterface";
import { assertOwned, cleanObject, parseDateValue, requireUid, type UidProvider } from "./owner";

export class ProductRepository implements IProductRepository {
  private readonly collectionName = "products";

  constructor(private readonly getUid: UidProvider) {}

  async save(product: Product) {
    const uid = requireUid(this.getUid);
    if (product.userId && product.userId !== uid) {
      throw new Error("Não é possível salvar um produto de outra conta.");
    }
    try {
      const productDTO = product.toDTO();
      const docRef = product.id
        ? doc(db, this.collectionName, product.id)
        : doc(collection(db, this.collectionName));
      const cleanedDTO = cleanObject({ ...productDTO, userId: uid });
      await setDoc(docRef, cleanedDTO, { merge: true });
      return docRef.id;
    } catch (error) {
      console.error("Erro ao criar produto:", error);
      throw new Error("Erro ao salvar o produto. Tente novamente.");
    }
  }

  async getById(id: string) {
    const uid = requireUid(this.getUid);
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, id));
      if (!docSnap.exists()) return null;
      const data = docSnap.data();
      if (data.userId !== uid) return null;
      return this.mapProductData(data, docSnap.id);
    } catch (error) {
      console.error(`Erro ao buscar produto ${id}:`, error);
      throw new Error("Erro ao buscar o produto.");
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
      return querySnapshot.docs.map((d) => this.mapProductData(d.data(), d.id));
    } catch (error) {
      console.error("Erro ao buscar produtos:", error);
      throw new Error("Erro ao carregar os produtos.");
    }
  }

  async update(product: Product): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      if (!product.id) throw new Error("Produto sem identificação.");
      if (product.userId && product.userId !== uid) {
        throw new Error("Não é possível alterar um produto de outra conta.");
      }
      const docRef = doc(db, this.collectionName, product.id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Produto não encontrado.");
      assertOwned(snap.data(), uid);
      const cleanedDTO = cleanObject({ ...product.toDTO(), userId: uid });
      await updateDoc(docRef, cleanedDTO);
    } catch (error) {
      console.error(`Erro ao atualizar produto ${product.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar o produto.");
    }
  }

  async updatePricesOnly(
    id: string,
    costPrice: number,
    salePrice: number
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Produto não encontrado.");
      assertOwned(snap.data(), uid);
      await updateDoc(docRef, {
        costPrice,
        salePrice,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`Erro ao atualizar preços ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar os preços.");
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
      console.error(`Erro ao excluir produto ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao excluir o produto.");
    }
  }

  private mapProductData(data: Record<string, unknown>, id: string): Product {
    const createdAt = parseDateValue(data.createdAt);
    const updatedAt = parseDateValue(data.updatedAt);
    return new Product({
      ...(data as unknown as ProductProps),
      id,
      createdAt,
      updatedAt,
    });
  }
}
