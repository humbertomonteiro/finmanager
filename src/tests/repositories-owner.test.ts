import { beforeEach, describe, expect, it, vi } from "vitest";

const firestore = vi.hoisted(() => {
  const calls: Record<string, unknown[][]> = {
    setDoc: [],
    updateDoc: [],
    deleteDoc: [],
    where: [],
  };
  let docsById = new Map<string, Record<string, unknown>>();
  let allDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

  class Timestamp {
    constructor(private readonly d: Date) {}
    toDate() {
      return this.d;
    }
  }

  return {
    calls,
    Timestamp,
    reset() {
      calls.setDoc = [];
      calls.updateDoc = [];
      calls.deleteDoc = [];
      calls.where = [];
      docsById = new Map();
      allDocs = [];
    },
    seed(id: string, data: Record<string, unknown>) {
      docsById.set(id, data);
      allDocs.push({ id, data });
    },
    doc: (_db: unknown, _col: string, id?: string) => ({
      id: id ?? "novo-id",
      path: `${_col}/${id ?? "novo-id"}`,
    }),
    collection: (_db: unknown, name: string) => ({ name }),
    where: (...args: unknown[]) => {
      calls.where.push(args);
      return { where: args };
    },
    query: (...args: unknown[]) => ({ query: args }),
    getDoc: async (ref: { id: string }) => {
      const data = docsById.get(ref.id);
      return {
        exists: () => data !== undefined,
        id: ref.id,
        data: () => data,
      };
    },
    getDocs: async () => ({
      docs: allDocs.map((d) => ({ id: d.id, data: () => d.data })),
    }),
    getDocsFromCache: async () => ({
      docs: allDocs.map((d) => ({ id: d.id, data: () => d.data })),
    }),
    orderBy: (...args: unknown[]) => ({ orderBy: args }),
    onSnapshot: (
      _q: unknown,
      onData: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void
    ) => {
      onData({
        docs: allDocs.map((d) => ({ id: d.id, data: () => d.data })),
      });
      return () => {};
    },
    deleteField: () => Symbol("deleteField"),
    setDoc: async (...args: unknown[]) => {
      calls.setDoc.push(args);
    },
    updateDoc: async (...args: unknown[]) => {
      calls.updateDoc.push(args);
    },
    deleteDoc: async (...args: unknown[]) => {
      calls.deleteDoc.push(args);
    },
    runTransaction: async (
      _db: unknown,
      fn: (tx: {
        get: (ref: { id: string }) => Promise<unknown>;
        set: (ref: { id: string }, data: Record<string, unknown>) => void;
      }) => Promise<unknown>
    ) => {
      const tx = {
        get: async (ref: { id: string }) => {
          const data = docsById.get(ref.id);
          return {
            exists: () => data !== undefined,
            id: ref.id,
            ref,
            data: () => data,
          };
        },
        set: (ref: { id: string }, data: Record<string, unknown>) => {
          calls.setDoc.push([ref, data]);
          docsById.set(ref.id, data);
        },
        update: (ref: { id: string }, data: Record<string, unknown>) => {
          calls.updateDoc.push([ref, data]);
          docsById.set(ref.id, { ...(docsById.get(ref.id) ?? {}), ...data });
        },
      };
      return fn(tx);
    },
    writeBatch: () => ({
      set: (ref: { id: string }, data: Record<string, unknown>) => {
        calls.setDoc.push([ref, data]);
        docsById.set(ref.id, data);
      },
      update: (ref: { id: string }, data: Record<string, unknown>) => {
        calls.updateDoc.push([ref, data]);
        docsById.set(ref.id, { ...(docsById.get(ref.id) ?? {}), ...data });
      },
      delete: (ref: { id: string }) => {
        calls.deleteDoc.push([ref]);
        docsById.delete(ref.id);
      },
      commit: async () => {},
    }),
  };
});

vi.mock("firebase/firestore", () => firestore);
vi.mock("../infrastructure/config/firebaseConfig", () => ({
  db: {},
  auth: {},
}));

import { Product } from "../domain/entities/Product";
import { Transaction } from "../domain/entities/Transaction";
import { ProductRepository } from "../infrastructure/repositories/FirebaseProductRepository";
import { TransactionRepository } from "../infrastructure/repositories/FirebaseTransactionRepository";

const makeProduct = (extra: Record<string, unknown> = {}) =>
  new Product({
    name: "Caderno pautado",
    code: 1,
    costPrice: 5,
    salePrice: 10,
    supplier: "Papelaria Central",
    stock: 20,
    ...extra,
  } as never);

describe("repositórios com dono", () => {
  beforeEach(() => firestore.reset());

  it("recusa qualquer operação sem login", async () => {
    const repo = new ProductRepository(() => null);
    await expect(repo.getAll()).rejects.toThrow(/estar logado/);
    await expect(repo.save(makeProduct())).rejects.toThrow(/estar logado/);
    await expect(repo.delete("p1")).rejects.toThrow(/estar logado/);
  });

  it("grava userId da sessão ao salvar", async () => {
    const repo = new ProductRepository(() => "dono-1");
    await repo.save(makeProduct());
    expect(firestore.calls.setDoc).toHaveLength(1);
    const payload = firestore.calls.setDoc[0][1] as Record<string, unknown>;
    expect(payload.userId).toBe("dono-1");
  });

  it("recusa salvar entidade de outra conta", async () => {
    const repo = new ProductRepository(() => "dono-1");
    await expect(repo.save(makeProduct({ userId: "outra" }))).rejects.toThrow(
      /outra conta/
    );
    expect(firestore.calls.setDoc).toHaveLength(0);
  });

  it("lista filtrando por userId", async () => {
    const repo = new ProductRepository(() => "dono-1");
    await repo.getAll();
    expect(firestore.calls.where).toContainEqual(["userId", "==", "dono-1"]);
  });

  it("getById devolve null para documento de outra conta", async () => {
    firestore.seed("p9", {
      name: "Caneta",
      code: 2,
      costPrice: 1,
      salePrice: 3,
      supplier: "X",
      stock: 5,
      userId: "outra-conta",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const repo = new ProductRepository(() => "dono-1");
    await expect(repo.getById("p9")).resolves.toBeNull();
  });

  it("update e delete recusam documento de outra conta", async () => {
    firestore.seed("p9", {
      name: "Caneta",
      code: 2,
      costPrice: 1,
      salePrice: 3,
      supplier: "X",
      stock: 5,
      userId: "outra-conta",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const repo = new ProductRepository(() => "dono-1");
    await expect(repo.delete("p9")).rejects.toThrow(/não encontrado/);
    expect(firestore.calls.deleteDoc).toHaveLength(0);
  });

  it("transação salva com userId e markAsPaid exige dono", async () => {
    const repo = new TransactionRepository(() => "dono-1");
    await repo.save(
      new Transaction({ type: "service", value: 30, description: "Impressão" })
    );
    const payload = firestore.calls.setDoc[0][1] as Record<string, unknown>;
    expect(payload.userId).toBe("dono-1");

    firestore.seed("t9", {
      type: "credit_sale",
      value: 10,
      userId: "outra-conta",
      customerName: "Maria",
      items: [{ productId: "p1", name: "Caderno", quantity: 1, unitPrice: 10 }],
      date: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await expect(repo.markAsPaid("t9")).rejects.toThrow(/não encontrado/);
    expect(firestore.calls.updateDoc).toHaveLength(0);
  });
});
