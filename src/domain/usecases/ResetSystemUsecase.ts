// domain/usecases/ResetSystemUsecase.ts
import { ProductRepository } from "../../infrastructure/repositories/FirebaseProductRepository";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { CustomerRepository } from "../../infrastructure/repositories/FirebaseCustomerRepository";
import { CategoryRepository } from "../../infrastructure/repositories/FirebaseCategoryRepository";

export type ResetType =
  | "full" // Apaga tudo (produtos + transações + clientes + categorias)
  | "transactions" // Apaga transações e zera o estoque
  | "transactions_keep_stock" // Apaga transações mas mantém stock atual
  | "products"; // Apaga apenas produtos

export class ResetSystemUsecase {
  constructor(
    private readonly productRepository: ProductRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly customerRepository?: CustomerRepository,
    private readonly categoryRepository?: CategoryRepository
  ) {}

  async execute(resetType: ResetType): Promise<void> {
    try {
      switch (resetType) {
        case "full":
          await this.fullReset();
          break;
        case "transactions":
          await this.resetTransactionsAndStock();
          break;
        case "transactions_keep_stock":
          await this.resetTransactionsOnly();
          break;
        case "products":
          await this.resetProductsOnly();
          break;
        default:
          throw new Error("Invalid reset type");
      }
    } catch (error) {
      throw new Error(
        `Error resetting system: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  // Reset completo: apaga produtos, transações, clientes e categorias da conta
  private async fullReset(): Promise<void> {
    const products = await this.productRepository.getAll();
    const transactions = await this.transactionRepository.getAll();
    const customers = this.customerRepository
      ? await this.customerRepository.getAll()
      : [];
    const categories = this.categoryRepository
      ? await this.categoryRepository.getAll()
      : [];

    // Apagar todas as transações
    for (const transaction of transactions) {
      if (transaction.id) {
        await this.transactionRepository.delete(transaction.id);
      }
    }

    // Apagar todos os produtos
    for (const product of products) {
      if (product.id) {
        await this.productRepository.delete(product.id);
      }
    }

    for (const customer of customers) {
      if (customer.id && this.customerRepository) {
        await this.customerRepository.delete(customer.id);
      }
    }

    for (const category of categories) {
      if (category.id && this.categoryRepository) {
        await this.categoryRepository.delete(category.id);
      }
    }
  }

  // Apaga transações e zera stocks
  private async resetTransactionsAndStock(): Promise<void> {
    const products = await this.productRepository.getAll();
    const transactions = await this.transactionRepository.getAll();

    // Apagar todas as transações
    for (const transaction of transactions) {
      if (transaction.id) {
        await this.transactionRepository.delete(transaction.id);
      }
    }

    // Zerar o estoque de todos os produtos
    for (const product of products) {
      product.setStock(0);
      await this.productRepository.update(product);
    }
  }

  // Apaga apenas produtos, mantém transações
  private async resetProductsOnly(): Promise<void> {
    const products = await this.productRepository.getAll();
    for (const product of products) {
      if (product.id) {
        await this.productRepository.delete(product.id);
      }
    }
  }

  // Apaga apenas transações, mantém produtos com stock atual
  private async resetTransactionsOnly(): Promise<void> {
    const transactions = await this.transactionRepository.getAll();

    // Apagar todas as transações
    for (const transaction of transactions) {
      if (transaction.id) {
        await this.transactionRepository.delete(transaction.id);
      }
    }
  }
}
