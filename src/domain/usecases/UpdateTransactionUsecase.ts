import type {
  ITransactionRepository,
  ProductPriceUpdate,
} from "../interfaces/TransactionRepositoryInterface";
import { Transaction, mergeTransactionEdit } from "../entities/Transaction";
import type { CorrectionInput } from "../services/cashClosing";

/**
 * Edição de transação sem corromper o registro:
 * - a data vem do campo de data explícito (a edição não "move" o
 *   lançamento para hoje);
 * - fiado pago continua pago (isPaid/paidAt preservados);
 * - itens alterados ajustam o estoque pelo delta, atomicamente;
 * - fiado editado recalcula o acréscimo sobre a nova base, uma vez só,
 *   e o valor gravado é o total exibido na tela.
 */
export class UpdateTransactionUsecase {
  constructor(private readonly transactionRepository: ITransactionRepository) {}

  async execute(
    edited: Transaction,
    priceUpdates: ProductPriceUpdate[] = [],
    correction?: CorrectionInput
  ): Promise<void> {
    if (!edited.id) throw new Error("Transação sem identificação.");
    const original = await this.transactionRepository.getById(edited.id);
    if (!original) throw new Error("Transação não encontrada.");

    const merged = mergeTransactionEdit(original, edited);
    if (merged.isCredit && merged.markupApplied) {
      merged.applyCreditMarkup(merged.markupPercentage);
    }

    if (merged.affectsStock) {
      await this.transactionRepository.updateWithStock(
        merged,
        priceUpdates,
        correction
      );
      return;
    }
    await this.transactionRepository.update(merged, correction);
  }
}
