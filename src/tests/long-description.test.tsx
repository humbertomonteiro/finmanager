import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Transaction } from "../domain/entities/Transaction";

// O card importa o detalhe, que importa contextos e a config do Firebase.
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  auth: {},
  db: {},
}));
vi.mock("../presenters/contexts/TransactionContext", () => ({
  useTransaction: () => ({ deleteTransaction: vi.fn() }),
}));
vi.mock("../presenters/contexts/ClosingContext", () => ({
  useClosing: () => ({ isLocked: () => false, fetchClosings: vi.fn() }),
}));
vi.mock("../presenters/contexts/CustomerContext", () => ({
  useCustomer: () => ({ customers: [] }),
}));
vi.mock("../presenters/contexts/SettingsContext", () => ({
  useSettings: () => ({ settings: { pixKey: "" } }),
}));

import TransactionCard from "../presenters/components/sections/transaction/TransactionCard";

const LONG_DESCRIPTION =
  "Pagamento ao fornecedor referente à compra de material gráfico do mês, " +
  "incluindo papel fotográfico, tinta para impressora, copos personalizados " +
  "para o pedido da festa junina da escola e reposição de estoque da lojinha " +
  "conforme nota combinada no grupo, com vencimento prorrogado por acordo verbal.";

describe("descrição longa em lista", () => {
  it("tem mais de 200 caracteres no cenário", () => {
    expect(LONG_DESCRIPTION.length).toBeGreaterThan(200);
  });

  it("linha usa o truncamento de 2 linhas e mantém valor e selo", () => {
    const tx = new Transaction({
      type: "payment",
      valueCents: 12345,
      description: LONG_DESCRIPTION,
      date: "2026-12-18",
      paymentMethod: "pix",
    });
    render(<TransactionCard transaction={tx} handleActiveView={vi.fn()} />);

    const title = screen.getByText(LONG_DESCRIPTION);
    // fm-row-title carrega o clamp de 2 linhas com reticências (index.css):
    // a linha nunca cresce além disso, em nenhuma largura.
    expect(title).toHaveClass("fm-row-title");
    expect(screen.getByText(/123,45/)).toBeInTheDocument();
    expect(screen.getByText("Pagamento")).toBeInTheDocument();
  });

  it("descrição completa aparece no detalhe ao tocar", () => {
    const tx = new Transaction({
      type: "payment",
      valueCents: 12345,
      description: LONG_DESCRIPTION,
      date: "2026-12-18",
      paymentMethod: "pix",
    });
    render(<TransactionCard transaction={tx} handleActiveView={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Pagamento/ }));

    // No detalhe, o texto inteiro fica visível (sem truncamento).
    const occurrences = screen.getAllByText(LONG_DESCRIPTION);
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
    const detailText = occurrences.find(
      (el) => !el.classList.contains("fm-row-title")
    );
    expect(detailText).toBeTruthy();
    expect(detailText?.textContent).toBe(LONG_DESCRIPTION);
  });
});
