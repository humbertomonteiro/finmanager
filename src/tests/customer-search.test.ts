// src/tests/customer-search.test.ts
import { describe, expect, it } from "vitest";
import { Customer } from "../domain/entities/Customer";
import {
  findCustomerByName,
  rankRecentCustomerIds,
  searchCustomers,
} from "../domain/services/customerSearch";

function customer(id: string, name: string, phone?: string): Customer {
  return new Customer({ id, name, phone });
}

const customers = [
  customer("1", "João Pedro Santos", "85 99999-0001"),
  customer("2", "Maria José Lima", "85 98888-0002"),
  customer("3", "Ana Beatriz Souza"),
  customer("4", "Joana D'Arc Melo", "85 97777-0004"),
  customer("5", "Carlos Eduardo", "85 96666-0005"),
];

describe("searchCustomers", () => {
  it("encontra por nome ignorando acentos e maiúsculas", () => {
    expect(searchCustomers(customers, "joao").map((c) => c.id)).toEqual(["1"]);
    expect(searchCustomers(customers, "JOSE").map((c) => c.id)).toEqual(["2"]);
    expect(searchCustomers(customers, "d'arc").map((c) => c.id)).toEqual(["4"]);
  });

  it("prioriza início do nome, depois início de palavra, depois contém", () => {
    const list = [
      customer("a", "Maria Joana"),
      customer("b", "Joana Silva"),
      customer("c", "Ana Joana Paula"),
    ];
    // "joana": b começa o nome; a e c começam uma palavra (ordem alfabética)
    expect(searchCustomers(list, "joana").map((c) => c.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("encontra por telefone com ou sem formatação", () => {
    expect(searchCustomers(customers, "99999").map((c) => c.id)).toEqual(["1"]);
    expect(searchCustomers(customers, "85 98888").map((c) => c.id)).toEqual(["2"]);
    expect(searchCustomers(customers, "(85) 96666-0005").map((c) => c.id)).toEqual([
      "5",
    ]);
  });

  it("sem termo, mostra recentes primeiro e depois ordem alfabética", () => {
    const result = searchCustomers(customers, "", {
      recentIds: ["5", "2"],
    });
    expect(result.map((c) => c.id)).toEqual(["5", "2", "3", "4", "1"]);
  });

  it("respeita o limite de resultados", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      customer(String(i), `Cliente ${String(i).padStart(2, "0")}`)
    );
    expect(searchCustomers(many, "cliente")).toHaveLength(8);
    expect(searchCustomers(many, "", { limit: 3 })).toHaveLength(3);
  });

  it("retorna vazio quando nada combina", () => {
    expect(searchCustomers(customers, "zzz")).toEqual([]);
  });
});

describe("findCustomerByName", () => {
  it("detecta duplicado ignorando acentos e caixa", () => {
    expect(findCustomerByName(customers, "joao pedro santos")?.id).toBe("1");
    expect(findCustomerByName(customers, "  MARIA JOSÉ LIMA ")?.id).toBe("2");
    expect(findCustomerByName(customers, "João Pedro")).toBeUndefined();
  });
});

describe("rankRecentCustomerIds", () => {
  it("ordena pela atividade mais recente, sem repetir", () => {
    const ids = rankRecentCustomerIds([
      { customerId: "1", dateKey: "2026-12-01" },
      { customerId: "2", dateKey: "2026-12-10" },
      { customerId: "1", dateKey: "2026-12-05" },
      { customerId: undefined, dateKey: "2026-12-12" },
      { customerId: "3", dateKey: "2026-11-20" },
    ]);
    expect(ids).toEqual(["2", "1", "3"]);
  });
});
