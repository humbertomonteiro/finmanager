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
