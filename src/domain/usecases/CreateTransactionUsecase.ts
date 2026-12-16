import type {
  ITransactionRepository,
  ProductPriceUpdate,
} from "../interfaces/TransactionRepositoryInterface";
import { Transaction, TRANSACTION_TYPES } from "../entities/Transaction";
import type { CorrectionInput } from "../services/cashClosing";

export class CreateTransactionUsecase {
  constructor(private readonly transactionRepository: ITransactionRepository) {}

  async execute(
    transaction: Transaction,
    priceUpdates: ProductPriceUpdate[] = [],
    correction?: CorrectionInput
  ): Promise<string> {
    if (!TRANSACTION_TYPES.includes(transaction.type)) {
      throw new Error("Tipo de transação inválido.");
    }

    // Acréscimo de fiado: aplicado uma única vez sobre a base
    // (subtotal − desconto), para venda e serviço fiado novos, com o
    // percentual vigente no lançamento. A entidade já deriva o total;
    // esta chamada é a trava explícita e idempotente.
    if (transaction.isCredit && transaction.markupApplied) {
      transaction.applyCreditMarkup(transaction.markupPercentage);
    }

    if (transaction.affectsStock) {
      // Venda, fiado e compra: estoque (e preços da compra) mudam na
      // mesma transação do Firestore que grava o lançamento.
      return this.transactionRepository.createWithStock(
        transaction,
        priceUpdates,
        correction
      );
    }

    return this.transactionRepository.save(transaction, correction);
  }
}
