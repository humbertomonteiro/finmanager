// src/tests/customer-selector.test.tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Customer } from "../domain/entities/Customer";
import { CustomerSearchInput } from "../presenters/components/sections/customer/CustomerSearchInput";

const customers = [
  new Customer({ id: "1", name: "João Pedro Santos", phone: "85 99999-0001" }),
  new Customer({ id: "2", name: "Maria José Lima", phone: "85 98888-0002" }),
  new Customer({ id: "3", name: "Ana Beatriz Souza" }),
];

describe("CustomerSearchInput", () => {
  it("busca ignorando acentos e seleciona o cliente", () => {
    const onSelect = vi.fn();
    render(
      <CustomerSearchInput
        customers={customers}
        selectedCustomer={null}
        onCustomerSelect={onSelect}
      />
    );
    const input = screen.getByLabelText("Buscar cliente");
    fireEvent.change(input, { target: { value: "joao" } });
    fireEvent.click(screen.getByText("João Pedro Santos"));
    expect(onSelect).toHaveBeenCalledWith(customers[0]);
  });

  it("com o campo vazio, mostra os clientes recentes primeiro", () => {
    render(
      <CustomerSearchInput
        customers={customers}
        selectedCustomer={null}
        onCustomerSelect={vi.fn()}
        recentIds={["3", "1"]}
      />
    );
    fireEvent.focus(screen.getByLabelText("Buscar cliente"));
    expect(screen.getByText("Clientes recentes")).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Ana Beatriz Souza");
    expect(options[1]).toHaveTextContent("João Pedro Santos");
  });

  it("cria cliente novo inline e já deixa selecionado", async () => {
    const created = new Customer({
      id: "9",
      name: "Fernanda Costa",
      phone: "85 91111-0009",
    });
    const onCreateCustomer = vi.fn(async () => created);
    const onSelect = vi.fn();
    render(
      <CustomerSearchInput
        customers={customers}
        selectedCustomer={null}
        onCustomerSelect={onSelect}
        onCreateCustomer={onCreateCustomer}
      />
    );
    const input = screen.getByLabelText("Buscar cliente");
    fireEvent.change(input, { target: { value: "Fernanda" } });
    fireEvent.click(screen.getByText('Novo cliente "Fernanda"'));

    // Nome vem preenchido com o termo buscado; telefone é opcional.
    expect(screen.getByLabelText("Nome do novo cliente")).toHaveValue(
      "Fernanda"
    );
    fireEvent.change(screen.getByLabelText("Nome do novo cliente"), {
      target: { value: "Fernanda Costa" },
    });
    fireEvent.change(screen.getByLabelText("Telefone do novo cliente"), {
      target: { value: "85 91111-0009" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e usar" }));

    await waitFor(() =>
      expect(onCreateCustomer).toHaveBeenCalledWith(
        "Fernanda Costa",
        "85 91111-0009"
      )
    );
    expect(onSelect).toHaveBeenCalledWith(created);
  });

  it("avisa quando já existe cliente com o mesmo nome e oferece usar o cadastrado", async () => {
    const onCreateCustomer = vi.fn();
    const onSelect = vi.fn();
    render(
      <CustomerSearchInput
        customers={customers}
        selectedCustomer={null}
        onCustomerSelect={onSelect}
        onCreateCustomer={onCreateCustomer}
      />
    );
    fireEvent.focus(screen.getByLabelText("Buscar cliente"));
    fireEvent.click(screen.getByText("Novo cliente"));
    fireEvent.change(screen.getByLabelText("Nome do novo cliente"), {
      target: { value: "joao pedro santos" },
    });
    const hint = await screen.findByText(/Já existe "João Pedro Santos"/);
    fireEvent.click(hint);
    expect(onSelect).toHaveBeenCalledWith(customers[0]);
    expect(onCreateCustomer).not.toHaveBeenCalled();
  });
});
