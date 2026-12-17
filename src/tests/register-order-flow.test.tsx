// src/tests/register-order-flow.test.tsx
// Fluxo do botão '+': tipo "Pedido" abre o formulário de pedido, com busca
// de cliente e cadastro rápido inline; o pedido nasce aguardando sinal.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Customer } from "../domain/entities/Customer";
import { createGraphicOrder } from "../domain/entities/GraphicOrder";

const mocks = vi.hoisted(() => ({
  createOrder: vi.fn(),
  createCustomer: vi.fn(),
  createTransaction: vi.fn(),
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
    products: [],
    fetchProducts: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/CustomerContext", () => ({
  useCustomer: () => ({
    customers: [
      new Customer({
        id: "1",
        name: "João Pedro Santos",
        phone: "85 99999-0001",
      }),
    ],
    createCustomer: mocks.createCustomer,
    fetchCustomers: vi.fn(async () => {}),
    updateCustomer: vi.fn(async () => {}),
    deleteCustomer: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/OrderContext", () => ({
  useOrders: () => ({
    orders: [],
    orderPayments: [],
    createOrder: mocks.createOrder,
    updateOrder: vi.fn(async () => {}),
  }),
}));

vi.mock("../presenters/contexts/SettingsContext", () => ({
  useSettings: () => ({
    settings: { creditMarkupPercentage: 10 },
  }),
}));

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

describe("botão '+' → Pedido", () => {
  it("abre o formulário de pedido, cadastra cliente inline e cria aguardando sinal", async () => {
    mocks.createCustomer.mockResolvedValue("novo-cliente-1");
    mocks.createOrder.mockImplementation(async (input) => ({
      order: createGraphicOrder(input.order),
    }));

    const handleActiveView = vi.fn();
    const onClose = vi.fn();
    render(
      <CreateTransactionForm
        handleActiveView={handleActiveView}
        onClose={onClose}
      />
    );

    // Tipo "Pedido" ao lado dos tipos de transação.
    fireEvent.click(screen.getByRole("button", { name: /Pedido/ }));
    expect(screen.getByLabelText("Descrição do pedido")).toBeInTheDocument();

    // Cliente novo, cadastrado na hora pelo seletor.
    fireEvent.change(screen.getByLabelText("Buscar cliente"), {
      target: { value: "Fernanda" },
    });
    fireEvent.click(screen.getByText('Novo cliente "Fernanda"'));
    fireEvent.change(screen.getByLabelText("Nome do novo cliente"), {
      target: { value: "Fernanda Costa" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e usar" }));
    await waitFor(() =>
      expect(mocks.createCustomer).toHaveBeenCalledTimes(1)
    );

    fireEvent.change(screen.getByLabelText("Descrição do pedido"), {
      target: { value: "20 copos personalizados" },
    });
    fireEvent.change(screen.getByLabelText("Valor total (R$)"), {
      target: { value: "150,00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar pedido" }));

    await waitFor(() => expect(mocks.createOrder).toHaveBeenCalledTimes(1));
    const input = mocks.createOrder.mock.calls[0][0];
    expect(input.order.customerId).toBe("novo-cliente-1");
    expect(input.order.customerName).toBe("Fernanda Costa");
    expect(input.order.totalCents).toBe(15000);
    expect(input.deposit).toBeUndefined();

    // Sem sinal, o pedido criado nasce aguardando sinal.
    const created = createGraphicOrder(input.order);
    expect(created.isWaitingDeposit).toBe(true);
    expect(created.canStartProduction()).toBe(false);

    // Depois de salvar, vai para a tela de pedidos.
    await waitFor(() =>
      expect(handleActiveView).toHaveBeenCalledWith("orders")
    );
  });

  it("venda à vista também oferece o seletor de cliente (opcional)", async () => {
    mocks.createTransaction.mockResolvedValue(undefined);
    render(
      <CreateTransactionForm
        handleActiveView={vi.fn()}
        onClose={vi.fn()}
      />
    );
    // Tipo padrão é Venda: seletor aparece como opcional.
    expect(screen.getByText("Cliente (opcional)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Buscar cliente"), {
      target: { value: "joao" },
    });
    fireEvent.click(screen.getByText("João Pedro Santos"));
    expect(screen.getByText(/85 99999-0001/)).toBeInTheDocument();
  });
});
