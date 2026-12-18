import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CollapsibleSection } from "../presenters/components/shared/CollapsibleSection";

describe("seção recolhível", () => {
  it("começa recolhida com o resumo visível e abre ao tocar no cabeçalho", () => {
    render(
      <CollapsibleSection title="Detalhes do período" summary="Lucro R$ 10,00">
        <p>Conteúdo detalhado</p>
      </CollapsibleSection>
    );

    const head = screen.getByRole("button", { name: /Detalhes do período/ });
    expect(head).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Lucro R$ 10,00")).toBeInTheDocument();
    expect(screen.queryByText("Conteúdo detalhado")).not.toBeInTheDocument();

    fireEvent.click(head);
    expect(head).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Conteúdo detalhado")).toBeInTheDocument();

    fireEvent.click(head);
    expect(head).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Conteúdo detalhado")).not.toBeInTheDocument();
  });

  it("respeita defaultOpen", () => {
    render(
      <CollapsibleSection title="Caixa de hoje" summary="R$ 50,00" defaultOpen>
        <p>Esperado na gaveta</p>
      </CollapsibleSection>
    );
    expect(screen.getByText("Esperado na gaveta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Caixa de hoje/ })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });
});
