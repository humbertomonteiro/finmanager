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
  deleteField,
} from "firebase/firestore";
import { db } from "../../infrastructure/config/firebaseConfig";
import { Product } from "../../domain/entities/Product";
import type { IProductRepository } from "../../domain/interfaces/ProductReposiryInterface";
import { assertOwned, requireUid, type UidProvider } from "./owner";
import { productFromFirestore, productToFirestore } from "./moneyMapping";

export class ProductRepository implements IProductRepository {
  private readonly collectionName = "products";

  constructor(private readonly getUid: UidProvider) {}

  async save(product: Product) {
    const uid = requireUid(this.getUid);
    if (product.userId && product.userId !== uid) {
      throw new Error("Não é possível salvar um produto de outra conta.");
    }
    try {
      const docRef = product.id
        ? doc(db, this.collectionName, product.id)
        : doc(collection(db, this.collectionName));
      if (product.id) {
        const snap = await getDoc(docRef);
        if (snap.exists()) assertOwned(snap.data(), uid);
      }
      await setDoc(docRef, productToFirestore(product, uid));
      return docRef.id;
    } catch (error) {
      console.error("Erro ao criar produto:", error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao salvar o produto. Tente novamente.");
    }
  }

  async getById(id: string) {
    const uid = requireUid(this.getUid);
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, id));
      if (!docSnap.exists()) return null;
      const data = docSnap.data();
      if (data.userId !== uid) return null;
      return productFromFirestore(data, docSnap.id);
    } catch (error) {
      console.error(`Erro ao buscar produto ${id}:`, error);
      throw new Error("Erro ao buscar o produto.");
    }
  }

  private ownerQuery(uid: string) {
    return query(
      collection(db, this.collectionName),
      where("userId", "==", uid)
    );
  }

  async getAll() {
    const uid = requireUid(this.getUid);
    try {
      const querySnapshot = await getDocs(this.ownerQuery(uid));
      return querySnapshot.docs.map((d) => productFromFirestore(d.data(), d.id));
    } catch (error) {
      console.error("Erro ao buscar produtos:", error);
      throw new Error("Erro ao carregar os produtos.");
    }
  }

  async getAllFromCache(): Promise<Product[]> {
    const uid = requireUid(this.getUid);
    const querySnapshot = await getDocsFromCache(this.ownerQuery(uid));
    return querySnapshot.docs.map((d) => productFromFirestore(d.data(), d.id));
  }

  subscribe(
    onData: (products: Product[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    return onSnapshot(
      this.ownerQuery(uid),
      (snap) =>
        onData(snap.docs.map((d) => productFromFirestore(d.data(), d.id))),
      (error) => {
        console.error("Erro ao ouvir produtos:", error);
        onError?.(new Error("Erro ao carregar os produtos."));
      }
    );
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
      await setDoc(docRef, productToFirestore(product, uid));
    } catch (error) {
      console.error(`Erro ao atualizar produto ${product.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar o produto.");
    }
  }

  async updatePricesOnly(
    id: string,
    costPriceCents: number,
    salePriceCents: number
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Produto não encontrado.");
      assertOwned(snap.data(), uid);
      const current = productFromFirestore(snap.data(), id);
      current.changePrices(costPriceCents, salePriceCents);
      await updateDoc(docRef, {
        costPriceCents,
        salePriceCents,
        ...(current.lastSalePriceCents !== undefined
          ? { lastSalePriceCents: current.lastSalePriceCents }
          : {}),
        costPrice: deleteField(),
        salePrice: deleteField(),
        lastSalePrice: deleteField(),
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
}
