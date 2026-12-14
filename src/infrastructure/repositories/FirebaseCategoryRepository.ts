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
import type { ICategoryRepository } from "../../domain/interfaces/CategoryRepositoryInterface";
import { Category, type CategoryProps } from "../../domain/entities/Category";
import { assertOwned, cleanObject, parseDateValue, requireUid, type UidProvider } from "./owner";

export class CategoryRepository implements ICategoryRepository {
  private readonly collectionName = "categories";

  constructor(private readonly getUid: UidProvider) {}

  async save(category: Category) {
    const uid = requireUid(this.getUid);
    if (category.userId && category.userId !== uid) {
      throw new Error("Não é possível salvar uma categoria de outra conta.");
    }
    try {
      const dto = category.toDTO();
      const docRef = category.id
        ? doc(db, this.collectionName, category.id)
        : doc(collection(db, this.collectionName));
      const cleaned = cleanObject({ ...dto, userId: uid });
      await setDoc(docRef, cleaned, { merge: true });
      return docRef.id;
    } catch (error) {
      console.error("Erro ao salvar categoria:", error);
      throw new Error("Erro ao salvar a categoria. Tente novamente.");
    }
  }

  async getById(id: string) {
    const uid = requireUid(this.getUid);
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, id));
      if (!docSnap.exists()) return null;
      const data = docSnap.data();
      if (data.userId !== uid) return null;
      return this.mapCategoryData(data, docSnap.id);
    } catch (error) {
      console.error(`Erro ao buscar categoria ${id}:`, error);
      throw new Error("Erro ao buscar a categoria.");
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
        this.mapCategoryData(d.data(), d.id)
      );
    } catch (error) {
      console.error("Erro ao buscar categorias:", error);
      throw new Error("Erro ao carregar as categorias.");
    }
  }

  async update(category: Category): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      if (!category.id) throw new Error("Categoria sem identificação.");
      if (category.userId && category.userId !== uid) {
        throw new Error("Não é possível alterar uma categoria de outra conta.");
      }
      const docRef = doc(db, this.collectionName, category.id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Categoria não encontrada.");
      assertOwned(snap.data(), uid);
      const cleaned = cleanObject({ ...category.toDTO(), userId: uid });
      await updateDoc(docRef, cleaned);
    } catch (error) {
      console.error(`Erro ao atualizar categoria ${category.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar a categoria.");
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
      console.error(`Erro ao excluir categoria ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao excluir a categoria.");
    }
  }

  private mapCategoryData(data: Record<string, unknown>, id: string): Category {
    const createdAt = parseDateValue(data.createdAt);
    const updatedAt = parseDateValue(data.updatedAt);
    return new Category({
      ...(data as unknown as CategoryProps),
      id,
      createdAt,
      updatedAt,
    });
  }
}
