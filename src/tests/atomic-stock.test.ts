import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Firestore falso com semântica de transação: as escritas preparadas só
 * são aplicadas se a função da transação terminar sem erro — igual ao
 * runTransaction real. É isso que permite provar a atomicidade.
 */
const fake = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  let autoId = 0;

  const DELETE_FIELD = Symbol("deleteField");
  const applyUpdate = (path: string, data: Record<string, unknown>) => {
    const next = { ...(store.get(path) ?? {}) };
    for (const [key, value] of Object.entries(data)) {
      if (value === DELETE_FIELD) delete next[key];
      else next[key] = value;
    }
    store.set(path, next);
  };

  const snapshot = (path: string, id: string) => {
    const data = store.get(path);
    return {
      id,
      ref: { id, path },
      exists: () => data !== undefined,
      data: () => data,
    };
  };

  return {
    store,
    reset() {
      store.clear();
      autoId = 0;
    },
    seed(path: string, data: Record<string, unknown>) {
      store.set(path, data);
    },
    doc: (_db: unknown, col?: unknown, id?: string) => {
      // doc(collectionRef) — um único argumento, gera id novo.
      if (col === undefined && typeof _db === "object" && _db !== null && "name" in _db) {
        const name = (_db as { name: string }).name;
        autoId += 1;
        return { id: `auto-${autoId}`, path: `${name}/auto-${autoId}` };
      }
      if (typeof col === "object" && col !== null) {
        const name = (col as { name: string }).name;
        autoId += 1;
        return { id: `auto-${autoId}`, path: `${name}/auto-${autoId}` };
      }
      return { id: id ?? "novo", path: `${col}/${id ?? "novo"}` };
    },
    collection: (_db: unknown, name: string) => ({ name }),
    where: (...args: unknown[]) => ({ where: args }),
    query: (...args: unknown[]) => ({ query: args }),
    getDoc: async (ref: { id: string; path: string }) => snapshot(ref.path, ref.id),
    getDocs: async () => ({ docs: [] }),
    getDocsFromCache: async () => ({ docs: [] }),
    orderBy: (...args: unknown[]) => ({ orderBy: args }),
    onSnapshot: (_q: unknown, onData: (snap: { docs: never[] }) => void) => {
      onData({ docs: [] });
      return () => {};
    },
    deleteField: () => DELETE_FIELD,
    setDoc: async (ref: { path: string }, data: Record<string, unknown>) => {
      store.set(ref.path, data);
    },
    deleteDoc: async (ref: { path: string }) => {
      store.delete(ref.path);
    },
    runTransaction: async (
      _db: unknown,
      fn: (tx: {
        get: (ref: { id: string; path: string }) => Promise<unknown>;
        set: (ref: { path: string }, data: Record<string, unknown>) => void;
        delete: (ref: { path: string }) => void;
      }) => Promise<unknown>
    ) => {
      const staged: Array<() => void> = [];
      const tx = {
        get: async (ref: { id: string; path: string }) => snapshot(ref.path, ref.id),
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          staged.push(() => store.set(ref.path, data));
        },
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          staged.push(() => applyUpdate(ref.path, data));
        },
        delete: (ref: { path: string }) => {
          staged.push(() => store.delete(ref.path));
        },
      };
      const result = await fn(tx);
      for (const apply of staged) apply();
      return result;
    },
  };
});

vi.mock("firebase/firestore", () => fake);
vi.mock("../infrastructure/config/firebaseConfig", () => ({ db: {}, auth: {} }));

import { Transaction } from "../domain/entities/Transaction";
import { TransactionRepository } from "../infrastructure/repositories/FirebaseTransactionRepository";

const productData = (stock: number) => ({
  name: "Caderno pautado",
  code: 101,
  costPriceCents: 650,
  salePriceCents: 1200,
  supplier: "Papelaria Central",
  stock,
  userId: "dono-1",
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
});

const sale = (quantity: number, extra: Record<string, unknown> = {}) =>
  new Transaction({
    type: "sale",
    valueCents: quantity * 1200,
    items: [
      { productId: "p1", name: "Caderno pautado", quantity, unitPriceCents: 1200 },
    ],
    date: "2026-12-10",
    paymentMethod: "pix",
    ...extra,
  } as never);

describe("estoque atômico (runTransaction)", () => {
  beforeEach(() => fake.reset());

  it("venda baixa o estoque e grava snapshot de custo na mesma operação", async () => {
    fake.seed("products/p1", productData(10));
    const repo = new TransactionRepository(() => "dono-1");
    const id = await repo.createWithStock(sale(3));

    expect(fake.store.get("products/p1")?.stock).toBe(7);
    const saved = fake.store.get(`transactions/${id}`);
    expect(saved?.valueCents).toBe(3600);
    expect(saved?.userId).toBe("dono-1");
    expect(saved).not.toHaveProperty("value");
    const items = saved?.items as Array<Record<string, unknown>>;
    expect(items[0].unitCostCents).toBe(650);
    expect(items[0]).not.toHaveProperty("unitPrice");
  });

  it("estoque insuficiente falha sem nenhuma escrita parcial", async () => {
    fake.seed("products/p1", productData(2));
    const repo = new TransactionRepository(() => "dono-1");
    await expect(repo.createWithStock(sale(5))).rejects.toThrow(
      /Estoque insuficiente/
    );
    expect(fake.store.get("products/p1")?.stock).toBe(2);
    expect([...fake.store.keys()].filter((k) => k.startsWith("transactions/"))).toHaveLength(0);
  });

  it("edição ajusta o estoque pelo delta e preserva o recebido do fiado", async () => {
    fake.seed("products/p1", productData(10));
    const repo = new TransactionRepository(() => "dono-1");
    const creditId = await repo.createWithStock(
      new Transaction({
        type: "credit_sale",
        valueCents: 2400,
        items: [
          { productId: "p1", name: "Caderno pautado", quantity: 2, unitPriceCents: 1200 },
        ],
        customerName: "Maria",
        date: "2026-12-10",
      })
    );
    expect(fake.store.get("products/p1")?.stock).toBe(8);
    await repo.markAsPaid(creditId, "pix");

    // Edita para 4 unidades: baixa mais 2. O pagamento registrado (2640)
    // é preservado; a diferença do novo total fica em aberto.
    await repo.updateWithStock(
      new Transaction({
        id: creditId,
        type: "credit_sale",
        valueCents: 4800,
        items: [
          { productId: "p1", name: "Caderno pautado", quantity: 4, unitPriceCents: 1200 },
        ],
        customerName: "Maria",
        date: "2026-12-10",
      })
    );
    expect(fake.store.get("products/p1")?.stock).toBe(6);
    const saved = fake.store.get(`transactions/${creditId}`);
    expect(saved?.valueCents).toBe(5280); // 4800 + 10%
    expect(saved?.markupCents).toBe(480);
    expect(saved?.paidAmountCents).toBe(2640);
    expect(saved?.isPaid).toBe(false); // restam 2640 em aberto
    const payments = [...fake.store.entries()].filter(([k]) =>
      k.startsWith("creditPayments/")
    );
    expect(payments).toHaveLength(1);
    expect(payments[0][1].amountCents).toBe(2640);
  });

  it("exclusão de venda devolve o estoque", async () => {
    fake.seed("products/p1", productData(10));
    const repo = new TransactionRepository(() => "dono-1");
    const id = await repo.createWithStock(sale(4));
    expect(fake.store.get("products/p1")?.stock).toBe(6);
    await repo.deleteWithStock(id);
    expect(fake.store.get("products/p1")?.stock).toBe(10);
    expect(fake.store.has(`transactions/${id}`)).toBe(false);
  });

  it("compra entra no estoque e atualiza preços na mesma operação", async () => {
    fake.seed("products/p1", productData(10));
    const repo = new TransactionRepository(() => "dono-1");
    await repo.createWithStock(
      new Transaction({
        type: "purchase",
        valueCents: 14000,
        items: [
          { productId: "p1", name: "Caderno pautado", quantity: 20, unitPriceCents: 700 },
        ],
        date: "2026-12-10",
      }),
      [{ productId: "p1", costPriceCents: 700, salePriceCents: 1300 }]
    );
    const product = fake.store.get("products/p1");
    expect(product?.stock).toBe(30);
    expect(product?.costPriceCents).toBe(700);
    expect(product?.salePriceCents).toBe(1300);
  });

  it("produto de outra conta não é tocado", async () => {
    fake.seed("products/p1", { ...productData(10), userId: "outra" });
    const repo = new TransactionRepository(() => "dono-1");
    await expect(repo.createWithStock(sale(1))).rejects.toThrow();
    expect(fake.store.get("products/p1")?.stock).toBe(10);
  });
});
