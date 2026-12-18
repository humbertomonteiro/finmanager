// src/tests/format-number.test.ts
import { describe, expect, it } from "vitest";
import {
  formatCount,
  formatCurrencyShort,
  formatPercent,
} from "../utils/formatNumber";

describe("formatCount", () => {
  it("usa separador de milhar pt-BR", () => {
    expect(formatCount(1391)).toBe("1.391");
    expect(formatCount(1000000)).toBe("1.000.000");
    expect(formatCount(42)).toBe("42");
    expect(formatCount(0)).toBe("0");
  });

  it("trunca frações e trata valores inválidos", () => {
    expect(formatCount(12.9)).toBe("12");
    expect(formatCount(Number.NaN)).toBe("0");
  });
});

describe("formatPercent", () => {
  it("usa vírgula decimal", () => {
    expect(formatPercent(166.7)).toBe("166,7%");
    expect(formatPercent(10)).toBe("10,0%");
    expect(formatPercent(10, 0)).toBe("10%");
    expect(formatPercent(2.5, 2)).toBe("2,50%");
  });

  it("negativos usam o sinal U+2212", () => {
    expect(formatPercent(-12.5)).toBe("−12,5%");
  });
});

describe("formatCurrencyShort", () => {
  it("formata valores curtos para eixos de gráfico", () => {
    expect(formatCurrencyShort(0)).toBe("R$ 0");
    expect(formatCurrencyShort(123456)).toBe("R$ 1.235");
    expect(formatCurrencyShort(1500)).toBe("R$ 15,00");
    expect(formatCurrencyShort(-1500)).toBe("− R$ 15,00");
  });
});
