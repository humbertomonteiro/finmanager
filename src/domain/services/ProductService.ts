import { Product } from "../entities/Product";
import type { IProductRepository } from "../interfaces/ProductReposiryInterface";

export class ProductService {
  constructor(private readonly productRepository: IProductRepository) {}

  async save(product: Product) {
    return this.productRepository.save(product);
  }

  async getId(id: string): Promise<Product> {
    const product = await this.productRepository.getById(id);
    if (!product) {
      throw new Error("Produto não encontrado.");
    }
    return product;
  }

  async getAll(): Promise<Product[]> {
    return this.productRepository.getAll();
  }

  async update(product: Product) {
    await this.productRepository.update(product);
  }

  async updatePricesOnly(
    id: string,
    costPriceCents: number,
    salePriceCents: number
  ): Promise<void> {
    await this.productRepository.updatePricesOnly(id, costPriceCents, salePriceCents);
  }

  async delete(id: string) {
    await this.productRepository.delete(id);
  }
}
