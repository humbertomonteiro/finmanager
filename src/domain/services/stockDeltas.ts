import type { Transaction, TransactionItem } from "../entities/Transaction";

/**
 * Cálculo de deltas de estoque para operações atômicas.
 *
 * O delta é a quantidade a SOMAR ao estoque atual do produto:
 * - venda nova: delta negativo (baixa);
 * - edição de venda aumentando a quantidade: delta negativo parcial;
 * - edição reduzindo a quantidade: delta positivo (devolve);
 * - exclusão de venda: delta positivo (devolve tudo);
 * - compra: o inverso (entrada de estoque).
 */

export function aggregateItemQuantities(
  items: TransactionItem[]
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of items) {
    totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.quantity);
  }
  return totals;
}

export function computeStockDeltas(
  type: Transaction["type"],
  originalItems: TransactionItem[],
  nextItems: TransactionItem[]
): Map<string, number> {
  const deltas = new Map<string, number>();
  if (type !== "sale" && type !== "credit_sale" && type !== "purchase") {
    return deltas;
  }
  const original = aggregateItemQuantities(originalItems);
  const next = aggregateItemQuantities(nextItems);
  const productIds = new Set([...original.keys(), ...next.keys()]);
  for (const productId of productIds) {
    const before = original.get(productId) ?? 0;
    const after = next.get(productId) ?? 0;
    const delta = type === "purchase" ? after - before : before - after;
    if (delta !== 0) deltas.set(productId, delta);
  }
  return deltas;
}

export function applyStockDelta(
  currentStock: number,
  delta: number,
  productName: string
): number {
  const next = currentStock + delta;
  if (next < 0) {
    throw new Error(
      `Estoque insuficiente para "${productName}": disponível ${currentStock}, necessário ${-delta}.`
    );
  }
  return next;
}

/**
 * Garante o snapshot de custo dos itens de venda: itens que já existiam
 * na transação original mantêm o custo da época; itens novos usam o
 * custo atual do produto (lido dentro da transação do Firestore).
 */
export function withCostSnapshots(
  items: TransactionItem[],
  originalItems: TransactionItem[],
  currentCostByProductId: Map<string, number>
): TransactionItem[] {
  const originalCost = new Map<string, number>();
  for (const item of originalItems) {
    if (item.unitCostCents !== undefined && !originalCost.has(item.productId)) {
      originalCost.set(item.productId, item.unitCostCents);
    }
  }
  return items.map((item) => {
    if (item.unitCostCents !== undefined) return { ...item };
    const preserved = originalCost.get(item.productId);
    if (preserved !== undefined) return { ...item, unitCostCents: preserved };
    const current = currentCostByProductId.get(item.productId);
    return current !== undefined ? { ...item, unitCostCents: current } : { ...item };
  });
}
