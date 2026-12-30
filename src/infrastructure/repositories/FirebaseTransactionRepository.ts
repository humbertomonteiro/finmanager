import {
  deleteField,
  doc,
  getDoc,
  collection,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  orderBy,
  query,
  where,
  deleteDoc,
  runTransaction,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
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
import { CreditPayment, toReceiptPaymentMethod } from "../../domain/entities/CreditPayment";
import { todayCivilDate } from "../../domain/civilDate";
import {
  normalizeNameKey,
  saleDescription,
} from "../../domain/services/fiado";
import {
  describeTransactionChange,
  moneyChange,
  textChange,
  withCreditPaymentChange,
  withTransactionChange,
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
  creditPaymentToFirestore,
  productFromFirestore,
  productToFirestore,
  transactionFromFirestore,
  transactionToFirestore,
  type LockWriteMeta,
} from "./moneyMapping";

interface LoadedProduct {
  ref: DocumentReference;
  product: Product;
}

const CORRECTION_RETRY_MESSAGE =
  "Os dados mudaram enquanto a correção era preparada. Confira e tente de novo.";

function correctionMeta(plan: CorrectionPlan | null): LockWriteMeta | undefined {
  return plan ? { correctionId: plan.correctionId } : undefined;
}

function transactionSummary(transaction: Transaction): string {
  const description = transaction.description?.trim();
  return description && description.length > 0
    ? description
    : saleDescription(transaction);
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

  async save(transaction: Transaction, correction?: CorrectionInput) {
    const uid = requireUid(this.getUid);
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível salvar uma transação de outra conta.");
    }
    try {
      const docRef = this.transactionRef(transaction.id);
      const prepared = new Transaction({
        ...transaction.toDTO(),
        id: docRef.id,
      });
      let existing: Transaction | null = null;
      if (transaction.id) {
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          assertOwned(snap.data(), uid);
          existing = transactionFromFirestore(snap.data(), docRef.id);
        }
      }
      const affectedDates = existing
        ? [existing.dateCivil, prepared.dateCivil]
        : [prepared.dateCivil];
      const guard = await guardLock(uid, affectedDates, correction);
      let plan: CorrectionPlan | null = null;
      if (guard.locked) {
        const entries = await loadCashEntries(uid);
        plan = buildCorrectionPlan(uid, guard.state, {
          reason: guard.reason!,
          action: existing ? "lancamento_editado" : "lancamento_criado",
          summary: `${existing ? "Lançamento editado" : "Lançamento criado"}: ${transactionSummary(prepared)}`,
          changes: describeTransactionChange(existing, prepared),
          affectedDates,
          targets: [{ collection: this.collectionName, id: docRef.id }],
          entriesAfter: withTransactionChange(entries, prepared),
        });
      }
      await runTransaction(db as Firestore, async (firestoreTx) => {
        if (transaction.id) {
          const snap = await firestoreTx.get(docRef);
          if (snap.exists()) assertOwned(snap.data(), uid);
          if (plan && snap.exists() !== (existing !== null)) {
            throw new Error(CORRECTION_RETRY_MESSAGE);
          }
        }
        if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
        firestoreTx.set(
          docRef,
          transactionToFirestore(prepared, uid, correctionMeta(plan))
        );
        if (plan) writeCorrectionPlan(firestoreTx, plan);
      });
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

  private ownerQuery(uid: string) {
    return query(
      collection(db, this.collectionName),
      where("userId", "==", uid)
    );
  }

  // Um documento inválido não pode derrubar a leitura inteira: ele é
  // isolado, registrado no console com o id e os demais carregam.
  private mapDocs(docs: QueryDocumentSnapshot[]): Transaction[] {
    const transactions: Transaction[] = [];
    for (const d of docs) {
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
  }

  async getAll() {
    const uid = requireUid(this.getUid);
    try {
      const querySnapshot = await getDocs(this.ownerQuery(uid));
      return this.mapDocs(querySnapshot.docs);
    } catch (error) {
      console.error("Erro ao buscar transações:", error);
      throw new Error("Erro ao carregar as transações.");
    }
  }

  async getAllFromCache(): Promise<Transaction[]> {
    const uid = requireUid(this.getUid);
    const querySnapshot = await getDocsFromCache(this.ownerQuery(uid));
    return this.mapDocs(querySnapshot.docs);
  }

  async getByPeriod(
    startCivil: string,
    endCivil: string
  ): Promise<Transaction[]> {
    const uid = requireUid(this.getUid);
    try {
      const q = query(
        collection(db, this.collectionName),
        where("userId", "==", uid),
        where("date", ">=", startCivil),
        where("date", "<=", endCivil),
        orderBy("date", "desc")
      );
      const querySnapshot = await getDocs(q);
      return this.mapDocs(querySnapshot.docs);
    } catch (error) {
      console.error("Erro ao buscar transações do período:", error);
      throw new Error("Erro ao carregar as transações.");
    }
  }

  async getCreditTransactions(): Promise<Transaction[]> {
    const uid = requireUid(this.getUid);
    try {
      // Só os tipos fiado: o filtro fino (em aberto, cliente) continua em
      // memória, idêntico ao da varredura completa — mas sem ler as
      // transações à vista, compras e pagamentos.
      const q = query(
        collection(db, this.collectionName),
        where("userId", "==", uid),
        where("type", "in", ["credit_sale", "credit_service"])
      );
      const querySnapshot = await getDocs(q);
      return this.mapDocs(querySnapshot.docs);
    } catch (error) {
      console.error("Erro ao buscar transações fiado:", error);
      throw new Error("Erro ao carregar as transações.");
    }
  }

  subscribe(
    onData: (transactions: Transaction[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    const unsubscribe = onSnapshot(
      this.ownerQuery(uid),
      (snapshot: QuerySnapshot) => onData(this.mapDocs(snapshot.docs)),
      (error) => {
        console.error("Erro ao ouvir transações:", error);
        onError?.(new Error("Erro ao carregar as transações."));
      }
    );
    return unsubscribe;
  }

  async update(
    transaction: Transaction,
    correction?: CorrectionInput
  ): Promise<void> {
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
      const existing = transactionFromFirestore(snap.data(), transaction.id);
      const affectedDates = [existing.dateCivil, transaction.dateCivil];
      const guard = await guardLock(uid, affectedDates, correction);
      let plan: CorrectionPlan | null = null;
      if (guard.locked) {
        const entries = await loadCashEntries(uid);
        plan = buildCorrectionPlan(uid, guard.state, {
          reason: guard.reason!,
          action: "lancamento_editado",
          summary: `Lançamento editado: ${transactionSummary(transaction)}`,
          changes: describeTransactionChange(existing, transaction),
          affectedDates,
          targets: [{ collection: this.collectionName, id: transaction.id }],
          entriesAfter: withTransactionChange(entries, transaction),
        });
      }
      await runTransaction(db as Firestore, async (firestoreTx) => {
        const current = await firestoreTx.get(docRef);
        if (!current.exists()) throw new Error("Transação não encontrada.");
        assertOwned(current.data(), uid);
        if (plan) {
          const currentTx = transactionFromFirestore(current.data(), transaction.id!);
          if (
            currentTx.valueCents !== existing.valueCents ||
            currentTx.dateCivil !== existing.dateCivil
          ) {
            throw new Error(CORRECTION_RETRY_MESSAGE);
          }
          await readCorrectionPlan(firestoreTx, uid, plan);
        }
        firestoreTx.set(
          docRef,
          transactionToFirestore(transaction, uid, correctionMeta(plan))
        );
        if (plan) writeCorrectionPlan(firestoreTx, plan);
      });
    } catch (error) {
      console.error(`Erro ao atualizar transação ${transaction.id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao atualizar a transação.");
    }
  }

  /**
   * Quita o saldo restante desta venda registrando um pagamento de fiado
   * (o histórico e o caixa enxergam o recebimento como qualquer outro).
   */
  async markAsPaid(
    id: string,
    paymentMethod: PaymentMethod = "pix",
    correction?: CorrectionInput
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    const method = toReceiptPaymentMethod(paymentMethod);
    const docRef = doc(db, this.collectionName, id);
    const paymentRef = doc(collection(db, "creditPayments"));
    const today = todayCivilDate();
    // Saldo do cliente antes da quitação, para o recibo mostrar o restante
    // certo. Só transações fiado entram nessa conta, então a leitura é
    // escopada aos tipos fiado em vez de varrer a coleção inteira.
    const allTransactions = await this.getCreditTransactions();
    const target = allTransactions.find((t) => t.id === id);
    if (target && target.userId && target.userId !== uid) {
      assertOwned({ userId: target.userId }, uid);
    }
    const customerOpenTotal = target
      ? allTransactions
          .filter(
            (t) =>
              t.isCredit &&
              t.remainingCents > 0 &&
              ((target.customerId && t.customerId === target.customerId) ||
                (!t.customerId &&
                  normalizeNameKey(t.customerName ?? "") ===
                    normalizeNameKey(target.customerName ?? "")))
          )
          .reduce((sum, t) => sum + t.remainingCents, 0)
      : 0;
    // O recebimento é de hoje: só trava se hoje já estiver fechado. A
    // venda antiga só muda de saldo (alocação), sem mover o caixa dela.
    const guard = await guardLock(uid, [today], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      if (!target) throw new Error("Transação não encontrada.");
      const entries = await loadCashEntries(uid);
      const simulatedPayment = new CreditPayment({
        id: paymentRef.id,
        userId: uid,
        customerId: target.customerId,
        customerName: target.customerName ?? "Cliente",
        amountCents: target.remainingCents,
        date: today,
        paymentMethod: method,
        allocations: [
          {
            transactionId: id,
            amountCents: target.remainingCents,
            description: saleDescription(target),
            remainingAfterCents: 0,
          },
        ],
        remainingAfterCents: Math.max(
          customerOpenTotal - target.remainingCents,
          0
        ),
        status: "active",
      });
      const simulatedSale = new Transaction(target.toDTO());
      simulatedSale.markAsPaid(method, today);
      const simulatedUpdated = new Transaction({
        ...simulatedSale.toDTO(),
        creditPaymentIds: [...simulatedSale.creditPaymentIds, paymentRef.id],
      });
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_fiado_registrado",
        summary: `Fiado recebido de ${target.customerName ?? "cliente"}`,
        changes: [
          moneyChange("Fiado recebido", null, target.remainingCents),
          textChange("Cliente", null, target.customerName ?? "Cliente"),
        ],
        affectedDates: [today],
        targets: [
          { collection: "creditPayments", id: paymentRef.id },
          { collection: this.collectionName, id },
        ],
        entriesAfter: withCreditPaymentChange(
          withTransactionChange(entries, simulatedUpdated),
          simulatedPayment
        ),
      });
    }
    try {
      await runTransaction(db as Firestore, async (firestoreTx) => {
        const snap = await firestoreTx.get(docRef);
        if (!snap.exists()) throw new Error("Transação não encontrada.");
        assertOwned(snap.data(), uid);
        const transaction = transactionFromFirestore(snap.data(), id);
        if (!transaction.isCredit) {
          throw new Error("Apenas vendas fiado podem ser marcadas como pagas.");
        }
        if (transaction.remainingCents <= 0) {
          throw new Error("Este fiado já está quitado.");
        }
        if (today < transaction.dateCivil) {
          throw new Error("A data de recebimento não pode ser anterior à venda.");
        }
        if (plan && transaction.remainingCents !== target?.remainingCents) {
          throw new Error(CORRECTION_RETRY_MESSAGE);
        }
        if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
        const payment = new CreditPayment({
          id: paymentRef.id,
          userId: uid,
          customerId: transaction.customerId,
          customerName: transaction.customerName ?? "Cliente",
          amountCents: transaction.remainingCents,
          date: today,
          paymentMethod: method,
          allocations: [
            {
              transactionId: id,
              amountCents: transaction.remainingCents,
              description: saleDescription(transaction),
              remainingAfterCents: 0,
            },
          ],
          remainingAfterCents: Math.max(
            customerOpenTotal - transaction.remainingCents,
            0
          ),
          status: "active",
        });
        transaction.markAsPaid(method, today);
        const updated = new Transaction({
          ...transaction.toDTO(),
          creditPaymentIds: [...transaction.creditPaymentIds, paymentRef.id],
        });
        firestoreTx.set(
          paymentRef,
          creditPaymentToFirestore(payment, uid, correctionMeta(plan))
        );
        // Baixa parcial: só os campos do recebimento andam. Reescrever
        // o documento inteiro normalizaria base/acréscimo/itens de
        // venda antiga migrada e as regras negariam a baixa em dia
        // fechado (permission-denied).
        const updatedDto = updated.toDTO();
        firestoreTx.update(docRef, {
          paidAmountCents: updatedDto.paidAmountCents,
          isPaid: updatedDto.isPaid ?? true,
          paidAt: updatedDto.paidAt ?? today,
          lastPaymentAt: updatedDto.lastPaymentAt ?? today,
          paymentMethod: updatedDto.paymentMethod,
          creditPaymentIds: updatedDto.creditPaymentIds,
          moneyPlace: deleteField(),
          placeAssignedAt: deleteField(),
          updatedAt: new Date().toISOString(),
          ...(plan
            ? { cashClosingCorrectionId: plan.correctionId }
            : {
                cashMovementDate: today,
                cashMovementPaymentId: paymentRef.id,
              }),
        });
        if (plan) writeCorrectionPlan(firestoreTx, plan);
      });
    } catch (error) {
      console.error(`Erro ao marcar transação ${id} como paga:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao registrar o pagamento.");
    }
  }

  async updateDueDate(
    id: string,
    dueDateCivil: string,
    correction?: CorrectionInput
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    const docRef = doc(db, this.collectionName, id);
    const preSnap = await getDoc(docRef);
    if (!preSnap.exists()) throw new Error("Transação não encontrada.");
    assertOwned(preSnap.data(), uid);
    const existing = transactionFromFirestore(preSnap.data(), id);
    if (!existing.isCredit) {
      throw new Error("Só fiado tem vencimento editável.");
    }
    const updatedSim = new Transaction({
      ...existing.toDTO(),
      dueDate: dueDateCivil,
    });
    const guard = await guardLock(uid, [existing.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "vencimento_alterado",
        summary: `Vencimento do fiado alterado: ${transactionSummary(existing)}`,
        changes: describeTransactionChange(existing, updatedSim),
        affectedDates: [existing.dateCivil],
        targets: [{ collection: this.collectionName, id }],
        entriesAfter: withTransactionChange(entries, updatedSim),
      });
    }
    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      const transaction = transactionFromFirestore(snap.data(), id);
      if (!transaction.isCredit) {
        throw new Error("Só fiado tem vencimento editável.");
      }
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const updated = new Transaction({
        ...transaction.toDTO(),
        dueDate: dueDateCivil,
      });
      firestoreTx.set(
        docRef,
        transactionToFirestore(updated, uid, correctionMeta(plan))
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
    });
  }

  async delete(id: string, correction?: CorrectionInput): Promise<void> {
    const uid = requireUid(this.getUid);
    try {
      const docRef = doc(db, this.collectionName, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return;
      assertOwned(snap.data(), uid);
      const transaction = transactionFromFirestore(snap.data(), id);
      if (transaction.isCredit && transaction.paidAmountCents > 0) {
        throw new Error(
          "Este fiado tem pagamento registrado. Desfaça o pagamento na tela de fiados antes de excluir a venda."
        );
      }
      const guard = await guardLock(uid, [transaction.dateCivil], correction);
      let plan: CorrectionPlan | null = null;
      if (guard.locked) {
        const entries = await loadCashEntries(uid);
        plan = buildCorrectionPlan(uid, guard.state, {
          reason: guard.reason!,
          action: "lancamento_excluido",
          summary: `Lançamento excluído: ${transactionSummary(transaction)}`,
          changes: describeTransactionChange(transaction, null),
          affectedDates: [transaction.dateCivil],
          targets: [{ collection: this.collectionName, id }],
          entriesAfter: withTransactionChange(entries, null, id),
        });
      }
      await runTransaction(db as Firestore, async (firestoreTx) => {
        const current = await firestoreTx.get(docRef);
        if (!current.exists()) return;
        assertOwned(current.data(), uid);
        const currentTx = transactionFromFirestore(current.data(), id);
        if (currentTx.isCredit && currentTx.paidAmountCents > 0) {
          throw new Error(
            "Este fiado tem pagamento registrado. Desfaça o pagamento na tela de fiados antes de excluir a venda."
          );
        }
        if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
        firestoreTx.delete(docRef);
        if (plan) writeCorrectionPlan(firestoreTx, plan);
      });
    } catch (error) {
      console.error(`Erro ao excluir transação ${id}:`, error);
      throw error instanceof Error
        ? error
        : new Error("Erro ao excluir a transação.");
    }
  }

  async deleteForReset(id: string): Promise<void> {
    const uid = requireUid(this.getUid);
    const docRef = doc(db, this.collectionName, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    assertOwned(snap.data(), uid);
    await deleteDoc(docRef);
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
    priceUpdates: ProductPriceUpdate[] = [],
    correction?: CorrectionInput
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

    const guard = await guardLock(uid, [transaction.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const simulated = new Transaction({
        ...transaction.toDTO(),
        id: docRef.id,
      });
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "lancamento_criado",
        summary: `Lançamento criado: ${transactionSummary(simulated)}`,
        changes: describeTransactionChange(null, simulated),
        affectedDates: [transaction.dateCivil],
        targets: [{ collection: this.collectionName, id: docRef.id }],
        entriesAfter: withTransactionChange(entries, simulated),
      });
    }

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
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const preparedItems = this.prepareItems(transaction, [], loaded);
      const prepared = new Transaction({
        ...transaction.toDTO(),
        id: docRef.id,
        items: preparedItems,
      });
      const deltas = computeStockDeltas(prepared.type, [], preparedItems);
      this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, priceUpdates);
      firestoreTx.set(
        docRef,
        transactionToFirestore(prepared, uid, correctionMeta(plan))
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return docRef.id;
    });
  }

  async updateWithStock(
    transaction: Transaction,
    priceUpdates: ProductPriceUpdate[] = [],
    correction?: CorrectionInput
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    if (!transaction.id) throw new Error("Transação sem identificação.");
    if (transaction.userId && transaction.userId !== uid) {
      throw new Error("Não é possível alterar uma transação de outra conta.");
    }
    const docRef = doc(db, this.collectionName, transaction.id);

    const preSnap = await getDoc(docRef);
    if (!preSnap.exists()) throw new Error("Transação não encontrada.");
    assertOwned(preSnap.data(), uid);
    const preOriginal = transactionFromFirestore(preSnap.data(), transaction.id);
    const mergedSim = mergeTransactionEdit(preOriginal, transaction);
    const affectedDates = [preOriginal.dateCivil, mergedSim.dateCivil];
    const guard = await guardLock(uid, affectedDates, correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "lancamento_editado",
        summary: `Lançamento editado: ${transactionSummary(mergedSim)}`,
        changes: describeTransactionChange(preOriginal, mergedSim),
        affectedDates,
        targets: [{ collection: this.collectionName, id: transaction.id }],
        entriesAfter: withTransactionChange(entries, mergedSim),
      });
    }

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(docRef);
      if (!snap.exists()) throw new Error("Transação não encontrada.");
      assertOwned(snap.data(), uid);
      const original = transactionFromFirestore(snap.data(), transaction.id!);
      if (
        plan &&
        (original.valueCents !== preOriginal.valueCents ||
          original.dateCivil !== preOriginal.dateCivil)
      ) {
        throw new Error(CORRECTION_RETRY_MESSAGE);
      }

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
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const preparedItems = this.prepareItems(merged, original.items, loaded);
      const prepared = new Transaction({
        ...merged.toDTO(),
        items: preparedItems,
      });
      const deltas = computeStockDeltas(prepared.type, original.items, preparedItems);
      this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, priceUpdates);
      firestoreTx.set(
        docRef,
        transactionToFirestore(prepared, uid, correctionMeta(plan))
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
    });
  }

  async deleteWithStock(
    id: string,
    correction?: CorrectionInput
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    const docRef = doc(db, this.collectionName, id);

    const preSnap = await getDoc(docRef);
    if (!preSnap.exists()) return;
    assertOwned(preSnap.data(), uid);
    const preOriginal = transactionFromFirestore(preSnap.data(), id);
    const guard = await guardLock(uid, [preOriginal.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "lancamento_excluido",
        summary: `Lançamento excluído: ${transactionSummary(preOriginal)}`,
        changes: describeTransactionChange(preOriginal, null),
        affectedDates: [preOriginal.dateCivil],
        targets: [{ collection: this.collectionName, id }],
        entriesAfter: withTransactionChange(entries, null, id),
      });
    }

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(docRef);
      if (!snap.exists()) return;
      assertOwned(snap.data(), uid);
      const original = transactionFromFirestore(snap.data(), id);
      if (original.isCredit && original.paidAmountCents > 0) {
        throw new Error(
          "Este fiado tem pagamento registrado. Desfaça o pagamento na tela de fiados antes de excluir a venda."
        );
      }

      let loaded: Map<string, LoadedProduct> | null = null;
      let deltas: Map<string, number> | null = null;
      if (original.affectsStock) {
        loaded = await this.loadProductsInTransaction(
          firestoreTx,
          uid,
          original.items.map((item) => item.productId),
          { allowMissing: true }
        );
        deltas = computeStockDeltas(original.type, original.items, []);
      }
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      if (loaded && deltas) {
        this.writeStockAndPrices(firestoreTx, uid, loaded, deltas, []);
      }
      firestoreTx.delete(docRef);
      if (plan) writeCorrectionPlan(firestoreTx, plan);
    });
  }

  async saveStockAdjustments(
    writes: StockAdjustmentWrite[],
    correction?: CorrectionInput
  ): Promise<void> {
    const uid = requireUid(this.getUid);
    if (writes.length === 0) return;
    const adjustmentRefs = writes.map(() =>
      doc(collection(db, this.collectionName))
    );

    const affectedDates = writes.map((w) => w.adjustment.dateCivil);
    const guard = await guardLock(uid, affectedDates, correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      let entriesAfter = entries;
      writes.forEach((write, index) => {
        entriesAfter = withTransactionChange(
          entriesAfter,
          new Transaction({
            ...write.adjustment.toDTO(),
            id: adjustmentRefs[index].id,
          })
        );
      });
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "estoque_ajustado",
        summary: `Estoque ajustado (${writes.length} produto(s))`,
        changes: [
          textChange("Produtos ajustados", null, String(writes.length)),
        ],
        affectedDates,
        targets: adjustmentRefs.map((ref) => ({
          collection: this.collectionName,
          id: ref.id,
        })),
        entriesAfter,
      });
    }

    await runTransaction(db as Firestore, async (firestoreTx) => {
      const loaded = await this.loadProductsInTransaction(
        firestoreTx,
        uid,
        writes.map((w) => w.productId)
      );
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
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
          transactionToFirestore(adjustment, uid, correctionMeta(plan))
        );
      });
      if (plan) writeCorrectionPlan(firestoreTx, plan);
    });
  }
}
