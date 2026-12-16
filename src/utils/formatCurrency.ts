import { formatMoneyCents } from "../domain/money";

/**
 * Formata um valor em centavos inteiros como moeda pt-BR.
 * (Antes recebia reais em float; agora todo o sistema usa centavos.)
 */
export function formatCurrency(cents: number): string {
  return formatMoneyCents(cents);
}

export { formatMoneyCents };
