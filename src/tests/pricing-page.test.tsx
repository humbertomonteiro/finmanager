// src/tests/pricing-page.test.tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Os contextos importam a config do Firebase; o teste usa só os
// contextos, então basta um mock leve da config (sem .env local).
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  auth: {},
  db: {},
}));

import { PricingPage } from "../presenters/components/sections/pricing/PricingPage";
import { SettingsContext } from "../presenters/contexts/SettingsContext";
import { ProductContext } from "../presenters/contexts/ProductContext";
import { Product } from "../domain/entities/Product";
import {
  DEFAULT_SHOP_SETTINGS,
  type ShopSettings,
} from "../domain/entities/ShopSettings";

const products = [
  new Product({
    id: "1",
    name: "Caderno pautado",
    code: 101,
    costPriceCents: 1000,
    salePriceCents: 1100, // markup de 10% → margem apertada
    stock: 10,
    supplier: null,
  }),
  new Product({
    id: "2",
    name: "Caneta azul",
    code: 102,
    costPriceCents: 200,
    salePriceCents: 500, // margem boa
    stock: 30,
    supplier: null,
  }),
  new Product({
    id: "3",
    name: "Borracha",
    code: 103,
    costPriceCents: 100,
    salePriceCents: 100, // sem lucro
    stock: 5,
    supplier: null,
  }),
];

function renderPage(settings: ShopSettings = DEFAULT_SHOP_SETTINGS) {
  const updateProductPricesOnly = vi.fn(async () => undefined);
  const onCreateProduct = vi.fn();
  const onCreateOrder = vi.fn();
  render(
    <SettingsContext.Provider
      value={{
        settings,
        settingsLoaded: true,
        fetchSettings: vi.fn(async () => undefined),
        saveSettings: vi.fn(async (s: ShopSettings) => s),
      }}
    >
      <ProductContext.Provider
        value={{
          products,
          fetchProducts: vi.fn(async () => undefined),
          createProduct: vi.fn(async () => "novo"),
          updateProduct: vi.fn(async () => undefined),
          updateProductPricesOnly,
          deleteProduct: vi.fn(async () => undefined),
          adjustStock: vi.fn(async () => undefined),
          adjustStockBatch: vi.fn(async () => undefined),
          resetSystem: vi.fn(async () => undefined),
        }}
      >
        <PricingPage
          onCreateProduct={onCreateProduct}
          onCreateOrder={onCreateOrder}
          onOpenSettings={vi.fn()}
        />
      </ProductContext.Provider>
    </SettingsContext.Provider>
  );
  return { updateProductPricesOnly, onCreateProduct, onCreateOrder };
}

describe("PricingPage — simulador", () => {
  it("produto de R$ 10 com margem de 30% sugere R$ 14,29 e cadastra com esse preço", () => {
    const { onCreateProduct } = renderPage();
    fireEvent.change(screen.getByLabelText(/Quanto você pagou no produto/), {
      target: { value: "10,00" },
    });
    expect(screen.getAllByText(/14,29/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Cadastrar produto com este preço"));
    expect(onCreateProduct).toHaveBeenCalledWith(1000, 1429);
  });

  it("serviço de 2h com material de R$ 15 cria pedido com o valor calculado", () => {
    const { onCreateOrder } = renderPage({
      ...DEFAULT_SHOP_SETTINGS,
      hourlyRateCents: 2000,
      desiredMarginPercentage: 15,
    });
    fireEvent.click(screen.getByText("Serviço ou pedido"));
    fireEvent.change(screen.getByLabelText(/Custo do material/), {
      target: { value: "15,00" },
    });
    fireEvent.change(screen.getByLabelText(/Tempo de trabalho/), {
      target: { value: "2" },
    });
    // base 5500 / (1 − 0,15) = 6470,58 → 6471
    expect(screen.getAllByText(/64,71/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Criar pedido com este valor"));
    expect(onCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ totalCents: 6471, costCents: 1500 })
    );
  });
});

describe("PricingPage — margens dos produtos", () => {
  it("classifica boa, apertada e sem lucro, pior primeiro", () => {
    renderPage();
    expect(screen.getByText("Sem lucro")).toBeTruthy();
    expect(screen.getByText("Margem apertada")).toBeTruthy();
    expect(screen.getByText("Margem boa")).toBeTruthy();
    const names = screen.getAllByText(/Caderno pautado|Caneta azul|Borracha/);
    expect(names[0].textContent).toContain("Borracha");
  });

  it("ajusta o preço com a sugestão e salva", async () => {
    const { updateProductPricesOnly } = renderPage();
    const buttons = screen.getAllByText("Ajustar preço");
    // Primeiro botão é o pior produto (Borracha, sem lucro): sugestão 100/0,7=143
    fireEvent.click(buttons[0]);
    const input = screen.getByLabelText(/Novo preço de venda/) as HTMLInputElement;
    expect(input.value).toBe("1,43");
    fireEvent.click(screen.getByText("Salvar preço"));
    await waitFor(() =>
      expect(updateProductPricesOnly).toHaveBeenCalledWith("3", 100, 143)
    );
  });

  it("filtro 'Precisam de ajuste' esconde os produtos com margem boa", () => {
    renderPage();
    fireEvent.click(screen.getByText(/Precisam de ajuste/));
    expect(screen.queryByText("Caneta azul")).toBeNull();
    expect(screen.getByText("Caderno pautado")).toBeTruthy();
  });
});
