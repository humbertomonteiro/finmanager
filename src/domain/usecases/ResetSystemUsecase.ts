// domain/usecases/ResetSystemUsecase.ts
import { ProductRepository } from "../../infrastructure/repositories/FirebaseProductRepository";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { CustomerRepository } from "../../infrastructure/repositories/FirebaseCustomerRepository";
import { CategoryRepository } from "../../infrastructure/repositories/FirebaseCategoryRepository";
import type { ICreditPaymentRepository } from "../interfaces/CreditPaymentRepositoryInterface";
import type { IFiadoChargeRepository } from "../interfaces/FiadoChargeRepositoryInterface";
import type { IOrderRepository } from "../interfaces/OrderRepositoryInterface";
import type { ISettingsRepository } from "../interfaces/SettingsRepositoryInterface";
import type { ICashClosingRepository } from "../interfaces/CashClosingRepositoryInterface";

export type ResetType =
  | "full" // Apaga tudo (produtos + transações + clientes + categorias + fiado + configurações)
  | "transactions" // Apaga transações e zera o estoque
  | "transactions_keep_stock" // Apaga transações mas mantém stock atual
  | "products"; // Apaga apenas produtos

export class ResetSystemUsecase {
  constructor(
    private readonly productRepository: ProductRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly customerRepository?: CustomerRepository,
    private readonly categoryRepository?: CategoryRepository,
    private readonly creditPaymentRepository?: ICreditPaymentRepository,
    private readonly fiadoChargeRepository?: IFiadoChargeRepository,
    private readonly settingsRepository?: ISettingsRepository,
    private readonly orderRepository?: IOrderRepository,
    private readonly cashClosingRepository?: ICashClosingRepository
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

  /**
   * Apaga pagamentos e cobranças de fiado, pedidos e pagamentos de
   * pedidos, e depois as transações. Pedidos são registros financeiros
   * como as transações: os resets de transações os apagam junto para o
   * caixa não ficar com recebimentos órfãos. Usa deleteForReset porque
   * a exclusão comum bloqueia fiado com pagamento registrado (proteção
   * do dia a dia); no reset, tudo sai junto, depois de backup e senha.
   */
  private async deleteAllTransactions(): Promise<void> {
    // Fechamentos e a trava saem primeiro: sem a trava, as exclusões
    // dos lançamentos de dias fechados passam (o reset já exige backup
    // e senha antes de chegar aqui).
    await this.cashClosingRepository?.deleteAllForOwner();
    await this.creditPaymentRepository?.deleteAllForOwner();
    await this.fiadoChargeRepository?.deleteAllForOwner();
    await this.orderRepository?.deleteAllForOwner();
    const transactions = await this.transactionRepository.getAll();
    for (const transaction of transactions) {
      if (transaction.id) {
        await this.transactionRepository.deleteForReset(transaction.id);
      }
    }
  }

  // Reset completo: apaga produtos, transações, clientes, categorias,
  // fiado e configurações da conta
  private async fullReset(): Promise<void> {
    const products = await this.productRepository.getAll();
    const customers = this.customerRepository
      ? await this.customerRepository.getAll()
      : [];
    const categories = this.categoryRepository
      ? await this.categoryRepository.getAll()
      : [];

    await this.deleteAllTransactions();
    await this.settingsRepository?.deleteForOwner();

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

    await this.deleteAllTransactions();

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
    await this.deleteAllTransactions();
  }
}
