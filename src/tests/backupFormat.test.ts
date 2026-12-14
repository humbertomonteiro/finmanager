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
    },
    new Date("2026-12-14T12:00:00Z")
  );

describe("backupFormat", () => {
  it("monta e relê um backup válido (round-trip)", () => {
    const backup = sample();
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.app).toBe("finmanager");
    expect(parsed.version).toBe(1);
    expect(backupCounts(parsed)).toEqual({
      products: 1,
      customers: 1,
      transactions: 2,
      categories: 0,
    });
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
