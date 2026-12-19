import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PaymentPlaceField } from "../presenters/components/shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../presenters/components/shared/PaymentPlaceField/paymentSelection";
import type { MoneyPlace } from "../domain/entities/MoneyTransfer";

function Harness({
  direction = "in",
  suggestion,
}: {
  direction?: "in" | "out";
  suggestion?: {
    method: "pix" | "dinheiro" | "cartao" | "outro";
    place: MoneyPlace;
    reason: string;
  } | null;
}) {
  const [method, setMethod] = useState<PaymentSelectionMethod>("");
  const [moneyPlace, setMoneyPlace] = useState<MoneyPlace | "">("");
  const error = paymentSelectionError(method, moneyPlace);
  return (
    <div>
      <PaymentPlaceField
        id="pay-method"
        label="Como o dinheiro entrou? *"
        method={method}
        onMethodChange={setMethod}
        moneyPlace={moneyPlace}
        onMoneyPlaceChange={setMoneyPlace}
        direction={direction}
        suggestion={suggestion}
      />
      <button type="button" disabled={error !== null}>
        Salvar
      </button>
      <span data-testid="money-place">
        {moneyPlaceForSelection(method, moneyPlace) ?? "sem-lugar-manual"}
      </span>
    </div>
  );
}

describe("PaymentPlaceField", () => {
  it("começa sem escolha e não deixa salvar", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(
      screen.getByText(/Escolha a forma para salvar/)
    ).toBeInTheDocument();
  });

  it("Pix mostra 'Vai para: Conta' e libera salvar", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText(/Como o dinheiro entrou/), {
      target: { value: "pix" },
    });
    expect(screen.getByText(/Vai para:/)).toBeInTheDocument();
    expect(screen.getByText("Conta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
    expect(screen.getByTestId("money-place")).toHaveTextContent(
      "sem-lugar-manual"
    );
  });

  it("dinheiro em compra mostra 'Sai de: Gaveta'", () => {
    render(<Harness direction="out" />);
    fireEvent.change(screen.getByLabelText(/Como o dinheiro entrou/), {
      target: { value: "dinheiro" },
    });
    expect(screen.getByText(/Sai de:/)).toBeInTheDocument();
    expect(screen.getByText("Gaveta")).toBeInTheDocument();
  });

  it("'outro' pede o lugar com botões e só libera depois da escolha", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText(/Como o dinheiro entrou/), {
      target: { value: "outro" },
    });
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Maquininha" }));
    expect(screen.getByText(/Vai para:/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
    expect(screen.getByTestId("money-place")).toHaveTextContent("maquininha");
  });

  it("sugestão só entra com um toque em 'Usar sugestão'", () => {
    render(
      <Harness
        suggestion={{
          method: "pix",
          place: "conta",
          reason: "A descrição menciona Pix ou transferência.",
        }}
      />
    );
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: /Usar sugestão: Pix → Conta/ })
    );
    expect(screen.getByText(/Vai para:/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });
});
