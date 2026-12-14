import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let testEnv: RulesTestEnvironment;

const product = (userId: string) => ({
  name: "Caderno pautado",
  code: 1,
  costPrice: 5,
  salePrice: 10,
  supplier: "Papelaria Central",
  stock: 20,
  userId,
});

const transaction = (userId: string) => ({
  type: "sale",
  value: 25,
  userId,
  date: "2026-12-14T12:00:00.000Z",
  items: [{ productId: "p1", name: "Caderno", quantity: 1, unitPrice: 25 }],
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-finmanager",
    firestore: {
      rules: readFileSync(resolve("firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe("firestore.rules — dono-only", () => {
  it("dono cria, lê, atualiza e apaga o próprio produto", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "products", "p1"), product("dono-1")));
    await assertSucceeds(getDoc(doc(db, "products", "p1")));
    await assertSucceeds(
      updateDoc(doc(db, "products", "p1"), { stock: 19 })
    );
    await assertSucceeds(deleteDoc(doc(db, "products", "p1")));
  });

  it("outra conta não lê, não altera e não apaga", async () => {
    const dono = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(dono, "products", "p1"), product("dono-1")));

    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "products", "p1")));
    await assertFails(updateDoc(doc(outra, "products", "p1"), { stock: 0 }));
    await assertFails(deleteDoc(doc(outra, "products", "p1")));
  });

  it("anônimo não acessa nada", async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, "products", "p1")));
    await assertFails(setDoc(doc(anon, "products", "p1"), product("dono-1")));
  });

  it("escrita sem dono ou com dono alheio é recusada", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    const semDono = { ...product("dono-1") } as Record<string, unknown>;
    delete semDono.userId;
    await assertFails(setDoc(doc(db, "products", "p2"), semDono));
    await assertFails(setDoc(doc(db, "products", "p3"), product("outra")));
  });

  it("dono não pode transferir o documento para outra conta", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(setDoc(doc(db, "products", "p1"), product("dono-1")));
    await assertFails(updateDoc(doc(db, "products", "p1"), { userId: "outra" }));
  });

  it("validação: preço negativo e tipo de transação inválido são recusados", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertFails(
      setDoc(doc(db, "products", "p1"), { ...product("dono-1"), salePrice: -1 })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "t1"), {
        ...transaction("dono-1"),
        type: "tipo-inventado",
      })
    );
    await assertFails(
      setDoc(doc(db, "transactions", "t2"), { ...transaction("dono-1"), value: -5 })
    );
  });

  it("transação válida do dono é aceita; cliente de outra conta, não", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertSucceeds(
      setDoc(doc(db, "transactions", "t1"), transaction("dono-1"))
    );
    await assertSucceeds(
      setDoc(doc(db, "customers", "c1"), { name: "Maria", userId: "dono-1" })
    );
    const outra = testEnv.authenticatedContext("outra").firestore();
    await assertFails(getDoc(doc(outra, "customers", "c1")));
    await assertFails(getDoc(doc(outra, "transactions", "t1")));
  });

  it("coleção desconhecida é negada por padrão", async () => {
    const db = testEnv.authenticatedContext("dono-1").firestore();
    await assertFails(
      setDoc(doc(db, "colecao-inventada", "x1"), { userId: "dono-1" })
    );
  });
});
