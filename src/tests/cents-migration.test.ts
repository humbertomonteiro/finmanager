import { describe, expect, it } from "vitest";
import {
  convertLegacyMoneyToCents,
  transformProduct,
  transformTransaction,
  checkProduct,
  checkTransaction,
} from "../../scripts/cents-migration-core.mjs";

const productsById = new Map([
  ["p1", { name: "Caderno", costPrice: 6.5, salePrice: 12, stock: 10 }],
  ["p3", { name: "Lápis de cor", costPrice: 9, salePrice: 18, stock: 8 }],
]);

describe("migração para centavos — núcleo", () => {
  it("converte floats legados com half-up e marca os não exatos", () => {
    expect(convertLegacyMoneyToCents(19.99)).toEqual({ cents: 1999, exact: true });
    expect(convertLegacyMoneyToCents(1.005)).toEqual({ cents: 101, exact: false });
    expect(convertLegacyMoneyToCents(0.30000000000000004)).toEqual({ cents: 30, exact: false });
  });

  it("produto legado vira centavos e perde os campos antigos", () => {
    const result = transformProduct({
      name: "Caderno",
      costPrice: 6.5,
      salePrice: 12,
      lastSalePrice: 11.9,
      stock: 10,
    });
    expect(result!.set).toEqual({
      costPriceCents: 650,
      salePriceCents: 1200,
      lastSalePriceCents: 1190,
    });
    expect(result!.remove).toEqual(["costPrice", "salePrice", "lastSalePrice"]);
  });

  it("produto já migrado é ignorado (idempotente)", () => {
    expect(
      transformProduct({ name: "Caderno", costPriceCents: 650, salePriceCents: 1200, stock: 3 })
    ).toBeNull();
  });

  it("venda legada ganha centavos, snapshot de custo estimado e data civil", () => {
    const result = transformTransaction(
      {
        type: "sale",
        value: 27,
        discount: 0,
        isPaid: true,
        items: [
          { productId: "p1", name: "Caderno", quantity: 2, unitPrice: 12 },
          { productId: "p3", name: "Lápis de cor", quantity: 1, unitPrice: 3 },
        ],
        date: "2026-12-10T15:00:00.000Z",
      },
      productsById
    );
    expect(result!.set!.valueCents).toBe(2700);
    expect(result!.set!.date).toBe("2026-12-10");
    expect(result!.set!.paymentMethod).toBe("nao_informado");
    expect(result!.set!.items![0]).toMatchObject({
      unitPriceCents: 1200,
      unitCostCents: 650,
      unitCostEstimated: true,
    });
    expect(result!.set!.items![0]).not.toHaveProperty("unitPrice");
    expect(result!.report.costBackfills).toBe(2);
    expect(result!.remove).toEqual(["value", "discount"]);
  });

  it("fiado legado sem acréscimo no total é corrigido e reportado", () => {
    const result = transformTransaction(
      {
        type: "credit_sale",
        value: 18, // gravado sem os 10% exibidos
        isPaid: false,
        markupApplied: false,
        customerName: "Maria",
        items: [{ productId: "p3", name: "Lápis de cor", quantity: 1, unitPrice: 18 }],
        date: "2026-12-10T15:00:00.000Z",
      },
      productsById
    );
    expect(result!.set!.baseValueCents).toBe(1800);
    expect(result!.set!.markupCents).toBe(180);
    expect(result!.set!.valueCents).toBe(1980);
    expect(result!.set!.paymentMethod).toBe("fiado");
    expect(result!.report.creditValueAdjusted).toBe(true);
  });

  it("fiado legado já com acréscimo mantém o total", () => {
    const result = transformTransaction(
      {
        type: "credit_sale",
        value: 19.8,
        isPaid: false,
        markupApplied: true,
        customerName: "Maria",
        items: [{ productId: "p3", name: "Lápis de cor", quantity: 1, unitPrice: 18 }],
        date: "2026-12-10T15:00:00.000Z",
      },
      productsById
    );
    expect(result!.set!.valueCents).toBe(1980);
    expect(result!.report.creditValueAdjusted).toBe(false);
  });

  it("produto excluído gera aviso, não bloqueio", () => {
    const result = transformTransaction(
      {
        type: "sale",
        value: 10,
        items: [{ productId: "sumiu", name: "Antigo", quantity: 1, unitPrice: 10 }],
        date: "2026-12-10T15:00:00.000Z",
      },
      productsById
    );
    expect(result!.set!.valueCents).toBe(1000);
    expect(result!.report.missingProducts).toEqual(["sumiu"]);
    expect(result!.set!.items![0].unitCostCents).toBeUndefined();
  });

  it("valor inválido vira problema e não migra", () => {
    const result = transformTransaction(
      { type: "sale", value: -5, items: [], date: "2026-12-10T15:00:00.000Z" },
      productsById
    );
    expect(result!.set).toBeNull();
    expect(result!.report.problems.length).toBeGreaterThan(0);
  });

  it("check aprova o resultado da migração e reprova o formato legado", () => {
    const migratedTx = transformTransaction(
      {
        type: "credit_sale",
        value: 19.8,
        isPaid: false,
        markupApplied: true,
        customerName: "Maria",
        items: [{ productId: "p3", name: "Lápis de cor", quantity: 1, unitPrice: 18 }],
        date: "2026-12-10T15:00:00.000Z",
      },
      productsById
    );
    const after = {
      type: "credit_sale",
      isPaid: false,
      customerName: "Maria",
      ...migratedTx!.set,
    };
    expect(checkTransaction(after, productsById).problems).toEqual([]);
    expect(
      checkTransaction({ type: "sale", value: 10, date: "2026-12-10" }, productsById).problems.length
    ).toBeGreaterThan(0);
    expect(checkProduct({ costPriceCents: 650, salePriceCents: 1200 })).toEqual([]);
    expect(checkProduct({ costPrice: 6.5, salePrice: 12 }).length).toBeGreaterThan(0);
  });
});
