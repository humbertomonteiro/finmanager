// src/domain/services/pricing.ts
// Matemática de precificação do assistente (tudo em centavos inteiros).
//
// Método (ver pesquisa-precificacao-2026-12-18.md): o preço sai do
// markup divisor —
//   preço = (custo direto + tempo × valor da hora)
//           ÷ (1 − contas do mês% − taxa% − imposto% − lucro%)
// A margem (lucro) é a parte do preço de venda que sobra para a loja:
// margem de 30% significa que, de cada R$ 100 vendidos, R$ 30 ficam de
// lucro. Somar um percentual sobre o custo (markup) é outra conta e
// rende menos do que parece: +10% sobre o custo é só ~9,1% de margem.
//
// As contas fixas do mês (aluguel, energia, internet e o DAS do MEI,
// que é valor fixo e não percentual sobre a venda) entram como uma
// fatia do preço: contas do mês ÷ faturamento médio do mês.

export interface PricingInputs {
  /** Custo direto: compra do produto ou material do serviço (centavos). */
  directCostCents: number;
  /** Tempo de trabalho em minutos (serviços e pedidos). */
  laborMinutes?: number;
  /** Valor da hora de trabalho em centavos. */
  hourlyRateCents?: number;
  /** Fatia das contas do mês em % do preço (ver fixedCostsPercentage). */
  fixedCostsPercentage?: number;
  /** Margem desejada: % do preço de venda que sobra de lucro. */
  desiredMarginPercentage: number;
  /** Taxa da maquininha em % do preço (cenário cartão). */
  cardFeePercentage?: number;
  /** Imposto estimado em % do preço (MEI: o DAS fixo vai nas contas do mês). */
  taxPercentage?: number;
  /** Acréscimo do fiado em % (o mesmo já usado nas vendas fiadas). */
  creditMarkupPercentage?: number;
}

export interface PriceScenario {
  priceCents: number;
  /** Lucro depois de custo, tempo, contas do mês, taxa e imposto. */
  profitCents: number;
  /** Margem resultante: lucro ÷ preço, em %. */
  marginPercentage: number;
  fixedCents: number;
  feeCents: number;
  taxCents: number;
}

export interface PricingResult {
  directCostCents: number;
  laborCostCents: number;
  /** Custo direto + tempo: o que o preço precisa cobrir antes das fatias. */
  baseCostCents: number;
  fixedCostsPercentage: number;
  /** Preço sugerido para receber à vista (Pix/dinheiro). */
  pix: PriceScenario;
  /** Preço sugerido para receber no cartão (taxa embutida). */
  card: PriceScenario;
  /** Preço no fiado: preço à vista + acréscimo do fiado. */
  credit: PriceScenario;
  /** Preço mínimo (lucro zero): abaixo dele, prejuízo. */
  minimumPriceCents: number;
  /** true quando as fatias somadas passam de 95% do preço. */
  percentagesTooHigh: boolean;
}

function clampPercentage(value: number | undefined, max = 95): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), max);
}

function roundCents(value: number): number {
  return Math.round(value);
}

/**
 * Fatia das contas do mês: contas fixas ÷ faturamento médio.
 * Sem faturamento informado, a fatia é zero (o assistente avisa na tela).
 */
export function fixedCostsPercentage(
  monthlyFixedCostsCents: number,
  averageMonthlyRevenueCents: number
): number {
  if (monthlyFixedCostsCents <= 0 || averageMonthlyRevenueCents <= 0) return 0;
  return clampPercentage(
    (monthlyFixedCostsCents / averageMonthlyRevenueCents) * 100,
    60
  );
}

/**
 * Preço para atingir a margem desejada sobre o preço de venda
 * (markup divisor): preço = base ÷ (1 − margem − contas − taxa − imposto).
 * Arredonda para cima no centavo para a margem não ficar abaixo do alvo.
 */
export function priceForMargin(
  baseCostCents: number,
  percentages: { margin: number; fixed?: number; fee?: number; tax?: number }
): number {
  const margin = clampPercentage(percentages.margin);
  const fixed = clampPercentage(percentages.fixed, 60);
  const fee = clampPercentage(percentages.fee);
  const tax = clampPercentage(percentages.tax);
  const divisor = 1 - (margin + fixed + fee + tax) / 100;
  if (baseCostCents <= 0 || divisor <= 0.05) return 0;
  return Math.ceil(baseCostCents / divisor);
}

/** Margem sobre o preço de venda, em % (pode ser negativa). */
export function marginOnPrice(priceCents: number, totalCostCents: number): number {
  if (priceCents <= 0) return 0;
  return ((priceCents - totalCostCents) / priceCents) * 100;
}

/** Acréscimo sobre o custo (markup), em % — só para comparação. */
export function markupOnCost(priceCents: number, costCents: number): number {
  if (costCents <= 0) return 0;
  return ((priceCents - costCents) / costCents) * 100;
}

export function laborCostCents(minutes: number, hourlyRateCents: number): number {
  if (minutes <= 0 || hourlyRateCents <= 0) return 0;
  return roundCents((hourlyRateCents * minutes) / 60);
}

function scenario(
  priceCents: number,
  baseCostCents: number,
  percentages: { fixed: number; fee: number; tax: number }
): PriceScenario {
  const fixedCents = roundCents((priceCents * percentages.fixed) / 100);
  const feeCents = roundCents((priceCents * percentages.fee) / 100);
  const taxCents = roundCents((priceCents * percentages.tax) / 100);
  const profitCents = priceCents - baseCostCents - fixedCents - feeCents - taxCents;
  return {
    priceCents,
    profitCents,
    marginPercentage: marginOnPrice(
      priceCents,
      baseCostCents + fixedCents + feeCents + taxCents
    ),
    fixedCents,
    feeCents,
    taxCents,
  };
}

/** Calcula o preço sugerido e os cenários Pix × cartão × fiado. */
export function calculatePricing(input: PricingInputs): PricingResult {
  const directCostCents = Math.max(0, Math.round(input.directCostCents || 0));
  const labor = laborCostCents(input.laborMinutes ?? 0, input.hourlyRateCents ?? 0);
  const baseCostCents = directCostCents + labor;

  const margin = clampPercentage(input.desiredMarginPercentage);
  const fixed = clampPercentage(input.fixedCostsPercentage, 60);
  const fee = clampPercentage(input.cardFeePercentage);
  const tax = clampPercentage(input.taxPercentage);
  const creditMarkup = clampPercentage(input.creditMarkupPercentage, 100);

  const pixPrice = priceForMargin(baseCostCents, { margin, fixed, tax });
  const cardPrice = priceForMargin(baseCostCents, { margin, fixed, fee, tax });
  const creditPrice = roundCents(pixPrice * (1 + creditMarkup / 100));
  const minimumPriceCents = priceForMargin(baseCostCents, {
    margin: 0,
    fixed,
    tax,
  });

  return {
    directCostCents,
    laborCostCents: labor,
    baseCostCents,
    fixedCostsPercentage: fixed,
    pix: scenario(pixPrice, baseCostCents, { fixed, fee: 0, tax }),
    card: scenario(cardPrice, baseCostCents, { fixed, fee, tax }),
    credit: scenario(creditPrice, baseCostCents, { fixed, fee: 0, tax }),
    minimumPriceCents,
    percentagesTooHigh: margin + fixed + fee + tax > 95,
  };
}

/** Lucro e margem de um preço já definido (ex.: preço digitado). */
export function evaluatePrice(
  priceCents: number,
  baseCostCents: number,
  options?: { fixedPercentage?: number; feePercentage?: number; taxPercentage?: number }
): PriceScenario {
  return scenario(
    Math.max(0, Math.round(priceCents || 0)),
    Math.max(0, Math.round(baseCostCents || 0)),
    {
      fixed: clampPercentage(options?.fixedPercentage, 60),
      fee: clampPercentage(options?.feePercentage),
      tax: clampPercentage(options?.taxPercentage),
    }
  );
}

export type MarginHealth = "boa" | "apertada" | "sem-lucro";

export interface MarginAssessment {
  health: MarginHealth;
  profitCents: number;
  /** Margem sobre o preço de venda, em %. */
  marginPercentage: number;
  /** Preço que atingiria a margem desejada (0 quando não dá para calcular). */
  suggestedPriceCents: number;
}

/**
 * Classifica a margem de um produto cadastrado (custo × preço):
 * boa = atinge a margem desejada; apertada = lucra, mas abaixo dela;
 * sem-lucro = preço igual ou abaixo do custo.
 */
export function assessMargin(
  costCents: number,
  priceCents: number,
  desiredMarginPercentage: number,
  options?: { fixedPercentage?: number; taxPercentage?: number }
): MarginAssessment {
  const fixed = clampPercentage(options?.fixedPercentage, 60);
  const tax = clampPercentage(options?.taxPercentage);
  const evaluated = evaluatePrice(priceCents, costCents, {
    fixedPercentage: fixed,
    taxPercentage: tax,
  });
  const desired = clampPercentage(desiredMarginPercentage);
  const health: MarginHealth =
    evaluated.profitCents <= 0
      ? "sem-lucro"
      : evaluated.marginPercentage >= desired
        ? "boa"
        : "apertada";
  return {
    health,
    profitCents: evaluated.profitCents,
    marginPercentage: evaluated.marginPercentage,
    suggestedPriceCents: priceForMargin(costCents, { margin: desired, fixed, tax }),
  };
}

/** Ordena produtos do pior para o melhor (menor margem primeiro). */
export function compareMarginWorstFirst(
  a: { costPriceCents: number; salePriceCents: number },
  b: { costPriceCents: number; salePriceCents: number }
): number {
  const ma = marginOnPrice(a.salePriceCents, a.costPriceCents);
  const mb = marginOnPrice(b.salePriceCents, b.costPriceCents);
  if (ma !== mb) return ma - mb;
  return a.salePriceCents - a.costPriceCents - (b.salePriceCents - b.costPriceCents);
}
