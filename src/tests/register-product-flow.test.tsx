// src/tests/register-product-flow.test.tsx
// Fluxo do botão '+': tipo "Produto" abre o cadastro e salva indo para
// Produtos; na venda, produto novo cadastrado inline entra como item.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Product } from "../domain/entities/Product";

const mocks = vi.hoisted(() => ({
  createProduct: vi.fn(),
  createTransaction: vi.fn(),
  products: [] as Product[],
}));

vi.mock("../presenters/contexts/TransactionContext", () => ({
  useTransaction: () => ({
    transactions: [],
    createTransaction: mocks.createTransaction,
    updateTransaction: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/ProductContext", () => ({
  useProduct: () => ({
    products: mocks.products,
    fetchProducts: vi.fn(async () => {}),
    createProduct: mocks.createProduct,
    updateProduct: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/CustomerContext", () => ({
  useCustomer: () => ({
    customers: [],
    createCustomer: vi.fn(async () => "cliente-1"),
    fetchCustomers: vi.fn(async () => {}),
    updateCustomer: vi.fn(async () => {}),
    deleteCustomer: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/OrderContext", () => ({
  useOrders: () => ({
    orders: [],
    orderPayments: [],
    createOrder: vi.fn(async () => ({})),
    updateOrder: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/SettingsContext", async () => {
  const { createContext } = await import("react");
  const settings = {
    creditMarkupPercentage: 10,
    desiredMarginPercentage: 30,
    hourlyRateCents: 0,
    monthlyFixedCostsCents: 0,
    averageMonthlyRevenueCents: 0,
    cardFeePercentage: 0,
    taxPercentage: 0,
  };
  return {
    SettingsContext: createContext({
      settings,
      settingsLoaded: true,
      fetchSettings: vi.fn(async () => {}),
      saveSettings: vi.fn(async (s: unknown) => s),
    }),
    useSettings: () => ({ settings }),
  };
});

vi.mock("../presenters/contexts/ClosingContext", () => ({
  useClosing: () => ({
    closings: [],
    lockedThrough: null,
    fetchClosings: vi.fn(async () => {}),
    closeDay: vi.fn(async () => {}),
    correctCountedCash: vi.fn(async () => {}),
    isLocked: () => false,
    lockingClosing: () => undefined,
    closingForDate: () => undefined,
  }),
}));

import { CreateTransactionForm } from "../presenters/components/sections/transaction/CreateTransactionForm";

describe("botão '+' → Produto", () => {
  beforeEach(() => {
    mocks.products.length = 0;
    mocks.createProduct.mockReset();
    mocks.createTransaction.mockReset();
  });

  it("abre o cadastro de produto, salva e vai para Produtos", async () => {
    mocks.createProduct.mockResolvedValue("novo-produto-1");
    const handleActiveView = vi.fn();
    const onClose = vi.fn();
    render(
      <CreateTransactionForm
        handleActiveView={handleActiveView}
        onClose={onClose}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Cadastrar produto no estoque/ })
    );
    expect(screen.getByLabelText(/Nome do produto/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Nome do produto/), {
      target: { value: "Caderno Pautado" },
    });
    fireEvent.change(screen.getByLabelText(/Preço de venda/), {
      target: { value: "15,00" },
    });
    fireEvent.change(screen.getByLabelText(/Preço de custo/), {
      target: { value: "8,00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar Produto" }));

    await waitFor(() => expect(mocks.createProduct).toHaveBeenCalledTimes(1));
    const saved = mocks.createProduct.mock.calls[0][0] as Product;
    expect(saved.name).toBe("Caderno Pautado");
    expect(saved.salePriceCents).toBe(1500);
    expect(saved.costPriceCents).toBe(800);

    await waitFor(() =>
      expect(handleActiveView).toHaveBeenCalledWith("products")
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("na venda, produto novo inline entra como item e salva a venda", async () => {
    mocks.createProduct.mockImplementation(async (product: Product) => {
      mocks.products.push(
        new Product({ ...product.toDTO(), id: "novo-produto-1" })
      );
      return "novo-produto-1";
    });
    mocks.createTransaction.mockResolvedValue(undefined);

    render(
      <CreateTransactionForm handleActiveView={vi.fn()} onClose={vi.fn()} />
    );

    // Tipo padrão: Venda. Busca um produto que não existe.
    fireEvent.change(screen.getByLabelText("Buscar produto"), {
      target: { value: "Caderno" },
    });
    fireEvent.click(screen.getByText('Novo produto "Caderno"'));
    fireEvent.change(screen.getByLabelText("Nome do novo produto"), {
      target: { value: "Caderno Pautado" },
    });
    fireEvent.change(screen.getByLabelText("Preço de venda do novo produto"), {
      target: { value: "15,00" },
    });
    fireEvent.change(screen.getByLabelText("Custo do novo produto"), {
      target: { value: "8,00" },
    });
    fireEvent.change(screen.getByLabelText("Estoque inicial do novo produto"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e usar" }));

    // O produto criado já entra como item da venda.
    await waitFor(() =>
      expect(
        screen.getByLabelText("Quantidade de Caderno Pautado")
      ).toBeInTheDocument()
    );
    expect(screen.getAllByText("R$ 15,00").length).toBeGreaterThan(0);

    // Registro certinho: a forma de pagamento é escolhida antes de salvar.
    fireEvent.change(screen.getByLabelText(/Como o dinheiro entrou/), {
      target: { value: "pix" },
    });
    expect(screen.getByText(/Vai para:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Criar Transação" }));
    await waitFor(() =>
      expect(mocks.createTransaction).toHaveBeenCalledTimes(1)
    );
    const tx = mocks.createTransaction.mock.calls[0][0];
    expect(tx.items).toHaveLength(1);
    expect(tx.items[0].productId).toBe("novo-produto-1");
    expect(tx.items[0].quantity).toBe(1);
    expect(tx.items[0].unitPriceCents).toBe(1500);
    expect(tx.valueCents).toBe(1500);
    expect(tx.paymentMethod).toBe("pix");
  });
});
