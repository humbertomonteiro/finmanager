// domain/usecases/AdjustStockUsecase.ts
import type { IProductRepository } from "../interfaces/ProductReposiryInterface";
import type {
  ITransactionRepository,
  StockAdjustmentWrite,
} from "../interfaces/TransactionRepositoryInterface";
import { Transaction } from "../entities/Transaction";
import type { CorrectionInput } from "../services/cashClosing";

export interface StockAdjustment {
  productId: string;
  newStock: number;
  reason?: string;
}

export class AdjustStockUsecase {
  constructor(
    private readonly productRepository: IProductRepository,
    private readonly transactionRepository: ITransactionRepository
  ) {}

  async execute(
    adjustment: StockAdjustment,
    correction?: CorrectionInput
  ): Promise<void> {
    await this.executeBatch([adjustment], correction);
  }

  /** Ajustes em lote: todos os produtos e registros numa transação só. */
  async executeBatch(
    adjustments: StockAdjustment[],
    correction?: CorrectionInput
  ): Promise<void> {
    const writes: StockAdjustmentWrite[] = [];
    for (const adjustment of adjustments) {
      if (!Number.isSafeInteger(adjustment.newStock) || adjustment.newStock < 0) {
        throw new Error("O estoque não pode ser negativo.");
      }
      const product = await this.productRepository.getById(adjustment.productId);
      if (!product) throw new Error("Produto não encontrado para ajuste.");
      const oldStock = product.stock || 0;
      if (oldStock === adjustment.newStock) continue;
      writes.push({
        productId: adjustment.productId,
        newStock: adjustment.newStock,
        adjustment: new Transaction({
          type: "adjustment",
          description: `Ajuste de estoque: ${product.name}. ${
            adjustment.reason ? `Motivo: ${adjustment.reason}` : ""
          }. Estoque anterior: ${oldStock}, Novo estoque: ${adjustment.newStock}`,
          valueCents: 0,
          baseValueCents: 0,
          items: [
            {
              productId: product.id!,
              name: product.name,
              quantity: adjustment.newStock - oldStock,
              unitPriceCents: 0,
            },
          ],
          discountCents: 0,
          paymentMethod: "outro",
        }),
      });
    }
    await this.transactionRepository.saveStockAdjustments(writes, correction);
  }
}
