// src/domain/services/productSearch.ts
// Busca de produtos para os formulários de registro: insensível a acentos
// e maiúsculas, por nome, código ou fornecedor, com produtos recentes
// primeiro quando o campo está vazio. Espelha customerSearch.
import type { Product } from "../entities/Product";
import { normalizeNameKey } from "./fiado";

function nameScore(product: Product, queryKey: string): number | null {
  const nameKey = normalizeNameKey(product.name);
  if (nameKey.startsWith(queryKey)) return 0;
  if (nameKey.split(" ").some((word) => word.startsWith(queryKey))) return 1;
  if (nameKey.includes(queryKey)) return 2;
  return null;
}

export interface ProductSearchOptions {
  /** IDs de produtos usados recentemente, do mais recente para o mais antigo. */
  recentIds?: string[];
  limit?: number;
}

/**
 * Sem termo: produtos recentes primeiro (na ordem de `recentIds`), depois
 * os demais em ordem alfabética. Com termo: nome (início > palavra >
 * contém), depois código e fornecedor; empate por recência e alfabeto.
 */
export function searchProducts(
  products: Product[],
  query: string,
  options: ProductSearchOptions = {}
): Product[] {
  const limit = options.limit ?? 8;
  const recentRank = new Map(
    (options.recentIds ?? []).map((id, index) => [id, index])
  );
  const rankOf = (product: Product) =>
    product.id !== undefined && recentRank.has(product.id)
      ? recentRank.get(product.id)!
      : Number.MAX_SAFE_INTEGER;
  const byRecencyThenName = (a: Product, b: Product) => {
    const rankDiff = rankOf(a) - rankOf(b);
    if (rankDiff !== 0) return rankDiff;
    return normalizeNameKey(a.name).localeCompare(normalizeNameKey(b.name));
  };

  const queryKey = normalizeNameKey(query);
  const queryDigits = query.replace(/\D/g, "");

  if (!queryKey) {
    return [...products].sort(byRecencyThenName).slice(0, limit);
  }

  const scored: { product: Product; score: number }[] = [];
  for (const product of products) {
    const byName = nameScore(product, queryKey);
    if (byName !== null) {
      scored.push({ product, score: byName });
      continue;
    }
    if (queryDigits && String(product.code).includes(queryDigits)) {
      scored.push({ product, score: 3 });
      continue;
    }
    if (
      product.supplier &&
      normalizeNameKey(product.supplier).includes(queryKey)
    ) {
      scored.push({ product, score: 4 });
    }
  }

  return scored
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return byRecencyThenName(a.product, b.product);
    })
    .slice(0, limit)
    .map((entry) => entry.product);
}

/** Produto já cadastrado com o mesmo nome (ignorando acentos/caixa)? */
export function findProductByName(
  products: Product[],
  name: string
): Product | undefined {
  const key = normalizeNameKey(name);
  if (!key) return undefined;
  return products.find((p) => normalizeNameKey(p.name) === key);
}

export interface RecentProductSource {
  productIds: string[];
  /** Data civil (AAAA-MM-DD) usada para ordenar a recência. */
  dateKey: string;
}

/**
 * IDs de produtos ordenados pelo uso mais recente (itens das últimas
 * transações), do mais recente para o mais antigo, sem repetir.
 */
export function rankRecentProductIds(
  sources: RecentProductSource[],
  limit = 8
): string[] {
  const latestByProduct = new Map<string, string>();
  for (const source of sources) {
    for (const productId of source.productIds) {
      if (!productId) continue;
      const current = latestByProduct.get(productId);
      if (!current || source.dateKey > current) {
        latestByProduct.set(productId, source.dateKey);
      }
    }
  }
  return [...latestByProduct.entries()]
    .sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0))
    .slice(0, limit)
    .map(([id]) => id);
}
