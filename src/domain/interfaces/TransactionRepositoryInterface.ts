import { Transaction, type PaymentMethod } from "../entities/Transaction";
import type { CorrectionInput } from "../services/cashClosing";

export interface ProductPriceUpdate {
  productId: string;
  costPriceCents: number;
  salePriceCents: number;
}

export interface StockAdjustmentWrite {
  productId: string;
  newStock: number;
  adjustment: Transaction;
}

export interface ITransactionRepository {
  save(transaction: Transaction, correction?: CorrectionInput): Promise<string>;
  getById(id: string): Promise<Transaction | null>;
  getAll(): Promise<Transaction[]>;
  /** Leitura do cache local (0 leituras de servidor); vazia se o cache ainda não sincronizou. */
  getAllFromCache(): Promise<Transaction[]>;
  /** Transações do período civil [startCivil, endCivil], mais recentes primeiro. */
  getByPeriod(startCivil: string, endCivil: string): Promise<Transaction[]>;
  /** Só transações fiado (credit_sale/credit_service) — base das operações de fiado. */
  getCreditTransactions(): Promise<Transaction[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (transactions: Transaction[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  update(transaction: Transaction, correction?: CorrectionInput): Promise<void>;
  delete(id: string, correction?: CorrectionInput): Promise<void>;
  /**
   * Exclui sem a trava de fiado pago — só para o reset do sistema, que
   * apaga pagamentos e cobranças junto (com backup e senha antes).
   */
  deleteForReset(id: string): Promise<void>;
  markAsPaid(
    id: string,
    paymentMethod?: PaymentMethod,
    correction?: CorrectionInput
  ): Promise<void>;
  /** Ajusta o vencimento de um fiado (editável por venda). */
  updateDueDate(
    id: string,
    dueDateCivil: string,
    correction?: CorrectionInput
  ): Promise<void>;
  /** Cria a transação e ajusta estoque/preços na mesma transação do Firestore. */
  createWithStock(
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[],
    correction?: CorrectionInput
  ): Promise<string>;
  /** Edita a transação e ajusta o estoque pelo delta, atomicamente. */
  updateWithStock(
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[],
    correction?: CorrectionInput
  ): Promise<void>;
  /** Exclui a transação revertendo o estoque, atomicamente. */
  deleteWithStock(id: string, correction?: CorrectionInput): Promise<void>;
  /** Ajuste manual de estoque + registro do ajuste, atomicamente. */
  saveStockAdjustments(
    writes: StockAdjustmentWrite[],
    correction?: CorrectionInput
  ): Promise<void>;
}
