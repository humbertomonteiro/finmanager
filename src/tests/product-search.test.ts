// src/tests/product-search.test.ts
import { describe, expect, it } from "vitest";
import { Product } from "../domain/entities/Product";
import {
  findProductByName,
  rankRecentProductIds,
  searchProducts,
} from "../domain/services/productSearch";

function product(
  id: string,
  name: string,
  code: number,
  supplier?: string
): Product {
  return new Product({
    id,
    name,
    code,
    costPriceCents: 500,
    salePriceCents: 900,
    supplier: supplier ?? null,
    stock: 10,
  });
}

const products = [
  product("1", "Caderno Pautado", 101, "Papelaria Central"),
  product("2", "Lápis de Cor 12 cores", 102, "Papelaria Central"),
  product("3", "Caneta Esferográfica Azul", 203, "Distribuidora Sul"),
  product("4", "Borracha Branca", 204),
  product("5", "Caderno de Desenho", 105, "Arte & Cia"),
];

describe("searchProducts", () => {
  it("encontra por nome ignorando acentos e maiúsculas", () => {
    expect(searchProducts(products, "lapis").map((p) => p.id)).toEqual(["2"]);
    expect(searchProducts(products, "ESFEROGRAFICA").map((p) => p.id)).toEqual([
      "3",
    ]);
  });

  it("prioriza início do nome, depois início de palavra, depois contém", () => {
    const list = [
      product("a", "Papel Caderno", 1),
      product("b", "Caderno Espiral", 2),
      product("c", "Bloco Caderno Grande", 3),
    ];
    expect(searchProducts(list, "caderno").map((p) => p.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("encontra por código e por fornecedor", () => {
    expect(searchProducts(products, "203").map((p) => p.id)).toEqual(["3"]);
    expect(searchProducts(products, "papelaria").map((p) => p.id)).toEqual([
      "1",
      "2",
    ]);
    expect(searchProducts(products, "arte").map((p) => p.id)).toEqual(["5"]);
  });

  it("sem termo, mostra recentes primeiro e depois ordem alfabética", () => {
    const result = searchProducts(products, "", { recentIds: ["4", "2"] });
    expect(result.map((p) => p.id)).toEqual(["4", "2", "5", "1", "3"]);
  });

  it("respeita o limite de resultados", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      product(String(i), `Produto ${String(i).padStart(2, "0")}`, i)
    );
    expect(searchProducts(many, "produto")).toHaveLength(8);
    expect(searchProducts(many, "", { limit: 3 })).toHaveLength(3);
  });

  it("retorna vazio quando nada combina", () => {
    expect(searchProducts(products, "zzz")).toEqual([]);
  });
});

describe("findProductByName", () => {
  it("detecta duplicado ignorando acentos e caixa", () => {
    expect(findProductByName(products, "lapis de cor 12 cores")?.id).toBe("2");
    expect(findProductByName(products, "  CADERNO PAUTADO ")?.id).toBe("1");
    expect(findProductByName(products, "Caderno")).toBeUndefined();
  });
});

describe("rankRecentProductIds", () => {
  it("ordena pelo uso mais recente, sem repetir", () => {
    const ids = rankRecentProductIds([
      { productIds: ["1", "2"], dateKey: "2026-12-01" },
      { productIds: ["3"], dateKey: "2026-12-10" },
      { productIds: ["1"], dateKey: "2026-12-05" },
      { productIds: [], dateKey: "2026-12-12" },
      { productIds: ["4"], dateKey: "2026-11-20" },
    ]);
    expect(ids).toEqual(["3", "1", "2", "4"]);
  });
});
