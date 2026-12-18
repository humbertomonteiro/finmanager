import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateField } from "../presenters/components/shared/DateField";

describe("DateField", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exibe dd/mm/aaaa, mascara a digitação e emite a data civil", () => {
    const onChange = vi.fn();
    const onValidityChange = vi.fn();
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={onChange}
        onValidityChange={onValidityChange}
        required
      />
    );

    const input = screen.getByLabelText("Data");
    expect(input).toHaveValue("18/12/2026");
    expect(input).toHaveAttribute("inputmode", "numeric");

    fireEvent.change(input, { target: { value: "31122026" } });

    expect(input).toHaveValue("31/12/2026");
    expect(onChange).toHaveBeenCalledWith("2026-12-31");
    expect(onValidityChange).toHaveBeenLastCalledWith(true);
  });

  it("não emite data inválida, mostra o erro e bloqueia pela validade do campo", () => {
    const onChange = vi.fn();
    const onValidityChange = vi.fn();
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={onChange}
        onValidityChange={onValidityChange}
        required
      />
    );

    const input = screen.getByLabelText("Data") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "31022026" } });

    expect(input).toHaveValue("31/02/2026");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Dia inválido para fevereiro de 2026."
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(onValidityChange).toHaveBeenLastCalledWith(false);
    expect(input.validity.customError).toBe(true);
    expect(input.validationMessage).toBe(
      "Dia inválido para fevereiro de 2026."
    );
  });

  it("mostra erro de digitação parcial ao sair do campo", () => {
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={vi.fn()}
        required
      />
    );

    const input = screen.getByLabelText("Data");
    fireEvent.change(input, { target: { value: "1812" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.blur(input);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Complete a data no formato dd/mm/aaaa."
    );
  });

  it("permite limpar um campo opcional e sincroniza mudanças externas", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={onChange}
      />
    );

    const input = screen.getByLabelText("Data");
    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).toHaveBeenCalledWith("");

    rerender(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2027-01-05"
        onChange={onChange}
      />
    );
    expect(input).toHaveValue("05/01/2027");
  });

  it("abre o calendário, navega entre meses e seleciona um dia", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T15:00:00.000Z"));
    const onChange = vi.fn();
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={onChange}
        required
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Abrir calendário/ }));
    expect(screen.getByRole("dialog", { name: "Escolher data" })).toBeInTheDocument();
    expect(screen.getByText(/dezembro de 2026/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "18 de dezembro de 2026" })
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
    expect(screen.getByText(/janeiro de 2027/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "5 de janeiro de 2027" }));

    expect(onChange).toHaveBeenCalledWith("2027-01-05");
    expect(screen.queryByRole("dialog", { name: "Escolher data" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Data")).toHaveValue("05/01/2027");
  });

  it("desabilita dias fora dos limites no calendário", () => {
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        min="2026-12-10"
        max="2026-12-20"
        onChange={vi.fn()}
        required
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Abrir calendário/ }));
    expect(screen.getByRole("button", { name: "9 de dezembro de 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "10 de dezembro de 2026" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "21 de dezembro de 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mês anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Próximo mês" })).toBeDisabled();
  });

  it("respeita o estado desabilitado", () => {
    render(
      <DateField
        id="data"
        ariaLabel="Data"
        value="2026-12-18"
        onChange={vi.fn()}
        disabled
      />
    );

    expect(screen.getByLabelText("Data")).toBeDisabled();
    expect(screen.getByRole("button", { name: /Abrir calendário/ })).toBeDisabled();
  });
});
