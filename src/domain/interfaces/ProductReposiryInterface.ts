import { Product } from "../entities/Product";

export interface IProductRepository {
  save(product: Product): Promise<string>;
  getById(id: string): Promise<Product | null>;
  getAll(): Promise<Product[]>;
  /** Leitura do cache local (0 leituras de servidor); vazia se o cache ainda não sincronizou. */
  getAllFromCache(): Promise<Product[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (products: Product[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  update(product: Product): Promise<void>;
  updatePricesOnly(
    id: string,
    costPriceCents: number,
    salePriceCents: number
  ): Promise<void>;
  delete(id: string): Promise<void>;
}
