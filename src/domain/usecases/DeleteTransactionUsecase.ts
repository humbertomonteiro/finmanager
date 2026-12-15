import type { ITransactionRepository } from "../interfaces/TransactionRepositoryInterface";
import { Transaction } from "../entities/Transaction";

export class DeleteTransactionUsecase {
  constructor(private readonly transactionRepository: ITransactionRepository) {}

  async execute(transaction: Transaction): Promise<void> {
    if (!transaction.id) throw new Error("Transação sem identificação.");
    if (transaction.affectsStock) {
      // Reversão de estoque e exclusão na mesma transação do Firestore:
      // ou os dois acontecem, ou nenhum.
      await this.transactionRepository.deleteWithStock(transaction.id);
      return;
    }
    await this.transactionRepository.delete(transaction.id);
  }
}
