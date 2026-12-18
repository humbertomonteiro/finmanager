// src/tests/product-selector.test.tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Product } from "../domain/entities/Product";
import { ProductSearchInput } from "../presenters/components/sections/product/ProductSearchInput";

const products = [
  new Product({
    id: "1",
    name: "Caderno Pautado",
    code: 101,
    costPriceCents: 800,
    salePriceCents: 1500,
    stock: 20,
    supplier: null,
  }),
  new Product({
    id: "2",
    name: "Lápis de Cor 12 cores",
    code: 102,
    costPriceCents: 600,
    salePriceCents: 1200,
    stock: 3,
    supplier: null,
  }),
  new Product({
    id: "3",
    name: "Borracha Branca",
    code: 103,
    costPriceCents: 100,
    salePriceCents: 250,
    stock: 0,
    supplier: null,
  }),
];

describe("ProductSearchInput", () => {
  it("busca ignorando acentos e seleciona o produto", () => {
    const onSelect = vi.fn();
    render(
      <ProductSearchInput
        products={products}
        onProductSelect={onSelect}
        type="sale"
      />
    );
    const input = screen.getByLabelText("Buscar produto");
    fireEvent.change(input, { target: { value: "lapis" } });
    fireEvent.click(screen.getByText("Lápis de Cor 12 cores"));
    expect(onSelect).toHaveBeenCalledWith(products[1]);
  });

  it("com o campo vazio, mostra os produtos recentes primeiro", () => {
    render(
      <ProductSearchInput
        products={products}
        onProductSelect={vi.fn()}
        type="sale"
        recentIds={["3", "1"]}
      />
    );
    fireEvent.focus(screen.getByLabelText("Buscar produto"));
    expect(screen.getByText("Produtos recentes")).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Borracha Branca");
    expect(options[1]).toHaveTextContent("Caderno Pautado");
  });

  it("cria produto novo inline e já seleciona como item", async () => {
    const created = new Product({
      id: "9",
      name: "Caderno de Desenho",
      code: 109,
      costPriceCents: 1000,
      salePriceCents: 2000,
      stock: 5,
      supplier: null,
    });
    const onCreateProduct = vi.fn(async () => created);
    const onSelect = vi.fn();
    render(
      <ProductSearchInput
        products={products}
        onProductSelect={onSelect}
        onCreateProduct={onCreateProduct}
        type="sale"
      />
    );
    const input = screen.getByLabelText("Buscar produto");
    fireEvent.change(input, { target: { value: "Caderno de Desenho" } });
    fireEvent.click(screen.getByText('Novo produto "Caderno de Desenho"'));

    // Nome vem preenchido com o termo buscado.
    expect(screen.getByLabelText("Nome do novo produto")).toHaveValue(
      "Caderno de Desenho"
    );
    fireEvent.change(screen.getByLabelText("Preço de venda do novo produto"), {
      target: { value: "20,00" },
    });
    fireEvent.change(screen.getByLabelText("Custo do novo produto"), {
      target: { value: "10,00" },
    });
    fireEvent.change(screen.getByLabelText("Estoque inicial do novo produto"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e usar" }));

    await waitFor(() =>
      expect(onCreateProduct).toHaveBeenCalledWith({
        name: "Caderno de Desenho",
        salePriceCents: 2000,
        costPriceCents: 1000,
        stock: 5,
      })
    );
    expect(onSelect).toHaveBeenCalledWith(created);
  });

  it("avisa quando já existe produto com o mesmo nome e oferece usar o cadastrado", async () => {
    const onCreateProduct = vi.fn();
    const onSelect = vi.fn();
    render(
      <ProductSearchInput
        products={products}
        onProductSelect={onSelect}
        onCreateProduct={onCreateProduct}
        type="sale"
      />
    );
    fireEvent.focus(screen.getByLabelText("Buscar produto"));
    fireEvent.click(screen.getByText("Novo produto"));
    fireEvent.change(screen.getByLabelText("Nome do novo produto"), {
      target: { value: "caderno pautado" },
    });
    const hint = await screen.findByText(/Já existe "Caderno Pautado"/);
    fireEvent.click(hint);
    expect(onSelect).toHaveBeenCalledWith(products[0]);
    expect(onCreateProduct).not.toHaveBeenCalled();
  });

  it("não salva com preço de venda menor que o custo", async () => {
    const onCreateProduct = vi.fn();
    render(
      <ProductSearchInput
        products={products}
        onProductSelect={vi.fn()}
        onCreateProduct={onCreateProduct}
        type="sale"
      />
    );
    fireEvent.focus(screen.getByLabelText("Buscar produto"));
    fireEvent.click(screen.getByText("Novo produto"));
    fireEvent.change(screen.getByLabelText("Nome do novo produto"), {
      target: { value: "Caneta Gel" },
    });
    fireEvent.change(screen.getByLabelText("Preço de venda do novo produto"), {
      target: { value: "3,00" },
    });
    fireEvent.change(screen.getByLabelText("Custo do novo produto"), {
      target: { value: "5,00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e usar" }));

    expect(
      await screen.findByText(
        "Preço de venda não pode ser menor que o preço de custo."
      )
    ).toBeInTheDocument();
    expect(onCreateProduct).not.toHaveBeenCalled();
  });
});
