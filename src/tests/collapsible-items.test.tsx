import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { CollapsibleItemsList } from "../presenters/components/shared/CollapsibleItemsList";

// O card importa o detalhe, que importa contextos e a config do Firebase;
// o teste não abre o detalhe, então basta um mock leve da config.
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  auth: {},
  db: {},
}));

import TransactionCard from "../presenters/components/sections/transaction/TransactionCard";

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    label: `Produto ${i + 1} × 1`,
    subtotalCents: 1000,
  }));

describe("CollapsibleItemsList", () => {
  it("lista curta mostra tudo sem botão de expandir", () => {
    render(<CollapsibleItemsList rows={rows(3)} />);
    expect(screen.getByText("Produto 3 × 1")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lista longa começa recolhida com 5 itens e expande no toque", () => {
    render(<CollapsibleItemsList rows={rows(8)} />);
    expect(screen.getByText("Produto 5 × 1")).toBeInTheDocument();
    expect(screen.queryByText("Produto 6 × 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Produto 8 × 1")).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", {
      name: /Ver todos os 8 itens \(\+3\)/,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);

    expect(screen.getByText("Produto 6 × 1")).toBeInTheDocument();
    expect(screen.getByText("Produto 8 × 1")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Mostrar menos/ })
    ).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: /Mostrar menos/ }));
    expect(screen.queryByText("Produto 8 × 1")).not.toBeInTheDocument();
  });

  it("rodapé (total) fica visível mesmo recolhido", () => {
    render(
      <CollapsibleItemsList
        rows={rows(8)}
        footer={<div>Total do pedido R$ 80,00</div>}
      />
    );
    expect(screen.getByText("Total do pedido R$ 80,00")).toBeInTheDocument();
  });
});

describe("TransactionCard com muitos itens", () => {
  const items = [
    { productId: "p1", name: "Caderno", quantity: 2, unitPriceCents: 1200 },
    { productId: "p2", name: "Lápis", quantity: 1, unitPriceCents: 300 },
    { productId: "p3", name: "Borracha", quantity: 1, unitPriceCents: 250 },
    { productId: "p4", name: "Régua", quantity: 1, unitPriceCents: 500 },
    { productId: "p5", name: "Cola", quantity: 1, unitPriceCents: 400 },
    { productId: "p6", name: "Tesoura", quantity: 1, unitPriceCents: 900 },
    { productId: "p7", name: "Mochila", quantity: 1, unitPriceCents: 5000 },
    { productId: "p8", name: "Estojo", quantity: 1, unitPriceCents: 1500 },
  ];

  it("linha mostra a prévia compacta, não a lista inteira", () => {
    const tx = new Transaction({
      type: "sale",
      valueCents: 11250,
      items,
      date: "2026-12-18",
    });
    render(<TransactionCard transaction={tx} handleActiveView={vi.fn()} />);
    expect(screen.getByText("2× Caderno e mais 7 itens")).toBeInTheDocument();
    expect(screen.getByText(/8 itens/)).toBeInTheDocument();
    expect(screen.queryByText(/Estojo/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mochila/)).not.toBeInTheDocument();
  });

  it("com cliente, o meta também usa a prévia", () => {
    const tx = new Transaction({
      type: "credit_sale",
      valueCents: 11250,
      items,
      customerName: "Maria",
      date: "2026-12-18",
    });
    render(<TransactionCard transaction={tx} handleActiveView={vi.fn()} />);
    expect(screen.getByText("Maria")).toBeInTheDocument();
    expect(screen.getByText(/2× Caderno e mais 7 itens/)).toBeInTheDocument();
    expect(screen.queryByText(/Estojo/)).not.toBeInTheDocument();
  });
});
