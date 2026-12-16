import {
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  setDoc,
  deleteDoc,
  runTransaction,
  type DocumentReference,
  type Firestore,
} from "firebase/firestore";
import { db } from "../../infrastructure/config/firebaseConfig";
import type {
  ITransactionRepository,
  ProductPriceUpdate,
  StockAdjustmentWrite,
} from "../../domain/interfaces/TransactionRepositoryInterface";
import {
  Transaction,
  mergeTransactionEdit,
  type PaymentMethod,
  type TransactionItem,
} from "../../domain/entities/Transaction";
import { Product } from "../../domain/entities/Product";
import {
  applyStockDelta,
  computeStockDeltas,
  withCostSnapshots,
} from "../../domain/services/stockDeltas";
import { assertOwned, requireUid, type UidProvider } from "./owner";
import {
  productFromFirestore,
  productToFirestore,
  transactionFromFirestore,
  transactionToFirestore,
} from "./moneyMapping";

interface LoadedProduct {
  ref: DocumentReference;
  product: Product;
}

export class TransactionRepository implements ITransactionRepository {
  private readonly collectionName = "transactions";
  private readonly productsCollection = "products";

  constructor(private readonly getUid: UidProvider) {}

  private productRef(productId: string) {
    return doc(db, this.productsCollection, productId);
  }

  private transactionRef(id?: string) {
    return id
      ? doc(db, this.collectionName, id)
      : doc(collection(db, this.collectionName));
  }

  async save(transaction: Transaction) {
    const uid = requireUid(this.getUid);
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível salvar uma transação de outra conta.");
    }
    try {
      const docRef = this.transactionRef(transaction.id);
      if (transaction.id) {
        const snap = await getDoc(docRef);
        if (snap.exists()) assertOwned(snap.data(), uid);
      }
      await setDoc(docRef, transactionToFirestore(transaction, uid));
      return docRef.id;
    } catch (error) {
      console.error("Erro ao criar transação:", error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao salvar a transação. Tente novamente.");
    }
  }

  async getById(id: string) {
    const uid = requireUid(this.getUid);
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, id));
      if (!docSnap.exists()) return null;
      const data = docSnap.data();
      if (data.userId !== uid) return null;
      return transactionFromFirestore(data, docSnap.id);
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
      // Um documento inválido não pode derrubar a leitura inteira: ele é
      // isolado, registrado no console com o id e os demais carregam.
      const transactions: Transaction[] = [];
      for (const d of querySnapshot.docs) {
        try {
          transactions.push(transactionFromFirestore(d.data(), d.id));
        } catch (error) {
          console.error(
            `Transação ${d.id} ignorada na leitura (dado inválido):`,
            error
          );
        }
      }
      return transactions;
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
      await setDoc(docRef, transactionToFirestore(transaction, uid));
    } catch (error) {
      console.error(`Erro ao atualizar transação ${transaction.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar a transação.");
    }
  }

  async markAsPaid(id: string, paymentMethod: PaymentMethod = "pix"): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      const transaction = transactionFromFirestore(snap.data(), id);
      transaction.markAsPaid(paymentMethod);
      await setDoc(docRef, transactionToFirestore(transaction, uid));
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

  /**
   * Lê os produtos dentro da transação do Firestore. Todas as leituras
   * acontecem antes de qualquer escrita (exigência do runTransaction).
   */
  private async loadProductsInTransaction(
    firestoreTx: Parameters<Parameters<typeof runTransaction>[1]>[0],
    uid: string,
    productIds: string[],
    options: { allowMissing?: boolean } = {}
  ): Promise<Map<string, LoadedProduct>> {
    const uniqueIds = [...new Set(productIds.filter(Boolean))];
    const snaps = await Promise.all(
      uniqueIds.map((productId) => firestoreTx.get(this.productRef(productId)))
    );
    const loaded = new Map<string, LoadedProduct>();
    snaps.forEach((snap, index) => {
      const productId = uniqueIds[index];
      if (!snap.exists()) {
        if (options.allowMissing) return;
        throw new Error("Um dos produtos da transação não foi encontrado.");
      }
      assertOwned(snap.data(), uid);
      loaded.set(productId, {
        ref: snap.ref,
        product: productFromFirestore(snap.data(), productId),
      });
    });
    return loaded;
  }

  private prepareItems(
    transaction: Transaction,
    originalItems: TransactionItem[],
    loaded: Map<string, LoadedProduct>
  ): TransactionItem[] {
    if (transaction.type === "purchase") {
      return transaction.items.map((item) => ({
        ...item,
        unitCostCents: item.unitPriceCents,
      }));
    }
    const currentCost = new Map<string, number>();
    for (const [productId, entry] of loaded) {
      currentCost.set(productId, entry.product.costPriceCents);
    }
    return withCostSnapshots(transaction.items, originalItems, currentCost);
  }

  private writeStockAndPrices(
    firestoreTx: Parameters<Parameters<typeof runTransaction>[1]>[0],
    uid: string,
    loaded: Map<string, LoadedProduct>,
    deltas: Map<string, number>,
    priceUpdates: ProductPriceUpdate[]
  ): void {
    const priceById = new Map(priceUpdates.map((p) => [p.productId, p]));
    const touched = new Set([...deltas.keys(), ...priceById.keys()]);
    for (const productId of touched) {
      const entry = loaded.get(productId);
      if (!entry) continue;
      const product = entry.product;
      const delta = deltas.get(productId) ?? 0;
      if (delta !== 0) {
        product.setStock(applyStockDelta(product.stock ?? 0, delta, product.name));
      }
      const price = priceById.get(productId);
      if (price) {
        product.changePrices(price.costPriceCents, price.salePriceCents);
      }
      firestoreTx.set(entry.ref, productToFirestore(product, uid));
    }
  }

  async createWithStock(
    transaction: Transaction,
    priceUpdates: ProductPriceUpdate[] = []
  ): Promise<string> {
    const uid = requireUid(this.getUid);
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível salvar uma transação de outra conta.");
    }
    const docRef = this.transactionRef(transaction.id);
    const productIds = [
      ...transaction.items.map((item) => item.productId),
      ...priceUpdates.map((p) => p.productId),
    ];

    return runTransaction(db as Firestore, async (firestoreTx) => {
      if (transaction.id) {
        const existing = await firestoreTx.get(docRef);
        if (existing.exists()) {
          throw new Error("Já existe uma transação com esta identificação.");
        }
      }
      const loaded = await this.loadProductsInTransaction(
        firestoreTx,
        uid,
        productIds
      );
      const preparedItems = this.prepareItems(transaction, [], loaded);
      const prepared = new Transaction({
        ...transaction.toDTO(),
        id: docRef.id,
        items: preparedItems,
      });
      const deltas = computeStockDeltas(prepared.type, [], preparedItems);
      this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, priceUpdates);
      firestoreTx.set(docRef, transactionToFirestore(prepared, uid));
      return docRef.id;
    });
  }

  async updateWithStock(
    transaction: Transaction,
    priceUpdates: ProductPriceUpdate[] = []
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    if (!transaction.id) throw new Error("Transação sem identificação.");
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível alterar uma transação de outra conta.");
    }
    const docRef = doc(db, this.collectionName, transaction.id);

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      const original = transactionFromFirestore(snap.data(), transaction.id!);

      // Edição nunca reabre fiado pago nem muda o tipo: a fusão preserva
      // isPaid/paidAt do registro atual lido dentro da transação.
      const merged = mergeTransactionEdit(original, transaction);

      const productIds = [
        ...original.items.map((item) => item.productId),
        ...merged.items.map((item) => item.productId),
        ...priceUpdates.map((p) => p.productId),
      ];
      const loaded = await this.loadProductsInTransaction(
        firestoreTx,
        uid,
        productIds
      );
      const preparedItems = this.prepareItems(merged, original.items, loaded);
      const prepared = new Transaction({
        ...merged.toDTO(),
        items: preparedItems,
      });
      const deltas = computeStockDeltas(prepared.type, original.items, preparedItems);
      this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, priceUpdates);
      firestoreTx.set(docRef, transactionToFirestore(prepared, uid));
    });
  }

  async deleteWithStock(id: string): Promise<void> {
    const uid = requireUid(this.getUid);
    const docRef = doc(db, this.collectionName, id);

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(docRef);
      if (!snap.exists()) return;
      assertOwned(snap.data(), uid);
      const original = transactionFromFirestore(snap.data(), id);

      if (original.affectsStock) {
        const loaded = await this.loadProductsInTransaction(
          firestoreTx,
          uid,
          original.items.map((item) => item.productId),
          { allowMissing: true }
        );
        const deltas = computeStockDeltas(original.type, original.items, []);
        this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, []);
      }
      firestoreTx.delete(docRef);
    });
  }

  async saveStockAdjustments(writes: StockAdjustmentWrite[]): Promise<void> {
    const uid = requireUid(this.getUid);
    if (writes.length === 0) return;
    const adjustmentRefs = writes.map(() =>
      doc(collection(db, this.collectionName))
    );

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const loaded = await this.loadProductsInTransaction(
        firestoreTx,
        uid,
        writes.map((w) => w.productId)
      );
      writes.forEach((write, index) => {
        const entry = loaded.get(write.productId);
        if (!entry) throw new Error("Produto não encontrado para ajuste.");
        entry.product.setStock(write.newStock);
        firestoreTx.set(entry.ref, productToFirestore(entry.product, uid));
        const adjustment = new Transaction({
          ...write.adjustment.toDTO(),
          id: adjustmentRefs[index].id,
        });
        firestoreTx.set(
          adjustmentRefs[index],
          transactionToFirestore(adjustment, uid)
        );
      });
    });
  }
}
