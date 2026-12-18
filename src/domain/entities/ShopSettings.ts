import { CREDIT_MARKUP_PERCENTAGE } from "./Transaction";
import { isMoneyPlace, type MoneyPlace } from "./MoneyTransfer";

/**
 * Regra de lugar para lançamentos futuros: quando um lançamento novo
 * sem forma conhecida traz a palavra-chave na descrição, ele já nasce
 * classificado no lugar da regra.
 */
export interface PlaceRule {
  keyword: string;
  place: MoneyPlace;
}

export const MAX_PLACE_RULES = 50;
export const MAX_PLACE_RULE_KEYWORD_LENGTH = 60;

/** Normaliza regras vindas de qualquer fonte (Firestore, backup, tela). */
export function normalizePlaceRules(input: unknown): PlaceRule[] {
  if (!Array.isArray(input)) return [];
  const rules: PlaceRule[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const keyword =
      typeof record.keyword === "string" ? record.keyword.trim() : "";
    if (!keyword || keyword.length > MAX_PLACE_RULE_KEYWORD_LENGTH) continue;
    if (!isMoneyPlace(record.place)) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push({ keyword, place: record.place });
    if (rules.length >= MAX_PLACE_RULES) break;
  }
  return rules;
}

export interface ShopSettings {
  userId?: string;
  shopName: string;
  pixKey: string;
  /** Acréscimo do fiado em %, aplicado a lançamentos novos. */
  creditMarkupPercentage: number;
  gentleTemplate: string;
  overdueTemplate: string;
  /** Mensagem "pedido pronto" da gráfica ({nome} {pedido} {saldo} {pix}). */
  orderReadyTemplate: string;
  /** Margem desejada do assistente de precificação (% do preço de venda). */
  desiredMarginPercentage: number;
  /** Valor da hora de trabalho em centavos (serviços e pedidos). */
  hourlyRateCents: number;
  /** Custos fixos do mês em centavos (aluguel, energia, DAS…). */
  monthlyFixedCostsCents: number;
  /** Faturamento médio do mês em centavos (rateia os custos fixos). */
  averageMonthlyRevenueCents: number;
  /** Taxa da maquininha em % do preço (cenário cartão). */
  cardFeePercentage: number;
  /** Dias para o cartão cair na conta (D+1 padrão). */
  cardSettlementDays: number;
  /** Imposto estimado em % do preço (MEI: o DAS fixo vai nos custos fixos). */
  taxPercentage: number;
  /** Regras de lugar para lançamentos futuros (palavra-chave → lugar). */
  placeRules: PlaceRule[];
  updatedAt?: Date;
}

export const DEFAULT_GENTLE_TEMPLATE =
  "Olá, {nome}! Passando para lembrar do seu fiado aqui na loja:\n{itens}\nTotal: {total}\nVencimento: {vencimento}\n{pix}\nQualquer dúvida, me chama por aqui. Obrigado!";

export const DEFAULT_OVERDUE_TEMPLATE =
  "Olá, {nome}! Seu fiado aqui na loja venceu em {vencimento} e continua em aberto:\n{itens}\nTotal: {total}\n{pix}\nConsegue acertar hoje? Se já pagou, me avisa por aqui. Obrigado!";

export const DEFAULT_ORDER_READY_TEMPLATE =
  "Olá, {nome}! Seu pedido ({pedido}) ficou pronto para retirada aqui na loja.\n{saldo}\n{pix}\nQualquer dúvida, me chama por aqui. Obrigado!";

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shopName: "",
  pixKey: "",
  creditMarkupPercentage: CREDIT_MARKUP_PERCENTAGE,
  gentleTemplate: DEFAULT_GENTLE_TEMPLATE,
  overdueTemplate: DEFAULT_OVERDUE_TEMPLATE,
  orderReadyTemplate: DEFAULT_ORDER_READY_TEMPLATE,
  desiredMarginPercentage: 30,
  hourlyRateCents: 0,
  monthlyFixedCostsCents: 0,
  averageMonthlyRevenueCents: 0,
  cardFeePercentage: 0,
  cardSettlementDays: 1,
  taxPercentage: 0,
  placeRules: [],
};

function normalizePercentage(
  value: number | undefined,
  fallback: number,
  max: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, 0), max);
}

function normalizeCents(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), 0), 9_999_999_999);
}


export function normalizeShopSettings(
  input: Partial<ShopSettings> | null | undefined,
  userId?: string
): ShopSettings {
  const percentage =
    typeof input?.creditMarkupPercentage === "number" &&
    Number.isFinite(input.creditMarkupPercentage)
      ? input.creditMarkupPercentage
      : DEFAULT_SHOP_SETTINGS.creditMarkupPercentage;
  return {
    userId,
    shopName: typeof input?.shopName === "string" ? input.shopName.trim() : "",
    pixKey: typeof input?.pixKey === "string" ? input.pixKey.trim() : "",
    creditMarkupPercentage: Math.min(Math.max(percentage, 0), 100),
    gentleTemplate:
      typeof input?.gentleTemplate === "string" && input.gentleTemplate.trim()
        ? input.gentleTemplate
        : DEFAULT_GENTLE_TEMPLATE,
    overdueTemplate:
      typeof input?.overdueTemplate === "string" && input.overdueTemplate.trim()
        ? input.overdueTemplate
        : DEFAULT_OVERDUE_TEMPLATE,
    orderReadyTemplate:
      typeof input?.orderReadyTemplate === "string" &&
      input.orderReadyTemplate.trim()
        ? input.orderReadyTemplate
        : DEFAULT_ORDER_READY_TEMPLATE,
    desiredMarginPercentage: normalizePercentage(
      input?.desiredMarginPercentage,
      DEFAULT_SHOP_SETTINGS.desiredMarginPercentage,
      95
    ),
    hourlyRateCents: normalizeCents(
      input?.hourlyRateCents,
      DEFAULT_SHOP_SETTINGS.hourlyRateCents
    ),
    monthlyFixedCostsCents: normalizeCents(
      input?.monthlyFixedCostsCents,
      DEFAULT_SHOP_SETTINGS.monthlyFixedCostsCents
    ),
    averageMonthlyRevenueCents: normalizeCents(
      input?.averageMonthlyRevenueCents,
      DEFAULT_SHOP_SETTINGS.averageMonthlyRevenueCents
    ),
    cardFeePercentage: normalizePercentage(
      input?.cardFeePercentage,
      DEFAULT_SHOP_SETTINGS.cardFeePercentage,
      30
    ),
    cardSettlementDays:
      typeof input?.cardSettlementDays === "number" &&
      Number.isFinite(input.cardSettlementDays)
        ? Math.min(Math.max(Math.round(input.cardSettlementDays), 0), 30)
        : DEFAULT_SHOP_SETTINGS.cardSettlementDays,
    taxPercentage: normalizePercentage(
      input?.taxPercentage,
      DEFAULT_SHOP_SETTINGS.taxPercentage,
      60
    ),
    placeRules: normalizePlaceRules(input?.placeRules),
    updatedAt: input?.updatedAt,
  };
}

export function validateShopSettings(settings: ShopSettings): void {
  if (settings.shopName.length > 120) {
    throw new Error("O nome da loja é muito longo.");
  }
  if (settings.pixKey.length > 200) {
    throw new Error("A chave Pix é muito longa.");
  }
  if (
    !Number.isFinite(settings.creditMarkupPercentage) ||
    settings.creditMarkupPercentage < 0 ||
    settings.creditMarkupPercentage > 100
  ) {
    throw new Error("O acréscimo do fiado precisa ficar entre 0% e 100%.");
  }
  if (!settings.gentleTemplate.trim() || settings.gentleTemplate.length > 2000) {
    throw new Error("O modelo de lembrete precisa ter texto (até 2000 caracteres).");
  }
  if (!settings.overdueTemplate.trim() || settings.overdueTemplate.length > 2000) {
    throw new Error("O modelo de cobrança de atrasado precisa ter texto (até 2000 caracteres).");
  }
  if (!settings.orderReadyTemplate.trim() || settings.orderReadyTemplate.length > 2000) {
    throw new Error("O modelo de pedido pronto precisa ter texto (até 2000 caracteres).");
  }
  if (
    !Number.isFinite(settings.desiredMarginPercentage) ||
    settings.desiredMarginPercentage < 0 ||
    settings.desiredMarginPercentage > 95
  ) {
    throw new Error("A margem desejada precisa ficar entre 0% e 95%.");
  }
  if (!Number.isSafeInteger(settings.hourlyRateCents) || settings.hourlyRateCents < 0) {
    throw new Error("O valor da hora não pode ser negativo.");
  }
  if (
    !Number.isSafeInteger(settings.monthlyFixedCostsCents) ||
    settings.monthlyFixedCostsCents < 0
  ) {
    throw new Error("Os custos fixos do mês não podem ser negativos.");
  }
  if (
    !Number.isSafeInteger(settings.averageMonthlyRevenueCents) ||
    settings.averageMonthlyRevenueCents < 0
  ) {
    throw new Error("O faturamento médio do mês não pode ser negativo.");
  }
  if (
    !Number.isFinite(settings.cardFeePercentage) ||
    settings.cardFeePercentage < 0 ||
    settings.cardFeePercentage > 30
  ) {
    throw new Error("A taxa da maquininha precisa ficar entre 0% e 30%.");
  }
  if (
    !Number.isFinite(settings.taxPercentage) ||
    settings.taxPercentage < 0 ||
    settings.taxPercentage > 60
  ) {
    throw new Error("O imposto estimado precisa ficar entre 0% e 60%.");
  }
  if (!Array.isArray(settings.placeRules) || settings.placeRules.length > MAX_PLACE_RULES) {
    throw new Error(`Guarde no máximo ${MAX_PLACE_RULES} regras de lugar.`);
  }
  for (const rule of settings.placeRules) {
    if (!rule.keyword.trim() || rule.keyword.trim().length > MAX_PLACE_RULE_KEYWORD_LENGTH) {
      throw new Error("Cada regra de lugar precisa de uma palavra curta.");
    }
    if (!isMoneyPlace(rule.place)) {
      throw new Error("Cada regra de lugar precisa de um lugar válido.");
    }
  }
}
