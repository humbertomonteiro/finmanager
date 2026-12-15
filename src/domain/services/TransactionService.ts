import { Transaction } from "../entities/Transaction";
import type { ITransactionRepository } from "../interfaces/TransactionRepositoryInterface";

export class TransactionService {
  constructor(private readonly transactionRepository: ITransactionRepository) {}

  async getId(id: string): Promise<Transaction> {
    const transaction = await this.transactionRepository.getById(id);
    if (!transaction) {
      throw new Error("Transação não encontrada.");
    }
    return transaction;
  }

  async getAll(): Promise<Transaction[]> {
    return this.transactionRepository.getAll();
  }
}
