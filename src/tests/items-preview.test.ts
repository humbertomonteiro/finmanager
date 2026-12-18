import { describe, expect, it } from "vitest";
import {
  ITEMS_COLLAPSE_LIMIT,
  itemsCountLabel,
  itemsPreviewLabel,
} from "../utils/itemsPreview";

const item = (name: string, quantity = 1) => ({ name, quantity });

describe("itemsPreviewLabel", () => {
  it("sem itens retorna vazio", () => {
    expect(itemsPreviewLabel([])).toBe("");
  });

  it("um item mostra quantidade e nome", () => {
    expect(itemsPreviewLabel([item("Caderno", 2)])).toBe("2× Caderno");
  });

  it("dois itens mostram os dois", () => {
    expect(itemsPreviewLabel([item("Caderno", 2), item("Lápis")])).toBe(
      "2× Caderno, 1× Lápis"
    );
  });

  it("três itens resumem o restante no singular", () => {
    expect(
      itemsPreviewLabel([item("Caderno", 2), item("Lápis"), item("Borracha")])
    ).toBe("2× Caderno e mais 2 itens");
  });

  it("muitos itens mostram só o primeiro e a contagem do restante", () => {
    const items = [
      item("Caderno", 2),
      item("Lápis"),
      item("Borracha"),
      item("Régua"),
      item("Cola"),
      item("Tesoura"),
      item("Mochila"),
      item("Estojo"),
    ];
    const label = itemsPreviewLabel(items);
    expect(label).toBe("2× Caderno e mais 7 itens");
    expect(label).not.toContain("Estojo");
    expect(label).not.toContain("Mochila");
  });
});

describe("itemsCountLabel", () => {
  it("singular e plural", () => {
    expect(itemsCountLabel(1)).toBe("1 item");
    expect(itemsCountLabel(8)).toBe("8 itens");
  });
});

describe("ITEMS_COLLAPSE_LIMIT", () => {
  it("recolhe listas com mais de 5 itens", () => {
    expect(ITEMS_COLLAPSE_LIMIT).toBe(5);
  });
});
