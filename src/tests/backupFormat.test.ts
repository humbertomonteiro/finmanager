import { describe, expect, it } from "vitest";
import {
  backupCounts,
  backupFileName,
  buildBackup,
  parseBackup,
} from "../infrastructure/backup/backupFormat";

const sample = () =>
  buildBackup(
    {
      products: [{ id: "p1", data: { name: "Caderno", userId: "outra-conta" } }],
      customers: [{ id: "c1", data: { name: "Maria" } }],
      transactions: [
        { id: "t1", data: { type: "sale", value: 25 } },
        { id: "t2", data: { type: "service", value: 40 } },
      ],
      categories: [],
      creditPayments: [{ id: "pay1", data: { amountCents: 980 } }],
      fiadoCharges: [],
      settings: [{ id: "uid1", data: { pixKey: "loja@exemplo.com" } }],
      orders: [{ id: "ord1", data: { title: "20 copos personalizados", totalCents: 20000 } }],
      orderPayments: [{ id: "opay1", data: { amountCents: 10000, isDeposit: true } }],
      cashClosings: [
        { id: "uid1__2026-12-14", data: { date: "2026-12-14", countedCashCents: 10000 } },
      ],
      cashClosingCorrections: [
        { id: "corr1", data: { reason: "contagem errada", closingDate: "2026-12-14" } },
      ],
      cashClosingLocks: [{ id: "uid1", data: { lockedThrough: "2026-12-14" } }],
      moneyTransfers: [],
    },
    new Date("2026-12-14T12:00:00Z")
  );

describe("backupFormat", () => {
  it("monta e relê um backup válido (round-trip)", () => {
    const backup = sample();
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.app).toBe("finmanager");
    expect(parsed.version).toBe(6);
    expect(backupCounts(parsed)).toEqual({
      products: 1,
      customers: 1,
      transactions: 2,
      categories: 0,
      creditPayments: 1,
      fiadoCharges: 0,
      settings: 1,
      orders: 1,
      orderPayments: 1,
      cashClosings: 1,
      cashClosingCorrections: 1,
      cashClosingLocks: 1,
      moneyTransfers: 0,
    });
  });

  it("backup da versão 4 lê com fechamentos vazios", () => {
    const parsed = parseBackup(
      JSON.stringify({
        app: "finmanager",
        version: 4,
        collections: {
          products: [{ id: "p1", data: { name: "Caderno" } }],
          orders: [{ id: "ord1", data: { title: "Copos" } }],
        },
      })
    );
    expect(parsed.version).toBe(4);
    expect(parsed.collections.cashClosings).toEqual([]);
    expect(parsed.collections.cashClosingCorrections).toEqual([]);
    expect(parsed.collections.cashClosingLocks).toEqual([]);
    expect(backupCounts(parsed).cashClosings).toBe(0);
  });

  it("backup da versão 3 lê com pedidos vazios", () => {
    const parsed = parseBackup(
      JSON.stringify({
        app: "finmanager",
        version: 3,
        collections: {
          products: [{ id: "p1", data: { name: "Caderno" } }],
          creditPayments: [{ id: "pay1", data: { amountCents: 980 } }],
        },
      })
    );
    expect(parsed.version).toBe(3);
    expect(parsed.collections.orders).toEqual([]);
    expect(parsed.collections.orderPayments).toEqual([]);
    expect(backupCounts(parsed).orders).toBe(0);
  });

  it("backup da versão 2 lê com as coleções novas vazias", () => {
    const parsed = parseBackup(
      JSON.stringify({
        app: "finmanager",
        version: 2,
        collections: {
          products: [{ id: "p1", data: { name: "Caderno" } }],
          transactions: [],
        },
      })
    );
    expect(parsed.version).toBe(2);
    expect(parsed.collections.creditPayments).toEqual([]);
    expect(parsed.collections.fiadoCharges).toEqual([]);
    expect(parsed.collections.settings).toEqual([]);
    expect(backupCounts(parsed).creditPayments).toBe(0);
  });

  it("aceita backup sem uma das coleções (trata como vazia)", () => {
    const parsed = parseBackup(
      JSON.stringify({
        app: "finmanager",
        version: 1,
        collections: { products: [] },
      })
    );
    expect(parsed.collections.transactions).toEqual([]);
  });

  it("rejeita JSON inválido e arquivo de outro app", () => {
    expect(() => parseBackup("não é json")).toThrow(/JSON válido/);
    expect(() =>
      parseBackup(JSON.stringify({ app: "outro", version: 1, collections: {} }))
    ).toThrow(/não é um backup do FinManager/);
  });

  it("rejeita versão futura e documento corrompido", () => {
    expect(() =>
      parseBackup(JSON.stringify({ app: "finmanager", version: 99, collections: {} }))
    ).toThrow(/versão mais nova/);
    expect(() =>
      parseBackup(
        JSON.stringify({
          app: "finmanager",
          version: 1,
          collections: { products: [{ data: {} }] },
        })
      )
    ).toThrow(/corrompido/);
  });

  it("nome do arquivo carrega a data", () => {
    expect(backupFileName(new Date("2026-12-14T12:00:00Z"))).toBe(
      "finmanager-backup-2026-12-14.json"
    );
  });
});
