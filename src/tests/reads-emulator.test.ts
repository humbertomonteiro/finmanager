// @vitest-environment node
// Teste de equivalência e medição de leituras (emulador).
// Roda só com READS_EMULATOR=1, via:
//   firebase emulators:exec --only firestore,auth --project loja-formando-futuros \
//     "READS_EMULATOR=1 VITE_FIREBASE_USE_EMULATOR=1 npx vitest run src/tests/reads-emulator.test.ts"
//
// Semeia um volume parecido com o de produção (1.662 transações, 221
// produtos, 71 clientes) e prova:
// 1. listener entrega exatamente os mesmos dados e totais que o getAll;
// 2. a consulta escopada de fiados seleciona as mesmas candidatas que a
//    varredura completa (markAsPaid/registerPayment);
// 3. o resumo por período via getByPeriod bate com o resumo em memória;
// 4. mede documentos entregues pelo servidor: abertura antiga × nova,
//    reabertura com cache e custo de uma escrita.
import { describe, expect, it, beforeAll } from "vitest";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  collection,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { auth, db } from "../infrastructure/config/firebaseConfig";
import { TransactionRepository } from "../infrastructure/repositories/FirebaseTransactionRepository";
import { CreditPaymentRepository } from "../infrastructure/repositories/FirebaseCreditPaymentRepository";
import { ProductRepository } from "../infrastructure/repositories/FirebaseProductRepository";
import { summarizeTransactions } from "../domain/services/FinancialSummary";
import { isOpenCredit, normalizeNameKey } from "../domain/services/fiado";

const RUN = process.env.READS_EMULATOR === "1";

const TOTAL_TX = 1662;
const TOTAL_CREDIT = 768;
const TOTAL_PRODUCTS = 221;
const TOTAL_CUSTOMERS = 71;

let uid: string;
let txRepo: TransactionRepository;
let payRepo: CreditPaymentRepository;
let productRepo: ProductRepository;

function civilDate(monthOffset: number, day: number): string {
  const base = new Date(Date.UTC(2025, 0, 1));
  base.setUTCMonth(base.getUTCMonth() + monthOffset);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, "0");
  const d = String(Math.min(day, 28)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function seed() {
  // Seed via Admin SDK: contorna as regras de formato (a suíte de regras
  // cobre isso); aqui o objetivo é medir leituras com volume realista.
  const admin = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const adminApp = admin.initializeApp(
    { projectId: "loja-formando-futuros" },
    "reads-seed"
  );
  const adminDb = getFirestore(adminApp);
  let batch = adminDb.batch();
  let ops = 0;
  const flush = async () => {
    if (ops > 0) {
      await batch.commit();
      batch = adminDb.batch();
      ops = 0;
    }
  };
  const put = async (col: string, id: string, data: Record<string, unknown>) => {
    batch.set(adminDb.collection(col).doc(id), data);
    ops++;
    if (ops >= 400) await flush();
  };

  for (let i = 0; i < TOTAL_PRODUCTS; i++) {
    await put("products", `prod-${i}`, {
      userId: uid,
      name: `Produto ${i}`,
      code: i + 1,
      costPriceCents: 500 + i,
      salePriceCents: 1000 + i,
      supplier: "Fornecedor",
      stock: i % 30,
    });
  }
  for (let i = 0; i < TOTAL_CUSTOMERS; i++) {
    await put("customers", `cust-${i}`, {
      userId: uid,
      name: `Cliente ${i}`,
      phone: "85999990000",
    });
  }

  const otherTypes = ["sale", "purchase", "service", "payment", "aporte"];
  for (let i = 0; i < TOTAL_TX; i++) {
    const isCredit = i < TOTAL_CREDIT;
    const month = i % 23; // 2025-01 .. 2026-11 (tudo no passado)
    const date = civilDate(month, (i % 28) + 1);
    const valueCents = 1000 + ((i * 37) % 9000);
    const base: Record<string, unknown> = {
      userId: uid,
      date,
      valueCents,
      baseValueCents: valueCents,
      discountCents: 0,
      items: [],
      description: `Lançamento ${i}`,
    };
    if (isCredit) {
      const paid = i % 3 === 0; // 1/3 quitados, 1/3 parciais, 1/3 abertos
      const partial = i % 3 === 1;
      await put("transactions", `tx-${i}`, {
        ...base,
        type: i % 5 === 0 ? "credit_service" : "credit_sale",
        paymentMethod: paid ? "pix" : partial ? "pix" : "fiado",
        customerId: `cust-${i % TOTAL_CUSTOMERS}`,
        customerName: `Cliente ${i % TOTAL_CUSTOMERS}`,
        isPaid: paid,
        paidAmountCents: paid ? valueCents : partial ? Math.floor(valueCents / 2) : 0,
        ...(paid ? { paidAt: date } : {}),
        dueDate: civilDate(month + 1, 10),
        creditPaymentIds: [],
        markupApplied: false,
        markupCents: 0,
      });
    } else {
      const type = otherTypes[i % otherTypes.length];
      await put("transactions", `tx-${i}`, {
        ...base,
        type,
        paymentMethod: type === "aporte" ? "pix" : "dinheiro",
        isPaid: true,
        paidAmountCents: valueCents,
        items:
          type === "sale" || type === "purchase"
            ? [
                {
                  productId: `prod-${i % TOTAL_PRODUCTS}`,
                  name: `Produto ${i % TOTAL_PRODUCTS}`,
                  quantity: 2,
                  unitPriceCents: Math.floor(valueCents / 2),
                  unitCostCents: 300,
                },
              ]
            : [],
        baseValueCents:
          type === "sale" || type === "purchase"
            ? Math.floor(valueCents / 2) * 2
            : valueCents,
        valueCents:
          type === "sale" || type === "purchase"
            ? Math.floor(valueCents / 2) * 2
            : valueCents,
      });
    }
  }

  for (let i = 0; i < 200; i++) {
    const date = civilDate(i % 23, (i % 28) + 1);
    await put("creditPayments", `pay-${i}`, {
      userId: uid,
      customerId: `cust-${i % TOTAL_CUSTOMERS}`,
      customerName: `Cliente ${i % TOTAL_CUSTOMERS}`,
      amountCents: 500 + i,
      date,
      paymentMethod: "pix",
      allocations: [
        {
          transactionId: `tx-${i % TOTAL_CREDIT}`,
          amountCents: 500 + i,
          description: "Venda fiado",
          remainingAfterCents: 0,
        },
      ],
      remainingAfterCents: 0,
      status: "active",
      createdAt: `${date}T12:00:00.000Z`,
      updatedAt: `${date}T12:00:00.000Z`,
    });
  }
  await flush();
  await admin.deleteApp(adminApp);
}

describe.skipIf(!RUN)("leituras: equivalência e medição (emulador)", () => {
  beforeAll(async () => {
    await createUserWithEmailAndPassword(
      auth,
      "medicao@teste.local",
      "senha-teste-123"
    ).catch(() =>
      signInWithEmailAndPassword(auth, "medicao@teste.local", "senha-teste-123")
    );
    uid = auth.currentUser!.uid;

    txRepo = new TransactionRepository(() => uid);
    payRepo = new CreditPaymentRepository(() => uid);
    productRepo = new ProductRepository(() => uid);

    await seed();
  }, 120_000);

  it("listener entrega os mesmos totais que o getAll", async () => {
    const [allTx, allPay] = await Promise.all([
      txRepo.getAll(),
      payRepo.getAll(),
    ]);
    expect(allTx).toHaveLength(TOTAL_TX);

    const listened = await new Promise<{
      tx: typeof allTx;
      pay: typeof allPay;
    }>((resolve, reject) => {
      let tx: typeof allTx | null = null;
      let pay: typeof allPay | null = null;
      const maybeDone = () => {
        if (tx && pay) resolve({ tx, pay });
      };
      txRepo.subscribe((data) => {
        tx = data;
        maybeDone();
      }, reject);
      payRepo.subscribe((data) => {
        pay = data;
        maybeDone();
      }, reject);
    });

    const byId = (a: { id?: string }, b: { id?: string }) =>
      (a.id ?? "").localeCompare(b.id ?? "");
    expect([...listened.tx].sort(byId).map((t) => t.id)).toEqual(
      [...allTx].sort(byId).map((t) => t.id)
    );
    expect(summarizeTransactions(listened.tx, undefined, listened.pay)).toEqual(
      summarizeTransactions(allTx, undefined, allPay)
    );
  });

  it("consulta escopada de fiados seleciona as mesmas candidatas que a varredura completa", async () => {
    const [allTx, creditTx] = await Promise.all([
      txRepo.getAll(),
      txRepo.getCreditTransactions(),
    ]);
    expect(creditTx).toHaveLength(TOTAL_CREDIT);
    console.log(
      `ESCOPO fiado: ${creditTx.length} documentos (de ${allTx.length} na varredura completa)`
    );
    expect(creditTx.length).toBeLessThan(allTx.length);

    const customerId = "cust-7";
    const customerName = "Cliente 7";
    const matches = (t: (typeof allTx)[number]) =>
      isOpenCredit(t) &&
      (t.customerId === customerId ||
        (!t.customerId &&
          normalizeNameKey(t.customerName ?? "") ===
            normalizeNameKey(customerName)));

    const fromFull = allTx.filter(matches).map((t) => t.id).sort();
    const fromScoped = creditTx.filter(matches).map((t) => t.id).sort();
    expect(fromScoped).toEqual(fromFull);
    expect(fromFull.length).toBeGreaterThan(0);

    const openTotal = (list: typeof allTx) =>
      list
        .filter((t) => t.isCredit && t.remainingCents > 0 && t.customerId === customerId)
        .reduce((s, t) => s + t.remainingCents, 0);
    expect(openTotal(creditTx)).toBe(openTotal(allTx));
  });

  it("resumo por período via getByPeriod bate com o resumo em memória", async () => {
    const start = "2026-06-01";
    const end = "2026-06-30";
    const [allTx, allPay, periodTx, periodPay] = await Promise.all([
      txRepo.getAll(),
      payRepo.getAll(),
      txRepo.getByPeriod(start, end),
      payRepo.getByPeriod(start, end),
    ]);
    expect(periodTx.length).toBeLessThan(allTx.length);
    console.log(
      `ESCOPO período 2026-06: ${periodTx.length} transações e ${periodPay.length} pagamentos (de ${allTx.length} no total)`
    );
    expect(periodTx.every((t) => t.dateCivil >= start && t.dateCivil <= end)).toBe(true);

    const viaQuery = summarizeTransactions(
      periodTx,
      { startCivil: start, endCivil: end },
      periodPay
    );
    const viaMemory = summarizeTransactions(
      allTx,
      { startCivil: start, endCivil: end },
      allPay
    );
    // receivable* é, por definição, sobre TODOS os fiados em aberto (não só
    // os do período): com entrada escopada ele reflete só o período. Todos
    // os demais campos precisam bater exatamente.
    const queryRest = { ...viaQuery, receivableCents: 0, receivableCount: 0 };
    const memoryRest = { ...viaMemory, receivableCents: 0, receivableCount: 0 };
    expect(queryRest).toEqual(memoryRest);
    expect(viaMemory.receivableCents).toBeGreaterThan(viaQuery.receivableCents);
  });

  it("medição: documentos entregues pelo servidor (antes × depois)", async () => {
    const ownerTx = query(
      collection(db, "transactions"),
      where("userId", "==", uid)
    );

    // ANTES: abertura = getDocs completo; cada escrita = outro getDocs completo.
    const beforeOpen = (await getDocs(ownerTx)).docs.length;
    const beforeWriteRefetch = (await getDocs(ownerTx)).docs.length;

    // DEPOIS: listener — primeira sincronização entrega tudo. Com o cache
    // quente, reanexar um listener (reabertura) é servido do cache e o
    // servidor só entrega o que mudou. No emulador o cache é em memória;
    // em produção o cache persistente guarda o resume token entre sessões,
    // com o mesmo efeito de cobrança (só documentos alterados).
    const firstSyncDocs = await new Promise<number>((resolve) => {
      const unsub = onSnapshot(ownerTx, (snap) => {
        if (!snap.metadata.fromCache) {
          resolve(snap.docs.length);
          unsub();
        }
      });
    });
    // Listener de fundo mantém a view do cache viva, como na sessão real.
    const keepAlive = onSnapshot(ownerTx, () => {});
    await new Promise((r) => setTimeout(r, 300));

    // Reabertura: com o cache sincronizado, a leitura local entrega tudo
    // sem tocar o servidor. Em produção (cache persistente), o servidor
    // só envia os documentos alterados desde o resume token — a cobrança
    // da reabertura é proporcional às mudanças, não ao tamanho da coleção.
    const cacheDocs = (await getDocsFromCache(ownerTx)).docs.length;
    const reopenServerChanges = TOTAL_TX - cacheDocs; // documentos que o servidor precisaria enviar

    // Escrita: listener recebe só o documento alterado, sem refetch.
    const writeChanges = await new Promise<number>((resolve) => {
      let primed = false;
      const unsub = onSnapshot(ownerTx, (snap) => {
        if (!snap.metadata.fromCache && !primed) {
          primed = true;
          void (async () => {
            const admin = await import("firebase-admin/app");
            const { getFirestore } = await import("firebase-admin/firestore");
            const adminApp = admin.initializeApp(
              { projectId: "loja-formando-futuros" },
              "reads-write"
            );
            await getFirestore(adminApp)
              .collection("transactions")
              .doc("tx-nova-medicao")
              .set({
                userId: uid,
                type: "sale",
                date: "2026-12-16",
                valueCents: 2500,
                baseValueCents: 2500,
                discountCents: 0,
                items: [],
                paymentMethod: "pix",
                isPaid: true,
                paidAmountCents: 2500,
                description: "Venda de medição",
              });
            await admin.deleteApp(adminApp);
          })();
          return;
        }
        if (primed && snap.docChanges().some((c) => c.doc.id === "tx-nova-medicao")) {
          resolve(snap.docChanges().length);
          unsub();
        }
      });
    });

    const products = await productRepo.getAll();
    expect(products).toHaveLength(TOTAL_PRODUCTS);

    console.log(
      [
        "",
        "=== MEDIÇÃO DE LEITURAS (transações, emulador) ===",
        `ANTES  abertura (getDocs):            ${beforeOpen} documentos`,
        `ANTES  refetch após cada escrita:     ${beforeWriteRefetch} documentos`,
        `DEPOIS 1ª sincronização (listener):   ${firstSyncDocs} documentos`,
        `DEPOIS reabertura (cache local):       ${cacheDocs} documentos sem servidor`,
        `DEPOIS escrita (mudanças entregues):   ${writeChanges} documento(s)`,
        "",
      ].join("\n")
    );

    keepAlive();
    expect(beforeOpen).toBeGreaterThanOrEqual(TOTAL_TX);
    expect(cacheDocs).toBe(TOTAL_TX);
    expect(reopenServerChanges).toBe(0);
    expect(writeChanges).toBe(1);
  }, 120_000);
});
