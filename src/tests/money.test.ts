import { describe, expect, it } from "vitest";
import {
  parseMoneyToCents,
  tryParseMoneyToCents,
  convertLegacyMoneyToCents,
  calculateMarkupCents,
  formatMoneyCents,
  moneyCentsToInput,
  MoneyParseError,
} from "../domain/money";

describe("parseMoneyToCents (pt-BR)", () => {
  it.each([
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["1.234", 123400],
    ["0,99", 99],
    ["50", 5000],
    ["R$ 1.234,56", 123456],
    ["R$50", 5000],
    [" 12,5 ", 1250],
    ["0,05", 5],
    ["1.000.000,00", 100000000],
    ["7,00", 700],
  ])("converte %s para %d centavos", (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected);
  });

  it.each([
    "1.23", // ponto como decimal é ambíguo em pt-BR
    "12,345", // três casas decimais
    "abc",
    "",
    "1.234,567",
    "-5",
    "12.34,56", // agrupamento inválido
    "1,2,3",
    "R$",
  ])("rejeita %s com erro amigável", (input) => {
    expect(() => parseMoneyToCents(input)).toThrow(MoneyParseError);
    expect(tryParseMoneyToCents(input)).toBeNull();
  });

  it("tryParse devolve null para vazio e centavos para válido", () => {
    expect(tryParseMoneyToCents("")).toBeNull();
    expect(tryParseMoneyToCents("10,00")).toBe(1000);
  });
});

describe("convertLegacyMoneyToCents", () => {
  it.each([
    [19.99, 1999, true],
    [27, 2700, true],
    [0.1, 10, true],
    [19.8, 1980, true],
    [1.005, 101, false],
    [0.30000000000000004, 30, false],
    [2.675, 268, false],
  ])("converte %s para %d (exato=%s)", (value, cents, exact) => {
    expect(convertLegacyMoneyToCents(value)).toEqual({ cents, exact });
  });
});

describe("calculateMarkupCents", () => {
  it("aplica 10% com half-up", () => {
    expect(calculateMarkupCents(2500)).toBe(250);
    expect(calculateMarkupCents(2505)).toBe(251);
    expect(calculateMarkupCents(5)).toBe(1);
    expect(calculateMarkupCents(0)).toBe(0);
  });
});

describe("formatMoneyCents / moneyCentsToInput", () => {
  it("formata centavos em pt-BR", () => {
    expect(formatMoneyCents(123456)).toContain("1.234,56");
    expect(formatMoneyCents(99)).toContain("0,99");
  });

  it("padroniza o negativo como \"− R$ x\" (U+2212 + espaço)", () => {
    const formatted = formatMoneyCents(-123456);
    expect(formatted.startsWith("− ")).toBe(true);
    expect(formatted).toContain("1.234,56");
    expect(formatted).not.toContain("-");
  });

  it("gera texto de entrada editável", () => {
    expect(moneyCentsToInput(123456)).toBe("1.234,56");
    expect(moneyCentsToInput(5000)).toBe("50,00");
    expect(moneyCentsToInput(99)).toBe("0,99");
  });
});
