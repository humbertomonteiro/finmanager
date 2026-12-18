import { describe, expect, it } from "vitest";
import {
  assessMargin,
  calculatePricing,
  compareMarginWorstFirst,
  evaluatePrice,
  fixedCostsPercentage,
  laborCostCents,
  marginOnPrice,
  markupOnCost,
  priceForMargin,
} from "../domain/services/pricing";
import {
  DEFAULT_SHOP_SETTINGS,
  normalizeShopSettings,
  validateShopSettings,
} from "../domain/entities/ShopSettings";

describe("priceForMargin (markup divisor)", () => {
  it("produto de R$ 10 com margem de 30% sobre o preço → R$ 14,29", () => {
    // 1000 / (1 − 0,30) = 1428,57 → arredonda para cima: 1429
    expect(priceForMargin(1000, { margin: 30 })).toBe(1429);
  });

  it("a margem resultante não fica abaixo do alvo", () => {
    const price = priceForMargin(1000, { margin: 30 });
    expect(marginOnPrice(price, 1000)).toBeGreaterThanOrEqual(30);
  });

  it("taxa de cartão entra no divisor", () => {
    // 1000 / (1 − 0,30 − 0,04) = 1515,15 → 1516
    expect(priceForMargin(1000, { margin: 30, fee: 4 })).toBe(1516);
  });

  it("margem 0% devolve o próprio custo", () => {
    expect(priceForMargin(1000, { margin: 0 })).toBe(1000);
  });

  it("percentuais impossíveis retornam 0 em vez de preço absurdo", () => {
    expect(priceForMargin(1000, { margin: 95, fee: 30, tax: 60 })).toBe(0);
    expect(priceForMargin(0, { margin: 30 })).toBe(0);
  });
});

describe("margem × markup (a confusão clássica)", () => {
  it("markup de 10% sobre o custo é só ~9,1% de margem sobre o preço", () => {
    const price = 1100; // custo 1000 + 10%
    expect(markupOnCost(price, 1000)).toBeCloseTo(10);
    expect(marginOnPrice(price, 1000)).toBeCloseTo(9.09, 2);
  });

  it("margem de 50% sobre o preço exige dobrar o custo", () => {
    expect(priceForMargin(1000, { margin: 50 })).toBe(2000);
    expect(markupOnCost(2000, 1000)).toBeCloseTo(100);
  });
});

describe("custo do tempo e fatia das contas do mês", () => {
  it("2 horas a R$ 25/hora = R$ 50", () => {
    expect(laborCostCents(120, 2500)).toBe(5000);
  });

  it("90 minutos a R$ 20/hora = R$ 30", () => {
    expect(laborCostCents(90, 2000)).toBe(3000);
  });

  it("contas de R$ 800 com faturamento de R$ 5.333 → fatia de 15%", () => {
    expect(fixedCostsPercentage(80000, 533333)).toBeCloseTo(15, 1);
  });

  it("sem faturamento informado, a fatia é zero", () => {
    expect(fixedCostsPercentage(80000, 0)).toBe(0);
    expect(fixedCostsPercentage(0, 500000)).toBe(0);
  });

  it("a fatia tem teto de 60% para não quebrar a conta", () => {
    expect(fixedCostsPercentage(90000, 100000)).toBe(60);
  });
});

describe("calculatePricing — cenários Pix × cartão × fiado", () => {
  it("produto: custo R$ 10, margem 30%, taxa 4%, fiado +10%", () => {
    const r = calculatePricing({
      directCostCents: 1000,
      desiredMarginPercentage: 30,
      cardFeePercentage: 4,
      creditMarkupPercentage: 10,
    });
    expect(r.baseCostCents).toBe(1000);
    expect(r.pix.priceCents).toBe(1429);
    expect(r.pix.profitCents).toBe(429);
    expect(r.card.priceCents).toBe(1516);
    // No cartão a taxa sai do preço e o lucro continua ~30% do preço
    expect(r.card.feeCents).toBe(61);
    expect(r.card.profitCents).toBe(455);
    expect(r.card.marginPercentage).toBeGreaterThanOrEqual(29.9);
    // Fiado: preço à vista + 10%
    expect(r.credit.priceCents).toBe(1572);
    expect(r.credit.profitCents).toBe(572);
  });

  it("serviço gráfico: material R$ 15 + 2h a R$ 20, contas 15%, lucro 15%", () => {
    const r = calculatePricing({
      directCostCents: 1500,
      laborMinutes: 120,
      hourlyRateCents: 2000,
      fixedCostsPercentage: 15,
      desiredMarginPercentage: 15,
      cardFeePercentage: 4,
      creditMarkupPercentage: 10,
    });
    expect(r.laborCostCents).toBe(4000);
    expect(r.baseCostCents).toBe(5500);
    // 5500 / (1 − 0,15 − 0,15) = 7857,14 → 7858
    expect(r.pix.priceCents).toBe(7858);
    expect(r.pix.fixedCents).toBe(1179);
    expect(r.pix.profitCents).toBe(1179);
    expect(r.pix.marginPercentage).toBeGreaterThanOrEqual(14.9);
    // 5500 / (1 − 0,15 − 0,15 − 0,04) = 8333,33 → 8334
    expect(r.card.priceCents).toBe(8334);
    // Preço mínimo (lucro zero): 5500 / 0,85 = 6470,58 → 6471
    expect(r.minimumPriceCents).toBe(6471);
  });

  it("imposto percentual reduz o lucro do cenário", () => {
    const r = calculatePricing({
      directCostCents: 1000,
      desiredMarginPercentage: 30,
      taxPercentage: 6,
    });
    // 1000 / (1 − 0,30 − 0,06) = 1562,5 → 1563
    expect(r.pix.priceCents).toBe(1563);
    expect(r.pix.taxCents).toBe(94);
    expect(r.pix.profitCents).toBe(469);
  });

  it("sinaliza percentuais altos demais", () => {
    const r = calculatePricing({
      directCostCents: 1000,
      desiredMarginPercentage: 90,
      cardFeePercentage: 30,
      taxPercentage: 60,
    });
    expect(r.percentagesTooHigh).toBe(true);
  });
});

describe("evaluatePrice — preço digitado", () => {
  it("preço abaixo do custo gera lucro negativo", () => {
    const r = evaluatePrice(900, 1000);
    expect(r.profitCents).toBe(-100);
    expect(r.marginPercentage).toBeLessThan(0);
  });

  it("preço igual ao custo: lucro zero", () => {
    expect(evaluatePrice(1000, 1000).profitCents).toBe(0);
  });
});

describe("assessMargin — saúde da margem dos produtos", () => {
  it("margem boa quando atinge a desejada", () => {
    const a = assessMargin(1000, 1500, 30); // margem 33,3%
    expect(a.health).toBe("boa");
    expect(a.profitCents).toBe(500);
  });

  it("apertada quando lucra abaixo da desejada (markup de 10% cai aqui)", () => {
    const a = assessMargin(1000, 1100, 30); // margem 9,1%
    expect(a.health).toBe("apertada");
    expect(a.suggestedPriceCents).toBe(1429);
  });

  it("sem lucro quando o preço é igual ao custo", () => {
    expect(assessMargin(1000, 1000, 30).health).toBe("sem-lucro");
  });

  it("ordenação: pior margem primeiro", () => {
    const list = [
      { costPriceCents: 1000, salePriceCents: 2000 },
      { costPriceCents: 1000, salePriceCents: 1000 },
      { costPriceCents: 1000, salePriceCents: 1200 },
    ].sort(compareMarginWorstFirst);
    expect(list.map((p) => p.salePriceCents)).toEqual([1000, 1200, 2000]);
  });
});

describe("configurações de precificação", () => {
  it("padrões: margem 30%, resto zero", () => {
    expect(DEFAULT_SHOP_SETTINGS.desiredMarginPercentage).toBe(30);
    expect(DEFAULT_SHOP_SETTINGS.averageMonthlyRevenueCents).toBe(0);
    expect(DEFAULT_SHOP_SETTINGS.hourlyRateCents).toBe(0);
    expect(DEFAULT_SHOP_SETTINGS.monthlyFixedCostsCents).toBe(0);
    expect(DEFAULT_SHOP_SETTINGS.cardFeePercentage).toBe(0);
    expect(DEFAULT_SHOP_SETTINGS.taxPercentage).toBe(0);
  });

  it("documento antigo sem os campos novos normaliza com os padrões", () => {
    const s = normalizeShopSettings({ shopName: "Loja" });
    expect(s.desiredMarginPercentage).toBe(30);
    expect(s.hourlyRateCents).toBe(0);
    expect(() => validateShopSettings(s)).not.toThrow();
  });

  it("valores fora da faixa são limitados na normalização", () => {
    const s = normalizeShopSettings({
      desiredMarginPercentage: 150,
      hourlyRateCents: -50,
      averageMonthlyRevenueCents: -100,
      cardFeePercentage: 99,
      taxPercentage: -1,
    });
    expect(s.desiredMarginPercentage).toBe(95);
    expect(s.hourlyRateCents).toBe(0);
    expect(s.averageMonthlyRevenueCents).toBe(0);
    expect(s.cardFeePercentage).toBe(30);
    expect(s.taxPercentage).toBe(0);
  });

  it("validação rejeita margem acima de 95%", () => {
    expect(() =>
      validateShopSettings({ ...DEFAULT_SHOP_SETTINGS, desiredMarginPercentage: 96 })
    ).toThrow(/margem/i);
  });
});
