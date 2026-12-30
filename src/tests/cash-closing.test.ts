import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Firestore falso com consultas por coleção e semântica de transação:
 * escritas preparadas só aplicam se a função terminar sem erro.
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
      if (col !== undefined && typeof col === "object" && col !== null && "name" in col) {
        const name = (col as { name: string }).name;
        autoId += 1;
        return { id: `auto-${autoId}`, path: `${name}/auto-${autoId}` };
      }
      if (col === undefined && typeof _db === "object" && _db !== null && "name" in _db) {
        const name = (_db as { name: string }).name;
        autoId += 1;
        return { id: `auto-${autoId}`, path: `${name}/auto-${autoId}` };
      }
      return { id: id ?? "novo", path: `${col}/${id ?? "novo"}` };
    },
    collection: (_db: unknown, name: string) => ({ name }),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    orderBy: (field: string, direction?: string) => ({
      orderByField: field,
      direction: direction ?? "asc",
    }),
    limit: (count: number) => ({ limitCount: count }),
    query: (col: { name: string }, ...constraints: unknown[]) => ({
      collectionName: col.name,
      constraints,
    }),
    getDoc: async (ref: { id: string; path: string }) => snapshot(ref.path, ref.id),
    getDocs: async (q: { collectionName: string; constraints: unknown[] }) => {
      const matches = (data: Record<string, unknown>, constraint: unknown) => {
        const c = constraint as {
          field?: string;
          op?: string;
          value?: unknown;
        };
        if (!c.field) return true;
        const actual = data[c.field];
        switch (c.op) {
          case "in":
            return Array.isArray(c.value) && c.value.includes(actual);
          case ">=":
            return (actual as string) >= (c.value as string);
          case "<=":
            return (actual as string) <= (c.value as string);
          case ">":
            return (actual as string) > (c.value as string);
          case "<":
            return (actual as string) < (c.value as string);
          default:
            return actual === c.value;
        }
      };
      let entries = [...store.entries()]
        .filter(([path]) => path.startsWith(`${q.collectionName}/`))
        .filter(([, data]) =>
          q.constraints.every((constraint) => matches(data, constraint))
        );
      for (const constraint of q.constraints) {
        const c = constraint as {
          orderByField?: string;
          direction?: string;
          limitCount?: number;
        };
        if (c.orderByField) {
          const field = c.orderByField;
          const sign = c.direction === "desc" ? -1 : 1;
          entries = [...entries].sort((a, b) =>
            String(a[1][field] ?? "") < String(b[1][field] ?? "")
              ? -sign
              : sign
          );
        }
        if (c.limitCount !== undefined) entries = entries.slice(0, c.limitCount);
      }
      const docs = entries
        .map(([path, data]) => ({
          id: path.split("/")[1],
          ref: { id: path.split("/")[1], path },
          exists: () => true,
          data: () => data,
        }));
      return { docs };
    },
    deleteField: () => DELETE_FIELD,
    setDoc: async (ref: { path: string }, data: Record<string, unknown>) => {
      store.set(ref.path, data);
    },
    deleteDoc: async (ref: { path: string }) => {
      store.delete(ref.path);
    },
    writeBatch: () => {
      const staged: Array<() => void> = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          staged.push(() => store.set(ref.path, data));
        },
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          staged.push(() => applyUpdate(ref.path, data));
        },
        delete: (ref: { path: string }) => {
          staged.push(() => store.delete(ref.path));
        },
        commit: async () => {
          for (const apply of staged) apply();
        },
      };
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
import { CreditPayment } from "../domain/entities/CreditPayment";
import { OrderPayment } from "../domain/entities/OrderPayment";
import { CashClosing } from "../domain/entities/CashClosing";
import {
  assertClosableDate,
  computeDaySummary,
  differenceLabel,
  findLockingClosing,
  isDateLocked,
  LockedDayError,
  unclosedEntryDates,
  type CashEntries,
} from "../domain/services/cashClosing";
import { TransactionRepository } from "../infrastructure/repositories/FirebaseTransactionRepository";
import { CreditPaymentRepository } from "../infrastructure/repositories/FirebaseCreditPaymentRepository";
import { OrderRepository } from "../infrastructure/repositories/FirebaseOrderRepository";
import { CashClosingRepository } from "../infrastructure/repositories/FirebaseCashClosingRepository";
import { todayCivilDate } from "../domain/civilDate";

const D = "2026-12-10";
const D2 = "2026-12-11";
const OPEN = "2026-12-12";

function service(valueCents: number, date: string, method: string, extra = {}) {
  return new Transaction({
    type: "service",
    valueCents,
    date,
    paymentMethod: method,
    description: "Serviço",
    ...extra,
  } as never);
}

function expense(valueCents: number, date: string, method: string) {
  return new Transaction({
    type: "payment",
    valueCents,
    date,
    paymentMethod: method,
    description: "Despesa",
  } as never);
}

function fiadoSale(valueCents: number, date: string, customerName = "Maria") {
  return new Transaction({
    type: "credit_service",
    valueCents,
    baseValueCents: valueCents,
    markupApplied: true,
    markupCents: 0,
    markupPercentage: 0,
    date,
    customerName,
    description: "Serviço fiado",
  } as never);
}

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

describe("resumo do dia (visão de caixa)", () => {
  it("soma por forma e origem, com fiado e pedido nas datas de pagamento", () => {
    const sale = fiadoSale(10000, D);
    const withId = new Transaction({ ...sale.toDTO(), id: "fiado-1" });
    const entries: CashEntries = {
      transactions: [
        service(5000, D, "dinheiro"),
        service(3000, D, "pix"),
        expense(1500, D, "dinheiro"),
        expense(2000, D, "pix"),
        new Transaction({
          type: "aporte",
          valueCents: 20000,
          date: D,
          paymentMethod: "pix",
        } as never),
        withId,
        service(7777, D2, "dinheiro"),
      ],
      creditPayments: [
        new CreditPayment({
          id: "pay-1",
          customerName: "Maria",
          amountCents: 4000,
          date: OPEN,
          paymentMethod: "pix",
          allocations: [
            {
              transactionId: "fiado-1",
              amountCents: 4000,
              description: "Serviço fiado",
              remainingAfterCents: 6000,
            },
          ],
          remainingAfterCents: 6000,
          status: "active",
        }),
      ],
      orderPayments: [
        new OrderPayment({
          id: "op-1",
          orderId: "ord-1",
          customerName: "João",
          orderTitle: "Copos",
          amountCents: 6000,
          date: D,
          paymentMethod: "dinheiro",
          remainingAfterCents: 4000,
          isDeposit: true,
          status: "active",
        }),
        new OrderPayment({
          id: "op-2",
          orderId: "ord-1",
          customerName: "João",
          orderTitle: "Copos",
          amountCents: 4000,
          date: OPEN,
          paymentMethod: "pix",
          remainingAfterCents: 0,
          isDeposit: false,
          status: "active",
        }),
      ],
    };

    const totals = computeDaySummary(D, entries);
    expect(totals.inflowByMethod.dinheiro).toBe(11000);
    expect(totals.inflowByMethodSource.dinheiro.pedidos_sinais).toBe(6000);
    expect(totals.inflowByMethodSource.dinheiro.servicos).toBe(5000);
    expect(totals.inflowByMethod.pix).toBe(23000);
    expect(totals.inflowBySource.aportes).toBe(20000);
    expect(totals.inflowBySource.fiados).toBe(0);
    expect(totals.outflowByMethod.dinheiro).toBe(1500);
    expect(totals.outflowByMethod.pix).toBe(2000);
    expect(totals.netByMethod.dinheiro).toBe(9500);
    expect(totals.expectedCashCents).toBe(9500);
    expect(totals.totalInflowCents).toBe(34000);
    expect(totals.operationalInflowCents).toBe(14000);
    expect(totals.netCents).toBe(30500);
    // Fiado vendido é informação: fora do esperado.
    expect(totals.fiadoSoldCents).toBe(10000);
    expect(totals.fiadoSoldCount).toBe(1);

    const openDay = computeDaySummary(OPEN, entries);
    expect(openDay.inflowBySource.fiados).toBe(4000);
    expect(openDay.inflowBySource.pedidos_saldos).toBe(4000);
    expect(openDay.expectedCashCents).toBe(0);
  });

  it("diferença em palavras simples e data futura bloqueada", () => {
    expect(differenceLabel(0)).toBe("bateu certinho");
    expect(plain(differenceLabel(-500))).toBe("faltaram R$ 5,00");
    expect(plain(differenceLabel(500))).toBe("sobraram R$ 5,00");
    expect(() => assertClosableDate("2999-01-01", D)).toThrow(/ainda não aconteceu/);
  });

  it("trava cobre o dia fechado e os anteriores", () => {
    const closing = new CashClosing({
      id: "dono-1__2026-12-11",
      userId: "dono-1",
      date: D2,
      totals: computeDaySummary(D2, {
        transactions: [],
        creditPayments: [],
        orderPayments: [],
      }),
      countedCashCents: 0,
      differenceCents: 0,
      closedAt: "2026-12-11T20:00:00.000Z",
      corrected: false,
      correctionIds: [],
      corrections: [],
    });
    expect(isDateLocked(D, [closing])).toBe(true);
    expect(isDateLocked(D2, [closing])).toBe(true);
    expect(isDateLocked(OPEN, [closing])).toBe(false);
    expect(findLockingClosing(D, [closing])?.dateCivil).toBe(D2);
    const error = new LockedDayError(D, closing);
    expect(error.message).toContain("10/12/2026");
    expect(error.message).toContain("fechamento de 11/12/2026");
  });

  it("dias recentes com movimento e sem fechamento aparecem no selo", () => {
    const entries: CashEntries = {
      transactions: [service(1000, D, "pix"), service(1000, D2, "pix")],
      creditPayments: [],
      orderPayments: [],
    };
    expect(unclosedEntryDates(entries, [], OPEN)).toEqual([D, D2]);
    const closingD = new CashClosing({
      id: "x",
      date: D,
      totals: computeDaySummary(D, entries),
      countedCashCents: 0,
      differenceCents: 0,
      closedAt: "2026-12-10T20:00:00.000Z",
      corrected: false,
      correctionIds: [],
      corrections: [],
    });
    expect(unclosedEntryDates(entries, [closingD], OPEN)).toEqual([D2]);
  });

  it("fechamento exige observação quando a diferença não é zero", () => {
    const totals = computeDaySummary(D, {
      transactions: [service(5000, D, "dinheiro")],
      creditPayments: [],
      orderPayments: [],
    });
    expect(
      () =>
        new CashClosing({
          date: D,
          totals,
          countedCashCents: 4500,
          differenceCents: -500,
          closedAt: "2026-12-10T20:00:00.000Z",
          corrected: false,
          correctionIds: [],
          corrections: [],
        })
    ).toThrow(/observação/);
    expect(
      () =>
        new CashClosing({
          date: D,
          totals,
          countedCashCents: 4500,
          differenceCents: 0,
          closedAt: "2026-12-10T20:00:00.000Z",
          corrected: false,
          correctionIds: [],
          corrections: [],
        })
    ).toThrow(/não confere/);
  });
});

describe("fechamento, trava e correção (repositórios)", () => {
  const uid = () => "dono-1";
  let txRepo: TransactionRepository;
  let creditRepo: CreditPaymentRepository;
  let orderRepo: OrderRepository;
  let closingRepo: CashClosingRepository;

  beforeEach(() => {
    fake.reset();
    txRepo = new TransactionRepository(uid);
    creditRepo = new CreditPaymentRepository(uid);
    orderRepo = new OrderRepository(uid);
    closingRepo = new CashClosingRepository(uid);
  });

  async function seedDay() {
    await txRepo.save(service(5000, D, "dinheiro"));
    await txRepo.save(service(3000, D, "pix"));
    await txRepo.save(expense(1500, D, "dinheiro"));
    const fiadoId = await txRepo.save(fiadoSale(10000, D));
    fake.seed("orders/ord-1", {
      userId: "dono-1",
      customerName: "João Pereira",
      title: "20 copos personalizados",
      items: [],
      totalCents: 10000,
      deliveryDate: "2026-12-20",
      status: "novo",
      paidAmountCents: 0,
      paymentIds: [],
      createdAt: "2026-12-09T12:00:00.000Z",
      updatedAt: "2026-12-09T12:00:00.000Z",
    });
    await orderRepo.registerPayment("ord-1", {
      amountCents: 6000,
      dateCivil: D,
      paymentMethod: "dinheiro",
    });
    return { fiadoId };
  }

  it("fecha o dia com diferença e observação, gravando fechamento e trava", async () => {
    await seedDay();
    await expect(
      closingRepo.closeDay({ dateCivil: D, countedCashCents: 9000 })
    ).rejects.toThrow(/observação/);

    const closing = await closingRepo.closeDay({
      dateCivil: D,
      countedCashCents: 9000,
      note: "faltou troco",
    });
    expect(closing.totals.expectedCashCents).toBe(9500);
    expect(closing.differenceCents).toBe(-500);
    expect(fake.store.get("cashClosingLocks/dono-1")?.lockedThrough).toBe(D);
    expect(fake.store.has(`cashClosings/dono-1__${D}`)).toBe(true);

    await expect(
      closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 })
    ).rejects.toThrow(/já está fechado/);
    await expect(
      closingRepo.closeDay({ dateCivil: "2999-01-01", countedCashCents: 0 })
    ).rejects.toThrow(/ainda não aconteceu/);
  });

  it("trava bloqueia criar, editar e excluir em dia fechado; correção recalcula", async () => {
    await seedDay();
    await closingRepo.closeDay({
      dateCivil: D,
      countedCashCents: 9500,
    });

    await expect(txRepo.save(service(1000, D, "dinheiro"))).rejects.toThrow(
      LockedDayError
    );
    await expect(
      txRepo.save(service(1000, D, "dinheiro"), { reason: "  " })
    ).rejects.toThrow(/motivo/);

    const id = await txRepo.save(service(1000, D, "dinheiro"), {
      reason: "venda esquecida da manhã",
    });
    let [closing] = await closingRepo.getAll();
    expect(closing.corrected).toBe(true);
    expect(closing.totals.expectedCashCents).toBe(10500);
    expect(closing.differenceCents).toBe(-1000);
    expect(closing.corrections[0].reason).toBe("venda esquecida da manhã");
    const correctionDocs = [...fake.store.entries()].filter(([k]) =>
      k.startsWith("cashClosingCorrections/")
    );
    expect(correctionDocs).toHaveLength(1);
    expect(correctionDocs[0][1].targetIds).toContain(id);
    expect(fake.store.get(`transactions/${id}`)?.cashClosingCorrectionId).toBe(
      correctionDocs[0][1] && closing.corrections[0].id
    );

    const saved = await txRepo.getById(id);
    await expect(
      txRepo.update(service(1200, D, "dinheiro", { id }))
    ).rejects.toThrow(LockedDayError);
    await txRepo.update(service(1200, D, "dinheiro", { id }), {
      reason: "valor errado",
    });
    [closing] = await closingRepo.getAll();
    expect(closing.totals.expectedCashCents).toBe(10700);
    const valueChange = closing.corrections[1].changes.find(
      (change) => change.label === "Valor"
    );
    expect(valueChange).toBeDefined();
    expect(plain(valueChange!.before)).toBe("R$ 10,00");
    expect(plain(valueChange!.after)).toBe("R$ 12,00");
    expect(saved).not.toBeNull();

    await expect(txRepo.delete(id)).rejects.toThrow(LockedDayError);
    await txRepo.delete(id, { reason: "lançamento duplicado" });
    [closing] = await closingRepo.getAll();
    expect(closing.totals.expectedCashCents).toBe(9500);
    expect(closing.corrections).toHaveLength(3);
    expect(fake.store.has(`transactions/${id}`)).toBe(false);
  });

  it("pagamento em dia aberto baixa fiado de dia fechado sem tocar o fechamento", async () => {
    await seedDay();
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 });

    const payment = await creditRepo.registerPayment({
      customerName: "Maria",
      amountCents: 4000,
      dateCivil: OPEN,
      paymentMethod: "pix",
    });
    expect(payment.amountCents).toBe(4000);
    const [closing] = await closingRepo.getAll();
    expect(closing.corrected).toBe(false);
    expect(closing.totals.inflowBySource.fiados).toBe(0);
    const sale = [...fake.store.values()].find(
      (data) => data.type === "credit_service"
    );
    expect(sale?.paidAmountCents).toBe(4000);
    expect(sale?.cashMovementPaymentId).toBe(payment.id);
  });

  it("pagamento datado em dia fechado exige correção e recalcula", async () => {
    await seedDay();
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 });

    await expect(
      creditRepo.registerPayment({
        customerName: "Maria",
        amountCents: 1000,
        dateCivil: D,
        paymentMethod: "dinheiro",
      })
    ).rejects.toThrow(LockedDayError);

    const payment = await creditRepo.registerPayment({
      customerName: "Maria",
      amountCents: 1000,
      dateCivil: D,
      paymentMethod: "dinheiro",
      correction: { reason: "recebi no dia e esqueci de lançar" },
    });
    let [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.fiados).toBe(1000);
    expect(closing.totals.expectedCashCents).toBe(10500);

    await expect(creditRepo.undoPayment(payment.id!)).rejects.toThrow(
      LockedDayError
    );
    await creditRepo.undoPayment(payment.id!, {
      reason: "pagamento lançado em duplicidade",
    });
    [closing] = await closingRepo.getAll();
    expect(closing.totals.expectedCashCents).toBe(9500);
    expect(closing.corrections).toHaveLength(2);
  });

  it("pagamento de pedido em dia fechado exige correção; entrega em dia aberto passa", async () => {
    await seedDay();
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 });

    await expect(
      orderRepo.registerPayment("ord-1", {
        amountCents: 4000,
        dateCivil: D,
        paymentMethod: "pix",
      })
    ).rejects.toThrow(LockedDayError);

    await orderRepo.registerPayment("ord-1", {
      amountCents: 4000,
      dateCivil: D,
      paymentMethod: "pix",
      correction: { reason: "saldo recebido no dia" },
    });
    const [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.pedidos_saldos).toBe(4000);

    const ready = await orderRepo.markReady("ord-1");
    expect(ready.status).toBe("pronto");
    const delivered = await orderRepo.deliver("ord-1", OPEN);
    expect(delivered.status).toBe("entregue");
  });

  it("pedido criado com sinal em dia fechado exige correção e entra nos sinais", async () => {
    // Fechar hoje trava hoje: pedido criado depois, com sinal de hoje,
    // só entra como correção (sinal não pode ser anterior à criação).
    const today = todayCivilDate();
    await closingRepo.closeDay({ dateCivil: today, countedCashCents: 0 });

    const input = {
      order: {
        customerName: "Ana",
        title: "10 convites",
        items: [],
        totalCents: 8000,
        deliveryDate: "2999-01-01",
      },
      deposit: {
        amountCents: 2000,
        dateCivil: today,
        paymentMethod: "dinheiro" as const,
      },
    };
    await expect(orderRepo.create(input)).rejects.toThrow(LockedDayError);

    const { order, payment } = await orderRepo.create({
      ...input,
      deposit: {
        ...input.deposit,
        correction: { reason: "sinal recebido depois do fechamento" },
      },
    });
    expect(payment?.amountCents).toBe(2000);
    expect(order.paidAmountCents).toBe(2000);

    const [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.pedidos_sinais).toBe(2000);
    expect(closing.totals.expectedCashCents).toBe(2000);
    expect(closing.corrections).toHaveLength(1);
    expect(closing.corrections[0].reason).toBe(
      "sinal recebido depois do fechamento"
    );
  });

  it("desfazer pagamento de pedido em dia fechado exige correção e recalcula", async () => {
    await seedDay();
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 });

    const paymentKey = [...fake.store.keys()].find((key) =>
      key.startsWith("orderPayments/")
    )!;
    const paymentId = paymentKey.split("/")[1];

    await expect(orderRepo.undoPayment(paymentId)).rejects.toThrow(
      LockedDayError
    );
    await orderRepo.undoPayment(paymentId, {
      reason: "sinal lançado em duplicidade",
    });

    const [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.pedidos_sinais).toBe(0);
    expect(closing.totals.expectedCashCents).toBe(3500);
    expect(closing.corrections).toHaveLength(1);
  });

  it("cancelar e excluir pedido em dia fechado exigem correção com motivo", async () => {
    await seedDay();
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 9500 });

    await expect(orderRepo.cancel("ord-1", D)).rejects.toThrow(LockedDayError);
    const cancelled = await orderRepo.cancel("ord-1", D, {
      reason: "cliente desistiu no dia",
    });
    expect(cancelled.status).toBe("cancelado");

    // O sinal retido continua no caixa do dia (o dinheiro entrou).
    let [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.pedidos_sinais).toBe(6000);
    expect(closing.totals.expectedCashCents).toBe(9500);

    // Com pagamento registrado, excluir é recusado (desfazer antes).
    await expect(
      orderRepo.delete("ord-1", { reason: "pedido cancelado" })
    ).rejects.toThrow(/pagamento registrado/);

    const paymentKey = [...fake.store.keys()].find((key) =>
      key.startsWith("orderPayments/")
    )!;
    await orderRepo.undoPayment(paymentKey.split("/")[1], {
      reason: "devolvi o sinal ao cliente",
    });
    [closing] = await closingRepo.getAll();
    expect(closing.totals.expectedCashCents).toBe(3500);

    await expect(orderRepo.delete("ord-1")).rejects.toThrow(LockedDayError);
    await orderRepo.delete("ord-1", { reason: "pedido cancelado e devolvido" });
    expect(fake.store.has("orders/ord-1")).toBe(false);

    [closing] = await closingRepo.getAll();
    expect(closing.totals.expectedCashCents).toBe(3500);
    expect(closing.corrections.map((c) => c.action)).toEqual([
      "pedido_cancelado",
      "pagamento_pedido_desfeito",
      "pedido_excluido",
    ]);
  });

  it("corrige a contagem com motivo e recalcula a diferença", async () => {
    await seedDay();
    const closing = await closingRepo.closeDay({
      dateCivil: D,
      countedCashCents: 9000,
      note: "faltou troco",
    });
    await expect(
      closingRepo.correctCountedCash(closing.id!, 9500, { reason: " " })
    ).rejects.toThrow(/motivo/);
    const corrected = await closingRepo.correctCountedCash(closing.id!, 9500, {
      reason: "contei errado, tinha nota dobrada",
    });
    expect(corrected.countedCashCents).toBe(9500);
    expect(corrected.differenceCents).toBe(0);
    expect(corrected.corrected).toBe(true);
    expect(corrected.corrections[0].changes).toContainEqual(
      expect.objectContaining({ label: "Dinheiro contado" })
    );
  });

  it("fecha dia passado em aberto depois (catch-up) sem andar a trava para trás", async () => {
    await seedDay();
    await txRepo.save(service(2000, D2, "dinheiro"));
    await closingRepo.closeDay({ dateCivil: D2, countedCashCents: 2000 });
    expect(fake.store.get("cashClosingLocks/dono-1")?.lockedThrough).toBe(D2);

    // D já estava travado pelo fechamento de D2.
    await expect(txRepo.save(service(500, D, "pix"))).rejects.toThrow(
      LockedDayError
    );

    const catchUp = await closingRepo.closeDay({
      dateCivil: D,
      countedCashCents: 9500,
    });
    expect(catchUp.totals.expectedCashCents).toBe(9500);
    expect(fake.store.get("cashClosingLocks/dono-1")?.lockedThrough).toBe(D2);

    // Correção em D recalcula o fechamento de D, não o de D2.
    await txRepo.save(service(500, D, "dinheiro"), {
      reason: "venda esquecida",
    });
    const closings = await closingRepo.getAll();
    const closingD = closings.find((c) => c.dateCivil === D)!;
    const closingD2 = closings.find((c) => c.dateCivil === D2)!;
    expect(closingD.totals.expectedCashCents).toBe(10000);
    expect(closingD.corrected).toBe(true);
    expect(closingD2.corrected).toBe(false);
  });

  it("venda com estoque em dia fechado só entra como correção (estoque junto)", async () => {
    fake.seed("products/p1", {
      name: "Caderno pautado",
      code: 101,
      costPriceCents: 650,
      salePriceCents: 1200,
      supplier: "Papelaria Central",
      stock: 10,
      userId: "dono-1",
      createdAt: "2026-12-01T12:00:00.000Z",
      updatedAt: "2026-12-01T12:00:00.000Z",
    });
    await closingRepo.closeDay({ dateCivil: D, countedCashCents: 0 });
    const sale = new Transaction({
      type: "sale",
      valueCents: 2400,
      items: [
        { productId: "p1", name: "Caderno pautado", quantity: 2, unitPriceCents: 1200 },
      ],
      date: D,
      paymentMethod: "pix",
    } as never);
    await expect(txRepo.createWithStock(sale)).rejects.toThrow(LockedDayError);
    expect(fake.store.get("products/p1")?.stock).toBe(10);

    await txRepo.createWithStock(sale, [], { reason: "venda esquecida" });
    expect(fake.store.get("products/p1")?.stock).toBe(8);
    const [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowByMethod.pix).toBe(2400);
    expect(closing.totals.expectedCashCents).toBe(0);
  });

  it("fechar hoje trava o recebimento de fiado de hoje até a correção", async () => {
    const today = todayCivilDate();
    const fiadoId = await txRepo.save(fiadoSale(3000, D));
    await closingRepo.closeDay({ dateCivil: today, countedCashCents: 0 });
    await expect(txRepo.markAsPaid(fiadoId, "dinheiro")).rejects.toThrow(
      LockedDayError
    );
    await txRepo.markAsPaid(fiadoId, "dinheiro", {
      reason: "cliente pagou depois do fechamento",
    });
    const [closing] = await closingRepo.getAll();
    expect(closing.totals.inflowBySource.fiados).toBe(3000);
    expect(closing.totals.expectedCashCents).toBe(3000);
    expect(closing.differenceCents).toBe(-3000);
  });
});
