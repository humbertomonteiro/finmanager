/**
 * Dinheiro em centavos inteiros.
 *
 * Nenhum valor monetário do FinManager deve ser calculado em reais com
 * ponto flutuante. Entradas de texto passam por `parseMoneyToCents`,
 * exibições usam `formatMoneyCents` e dados legados em reais (float)
 * são convertidos por `convertLegacyMoneyToCents`.
 */

export class MoneyParseError extends Error {
  constructor(message = "Valor inválido. Use o formato 1.234,56.") {
    super(message);
    this.name = "MoneyParseError";
  }
}

const MAX_SAFE_CENTS = Number.MAX_SAFE_INTEGER;

function assertSafeCents(cents: number): number {
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_SAFE_CENTS) {
    throw new MoneyParseError("Valor muito grande para ser registrado.");
  }
  return cents;
}

function parseIntegerPart(text: string): number {
  if (!/^\d+$/.test(text)) {
    throw new MoneyParseError();
  }
  return Number(text);
}

function parseGroupedInteger(text: string): number {
  const groups = text.split(".");
  if (groups.length === 1) return parseIntegerPart(groups[0]);
  if (!/^\d{1,3}$/.test(groups[0])) throw new MoneyParseError();
  for (const group of groups.slice(1)) {
    if (!/^\d{3}$/.test(group)) throw new MoneyParseError();
  }
  return parseIntegerPart(groups.join(""));
}

function fractionToCents(fraction: string | undefined): number {
  if (fraction === undefined) return 0;
  if (!/^\d{1,2}$/.test(fraction)) throw new MoneyParseError();
  return Number(fraction.padEnd(2, "0"));
}

/**
 * Converte texto monetário pt-BR para centavos inteiros.
 *
 * Aceita: "1.234,56", "1234,56", "1.234", "0,99", "50", "R$ 25,90",
 * "10,5" e espaços ao redor. Rejeita formatos ambíguos ou inválidos,
 * como "1,234" (três casas decimais), "12,34,56" e texto com letras.
 */
export function parseMoneyToCents(input: string): number {
  if (typeof input !== "string") throw new MoneyParseError();

  const text = input
    .trim()
    .replace(/\u00a0/g, " ")
    .replace(/^R\$\s*/i, "")
    .replace(/\s+/g, "");

  if (!text) {
    throw new MoneyParseError("Informe um valor.");
  }
  if (text.startsWith("-") || text.startsWith("+")) {
    throw new MoneyParseError("O valor não pode ser negativo.");
  }
  if (!/^[\d.,]+$/.test(text)) {
    throw new MoneyParseError();
  }

  const commaCount = (text.match(/,/g) || []).length;
  const dotCount = (text.match(/\./g) || []).length;

  let reais: number;
  let cents: number;

  if (commaCount > 0) {
    if (commaCount !== 1) throw new MoneyParseError();
    const [integerPart, fractionPart] = text.split(",");
    if (integerPart === "" && fractionPart === "") throw new MoneyParseError();
    reais = integerPart === "" ? 0 : parseGroupedInteger(integerPart);
    cents = fractionToCents(fractionPart);
  } else if (dotCount > 0) {
    // Sem vírgula, ponto só é aceito como separador de milhar:
    // "1.234" = 1234 reais. "1.23" é ambíguo em pt-BR e é recusado.
    reais = parseGroupedInteger(text);
    cents = 0;
  } else {
    reais = parseIntegerPart(text);
    cents = 0;
  }

  return assertSafeCents(reais * 100 + cents);
}

export function tryParseMoneyToCents(input: string): number | null {
  try {
    return parseMoneyToCents(input);
  } catch {
    return null;
  }
}

export function formatMoneyCents(cents: number): string {
  if (!Number.isFinite(cents)) return "R$ 0,00";
  const truncated = Math.trunc(cents);
  const formatted = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(truncated) / 100);
  // Negativo padronizado em todo o app: "− R$ x" (U+2212 + espaço).
  return truncated < 0 ? `− ${formatted}` : formatted;
}

/** Formata centavos para preencher um campo de texto: 123456 -> "1.234,56". */
export function moneyCentsToInput(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  const grouped = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${grouped},${rest}`;
}

export interface LegacyMoneyConversion {
  cents: number;
  /** true quando o float legado já representava um valor exato em centavos. */
  exact: boolean;
}

function expandExponential(text: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
  if (!match) return text;
  const sign = match[1] === "-" ? "-" : "";
  const digits = match[2] + (match[3] ?? "");
  const exponent = Number(match[4]);
  const decimalIndex = match[2].length + exponent;
  if (decimalIndex <= 0) {
    return `${sign}0.${"0".repeat(-decimalIndex)}${digits}`;
  }
  if (decimalIndex >= digits.length) {
    return `${sign}${digits}${"0".repeat(decimalIndex - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
}

/**
 * Converte um valor legado em reais (float) para centavos, arredondando
 * metade para cima (em valor absoluto). A conversão usa a representação
 * decimal do número para não herdar erro binário: 1.005 vira 101 centavos
 * e é marcado como não exato.
 */
export function convertLegacyMoneyToCents(value: number): LegacyMoneyConversion {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new MoneyParseError("Valor legado inválido para conversão.");
  }
  const expanded = expandExponential(value.toString());
  const negative = expanded.startsWith("-");
  const unsigned = negative ? expanded.slice(1) : expanded;
  const [integerPart, fractionPart = ""] = unsigned.split(".");
  const reais = BigInt(integerPart || "0");
  const firstTwo = (fractionPart + "00").slice(0, 2);
  const remainder = fractionPart.slice(2);
  let cents = reais * 100n + BigInt(firstTwo || "0");
  const exact = remainder === "" || /^0+$/.test(remainder);
  if (!exact && remainder[0] >= "5") {
    cents += 1n;
  }
  const signed = negative ? -cents : cents;
  const asNumber = Number(signed);
  return { cents: assertSafeCents(asNumber), exact };
}

export function legacyMoneyToCents(value: number): number {
  return convertLegacyMoneyToCents(value).cents;
}

/** Acréscimo percentual em centavos, arredondado metade para cima. */
export function calculateMarkupCents(baseCents: number, percentage = 10): number {
  if (!Number.isSafeInteger(baseCents) || baseCents < 0) {
    throw new MoneyParseError("Base do acréscimo inválida.");
  }
  const basisPoints = Math.round(percentage * 100);
  return Math.floor((baseCents * basisPoints + 5000) / 10000);
}

export function assertCents(value: number, field = "valor"): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`O campo ${field} precisa estar em centavos inteiros.`);
  }
  return value;
}
