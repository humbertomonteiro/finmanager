// src/domain/services/customerSearch.ts
// Busca de clientes para os formulários de registro: insensível a acentos
// e maiúsculas, por nome ou telefone, com clientes recentes primeiro
// quando o campo está vazio.
import type { Customer } from "../entities/Customer";
import { normalizeNameKey } from "./fiado";

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function nameScore(customer: Customer, queryKey: string): number | null {
  const nameKey = normalizeNameKey(customer.name);
  if (nameKey.startsWith(queryKey)) return 0;
  if (nameKey.split(" ").some((word) => word.startsWith(queryKey))) return 1;
  if (nameKey.includes(queryKey)) return 2;
  return null;
}

function phoneMatches(customer: Customer, queryDigits: string): boolean {
  if (queryDigits.length < 3) return false;
  return onlyDigits(customer.phone ?? "").includes(queryDigits);
}

export interface CustomerSearchOptions {
  /** IDs de clientes usados recentemente, do mais recente para o mais antigo. */
  recentIds?: string[];
  limit?: number;
}

/**
 * Sem termo: clientes recentes primeiro (na ordem de `recentIds`), depois
 * os demais em ordem alfabética. Com termo: nome (início > palavra >
 * contém) antes de telefone; empate resolvido por recência e alfabeto.
 */
export function searchCustomers(
  customers: Customer[],
  query: string,
  options: CustomerSearchOptions = {}
): Customer[] {
  const limit = options.limit ?? 8;
  const recentRank = new Map(
    (options.recentIds ?? []).map((id, index) => [id, index])
  );
  const rankOf = (customer: Customer) =>
    customer.id !== undefined && recentRank.has(customer.id)
      ? recentRank.get(customer.id)!
      : Number.MAX_SAFE_INTEGER;
  const byRecencyThenName = (a: Customer, b: Customer) => {
    const rankDiff = rankOf(a) - rankOf(b);
    if (rankDiff !== 0) return rankDiff;
    return normalizeNameKey(a.name).localeCompare(normalizeNameKey(b.name));
  };

  const queryKey = normalizeNameKey(query);
  const queryDigits = onlyDigits(query);

  if (!queryKey && queryDigits.length === 0) {
    return [...customers].sort(byRecencyThenName).slice(0, limit);
  }

  const scored: { customer: Customer; score: number }[] = [];
  for (const customer of customers) {
    const byName = queryKey ? nameScore(customer, queryKey) : null;
    if (byName !== null) {
      scored.push({ customer, score: byName });
    } else if (phoneMatches(customer, queryDigits)) {
      scored.push({ customer, score: 3 });
    }
  }

  return scored
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return byRecencyThenName(a.customer, b.customer);
    })
    .slice(0, limit)
    .map((entry) => entry.customer);
}

/** Cliente já cadastrado com o mesmo nome (ignorando acentos/caixa)? */
export function findCustomerByName(
  customers: Customer[],
  name: string
): Customer | undefined {
  const key = normalizeNameKey(name);
  if (!key) return undefined;
  return customers.find((c) => normalizeNameKey(c.name) === key);
}

export interface RecentCustomerSource {
  customerId?: string;
  /** Data civil (AAAA-MM-DD) ou ISO usada para ordenar a recência. */
  dateKey: string;
}

/**
 * IDs de clientes ordenados pela atividade mais recente (transações,
 * pedidos…), do mais recente para o mais antigo, sem repetir.
 */
export function rankRecentCustomerIds(
  sources: RecentCustomerSource[],
  limit = 8
): string[] {
  const latestByCustomer = new Map<string, string>();
  for (const source of sources) {
    if (!source.customerId) continue;
    const current = latestByCustomer.get(source.customerId);
    if (!current || source.dateKey > current) {
      latestByCustomer.set(source.customerId, source.dateKey);
    }
  }
  return [...latestByCustomer.entries()]
    .sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0))
    .slice(0, limit)
    .map(([id]) => id);
}
