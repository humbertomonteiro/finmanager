import { describe, expect, it } from "vitest";
import { endOfMonthCivil } from "../domain/civilDate";
import { Customer } from "../domain/entities/Customer";
import { FiadoCharge } from "../domain/entities/FiadoCharge";
import { Transaction } from "../domain/entities/Transaction";
import {
  allocatePayment,
  buildFiadoGroups,
  dueLabel,
  isOverdueSale,
  normalizeNameKey,
  summarizeFiado,
} from "../domain/services/fiado";

const TODAY = "2026-12-15";

const creditSale = (overrides: Record<string, unknown> = {}) =>
  new Transaction({
    type: "credit_sale",
    valueCents: 10000, // base; com acréscimo de 10% vira 11000
    customerName: "Maria Souza",
    date: "2026-12-10",
    ...overrides,
  });

describe("vencimento no fim do mês", () => {
  it("calcula o último dia civil do mês", () => {
    expect(endOfMonthCivil("2026-12-10")).toBe("2026-12-31");
    expect(endOfMonthCivil("2026-04-15")).toBe("2026-04-30");
    expect(endOfMonthCivil("2026-01-31")).toBe("2026-01-31");
  });

  it("fevereiro em ano comum e em ano bissexto", () => {
    expect(endOfMonthCivil("2026-02-10")).toBe("2026-02-28");
    expect(endOfMonthCivil("2024-02-10")).toBe("2024-02-29");
  });

  it("venda no último dia do mês vence no mesmo dia", () => {
    expect(endOfMonthCivil("2026-12-31")).toBe("2026-12-31");
    const tx = creditSale({ date: "2026-11-30" });
    expect(tx.dueDateCivil).toBe("2026-11-30");
  });

  it("fiado novo vence no fim do mês da venda por padrão", () => {
    expect(creditSale({ date: "2026-11-05" }).dueDateCivil).toBe("2026-11-30");
  });

  it("vencimento editado por venda é respeitado", () => {
    const tx = creditSale({ date: "2026-12-10", dueDate: "2027-01-15" });
    expect(tx.dueDateCivil).toBe("2027-01-15");
  });

  it("vencimento antes da venda é recusado", () => {
    expect(() => creditSale({ date: "2026-12-10", dueDate: "2026-12-01" })).toThrow(
      /vencimento/i
    );
  });

  it("fiado legado sem vencimento deriva o fim do mês na leitura", () => {
    const legacy = new Transaction({
      type: "credit_sale",
      value: 100,
      customerName: "Maria Souza",
      date: "2026-10-20",
    });
    expect(legacy.dueDateCivil).toBe("2026-10-31");
  });
});

describe("alocação de pagamento parcial", () => {
  const older = () => creditSale({ id: "a", date: "2026-11-05" }); // 11000
  const newer = () =>
    creditSale({ id: "b", date: "2026-12-10", valueCents: 5000 }); // 5500

  it("paga a venda mais antiga primeiro e reparte o restante", () => {
    const plan = allocatePayment([newer(), older()], 12000);
    expect(plan).toHaveLength(2);
    expect(plan[0].transaction.id).toBe("a");
    expect(plan[0].amountCents).toBe(11000);
    expect(plan[0].remainingAfterCents).toBe(0);
    expect(plan[1].transaction.id).toBe("b");
    expect(plan[1].amountCents).toBe(1000);
    expect(plan[1].remainingAfterCents).toBe(4500);
  });

  it("pagamento parcial respeita o que já foi recebido", () => {
    const partial = creditSale({
      id: "a",
      date: "2026-11-05",
      paidAmountCents: 1000,
      lastPaymentAt: "2026-12-01",
    });
    expect(partial.remainingCents).toBe(10000);
    const plan = allocatePayment([partial], 4000);
    expect(plan[0].remainingAfterCents).toBe(6000);
  });

  it("recusa pagamento acima do saldo aberto", () => {
    expect(() => allocatePayment([older(), newer()], 16501)).toThrow(
      /maior que o saldo/i
    );
  });

  it("recusa valor zero, negativo e cliente sem fiado aberto", () => {
    expect(() => allocatePayment([older()], 0)).toThrow(/maior que zero/i);
    expect(() => allocatePayment([older()], -100)).toThrow(/maior que zero/i);
    expect(() => allocatePayment([], 100)).toThrow(/não tem fiado/i);
  });

  it("vendas quitadas não entram na alocação", () => {
    const settled = creditSale({
      id: "s",
      date: "2026-10-01",
      paidAmountCents: 11000,
      lastPaymentAt: "2026-10-20",
    });
    const plan = allocatePayment([settled, older()], 11000);
    expect(plan).toHaveLength(1);
    expect(plan[0].transaction.id).toBe("a");
  });
});

describe("grupos de fiado por cliente", () => {
  it("ordena atrasados primeiro e soma os saldos restantes", () => {
    const overdue = creditSale({
      id: "o1",
      customerName: "Ana",
      date: "2026-11-05",
    });
    const current = creditSale({
      id: "c1",
      customerName: "Bruno",
      date: "2026-12-10",
      paidAmountCents: 1000,
      lastPaymentAt: "2026-12-12",
    });
    const groups = buildFiadoGroups([current, overdue], [], [], TODAY);
    expect(groups[0].customerName).toBe("Ana");
    expect(groups[0].hasOverdue).toBe(true);
    expect(groups[0].maxOverdueDays).toBe(15);
    expect(groups[1].customerName).toBe("Bruno");
    expect(groups[1].totalRemainingCents).toBe(10000);
    expect(groups[1].totalPaidCents).toBe(1000);
  });

  it("casa cliente cadastrado por nome sem acento e traz o telefone", () => {
    const customer = new Customer({
      id: "cust1",
      name: "José Silva",
      phone: "85999990001",
    });
    const sale = creditSale({ id: "x1", customerName: "JOSE SILVA" });
    const groups = buildFiadoGroups([sale], [customer], [], TODAY);
    expect(groups[0].customerId).toBe("cust1");
    expect(groups[0].phone).toBe("85999990001");
    expect(groups[0].customerName).toBe("José Silva");
  });

  it("anexa a última cobrança registrada ao grupo", () => {
    const sale = creditSale({ id: "x1" });
    const charge = new FiadoCharge({
      customerName: "Maria Souza",
      sentAt: "2026-12-14T12:00:00.000Z",
      templateKind: "gentle",
      totalCents: 11000,
      dueDate: "2026-12-31",
    });
    const groups = buildFiadoGroups([sale], [], [charge], TODAY);
    expect(groups[0].lastCharge?.sentAt).toBe("2026-12-14T12:00:00.000Z");
  });

  it("vendas quitadas vão para settledSales e fora do total aberto", () => {
    const settled = creditSale({
      id: "s1",
      paidAmountCents: 11000,
      lastPaymentAt: "2026-12-12",
    });
    const groups = buildFiadoGroups([settled], [], [], TODAY);
    expect(groups[0].openSales).toHaveLength(0);
    expect(groups[0].settledSales).toHaveLength(1);
    expect(groups[0].totalRemainingCents).toBe(0);
  });
});

describe("resumo e rótulos de vencimento", () => {
  it("separa atrasado de vence este mês", () => {
    const overdue = creditSale({ id: "o1", customerName: "Ana", date: "2026-11-05" });
    const dueThisMonth = creditSale({
      id: "d1",
      customerName: "Bruno",
      date: "2026-12-10",
      valueCents: 5000,
    });
    const future = creditSale({
      id: "f1",
      customerName: "Carla",
      date: "2026-12-10",
      dueDate: "2027-02-10",
      valueCents: 2000,
    });
    const summary = summarizeFiado([overdue, dueThisMonth, future], TODAY);
    expect(summary.totalReceivableCents).toBe(11000 + 5500 + 2200);
    expect(summary.overdueCents).toBe(11000);
    expect(summary.overdueSaleCount).toBe(1);
    expect(summary.dueThisMonthCents).toBe(5500);
    expect(summary.customerCount).toBe(3);
  });

  it("rótulos de vencimento em pt-BR", () => {
    const overdue = creditSale({ date: "2026-11-05" });
    expect(isOverdueSale(overdue, TODAY)).toBe(true);
    expect(dueLabel(overdue, TODAY)).toBe("Atrasado há 15 dias");
    const today = creditSale({ date: "2026-12-01", dueDate: TODAY });
    expect(dueLabel(today, TODAY)).toBe("Vence hoje");
    const tomorrow = creditSale({ date: "2026-12-01", dueDate: "2026-12-16" });
    expect(dueLabel(tomorrow, TODAY)).toBe("Vence amanhã");
    const later = creditSale({ date: "2026-12-01" });
    expect(dueLabel(later, TODAY)).toBe("Vence em 16 dias");
  });

  it("normalizeNameKey ignora acentos, caixa e espaços extras", () => {
    expect(normalizeNameKey("  José   Ávila ")).toBe("jose avila");
  });
});
