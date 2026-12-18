/**
 * Formatação numérica pt-BR para contagens e percentuais.
 * Dinheiro continua em `formatCurrency` (centavos inteiros).
 */

const countFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

/** Contagem com separador de milhar: 1391 → "1.391". */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return countFormatter.format(Math.trunc(value));
}

/**
 * Percentual com vírgula decimal: 166.7 → "166,7%".
 * Negativos usam o sinal de menos tipográfico (U+2212).
 */
export function formatPercent(value: number, fractionDigits = 1): string {
  if (!Number.isFinite(value)) return "0,0%";
  const formatted = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
  return `${formatted.replace("-", "−")}%`;
}

/**
 * Valor monetário curto para eixos de gráfico: 123456 → "R$ 1.235".
 * Sem centavos quando o valor é grande; com centavos quando é pequeno.
 */
export function formatCurrencyShort(cents: number): string {
  if (!Number.isFinite(cents) || cents === 0) return "R$ 0";
  const reais = Math.trunc(cents) / 100;
  const digits = Math.abs(reais) >= 100 ? 0 : 2;
  const formatted = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(reais));
  return `${cents < 0 ? "− " : ""}R$ ${formatted}`;
}
