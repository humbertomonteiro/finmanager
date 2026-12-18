/**
 * Prévia compacta de itens para listas e títulos.
 *
 * Transações com muitos itens não podem despejar a lista inteira na linha:
 * a prévia mostra o primeiro item (quantidade × nome) e resume o resto.
 * O detalhe completo fica a um toque, na tela de detalhes.
 */

import { formatCount } from "./formatNumber";

export interface PreviewItem {
  name: string;
  quantity: number;
}

/** Acima deste número de itens, listas de detalhe começam recolhidas. */
export const ITEMS_COLLAPSE_LIMIT = 5;

function formatItem(item: PreviewItem): string {
  return `${formatCount(item.quantity)}× ${item.name}`;
}

/**
 * Rótulo curto dos itens:
 * - 0 itens: ""
 * - 1 item: "2× Caderno"
 * - 2 itens: "2× Caderno, 1× Lápis"
 * - 3+ itens: "2× Caderno e mais 4 itens"
 */
export function itemsPreviewLabel(items: PreviewItem[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return formatItem(items[0]);
  if (items.length === 2) return `${formatItem(items[0])}, ${formatItem(items[1])}`;
  const rest = items.length - 1;
  return `${formatItem(items[0])} e mais ${formatCount(rest)} ${
    rest === 1 ? "item" : "itens"
  }`;
}

/** Contagem de itens no singular/plural: "1 item", "8 itens". */
export function itemsCountLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "item" : "itens"}`;
}
