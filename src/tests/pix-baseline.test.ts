import { describe, expect, it } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { MoneyTransfer } from "../domain/entities/MoneyTransfer";
import {
  assertNewTransactionPaymentPlace,
  assertReceiptPlace,
  computePlaceBalances,
  receiptPlaceError,
  type MoneyEntries,
  type PlaceBalances,
} from "../domain/services/moneyPlaces";
import {
  applyAssignments,
  paymentSuggestionForText,
  pixBaselinePreview,
  restoreAssignments,
} from "../domain/services/organizePlaces";
import { planPlaceReconciliation } from "../domain/services/placeReconciliation";
import { todayCivilDate } from "../domain/civilDate";

const TODAY = todayCivilDate();

const item = (valueCents: number) => [
  {
    productId: "p1",
    name: "Caderno",
    quantity: 1,
    unitPriceCents: valueCents,
    unitCostCents: 0,
  },
];

function sale(
  id: string,
  date: string,
  valueCents: number,
  paymentMethod: string,
  description = "Venda"
): Transaction {
  return new Transaction({
    id,
    type: "sale",
    valueCents,
    date,
    paymentMethod,
    description,
    items: item(valueCents),
  });
}

function entries(transactions: Transaction[]): MoneyEntries {
  return {
    transactions,
    creditPayments: [],
    orderPayments: [],
    moneyTransfers: [],
  };
}

describe("começar do zero por Pix (baseline)", () => {
  const history = () =>
    entries([
      sale("sem-1", "2026-11-10", 5000, "nao_informado", "Venda da manhã"),
      sale("sem-2", "2026-11-11", 7000, "nao_informado", "Venda da tarde"),
      new Transaction({
        id: "sem-3",
        type: "payment",
        valueCents: 2000,
        date: "2026-11-12",
        paymentMethod: "nao_informado",
        description: "Conta de luz",
      }),
      sale("ok-pix", "2026-11-13", 10000, "pix", "Venda balcão"),
      sale("ok-dinheiro", "2026-11-14", 3000, "dinheiro", "Venda dinheiro"),
    ]);

  it("só os sem lugar vão para a Conta; forma explícita não é tocada", () => {
    const preview = pixBaselinePreview(history());
    expect(preview.assignments.map((a) => a.id).sort()).toEqual([
      "sem-1",
      "sem-2",
      "sem-3",
    ]);
    expect(preview.assignments.every((a) => a.place === "conta")).toBe(true);
    expect(preview.alreadyPlacedCount).toBe(2);
    expect(preview.explicitMethodCount).toBe(2);
  });

  it("prévia mostra entradas, saídas, líquido e total inalterado", () => {
    const preview = pixBaselinePreview(history());
    expect(preview.movementCount).toBe(3);
    expect(preview.inflowCents).toBe(12000);
    expect(preview.outflowCents).toBe(2000);
    expect(preview.netCents).toBe(10000);
    expect(preview.balancesAfter.naoInformadoCents).toBe(0);
    expect(preview.balancesAfter.totalCents).toBe(
      preview.balancesBefore.totalCents
    );
    expect(preview.balancesAfter.contaCents).toBe(
      preview.balancesBefore.contaCents + 10000
    );
    expect(preview.balancesAfter.gavetaCents).toBe(
      preview.balancesBefore.gavetaCents
    );
  });

  it("aplicar e desfazer restaura exatamente o estado anterior", () => {
    const original = history();
    const preview = pixBaselinePreview(original);
    const applied = applyAssignments(original, preview.assignments);
    expect(computePlaceBalances(applied).naoInformadoCents).toBe(0);

    const restored = restoreAssignments(applied, preview.assignments);
    const before = computePlaceBalances(original);
    const after = computePlaceBalances(restored);
    expect(after).toEqual(before);
    for (const tx of restored.transactions) {
      const originalTx = original.transactions.find((t) => t.id === tx.id)!;
      expect(tx.moneyPlace).toBe(originalTx.moneyPlace);
      expect(tx.dateCivil).toBe(originalTx.dateCivil);
      expect(tx.valueCents).toBe(originalTx.valueCents);
    }
  });

  it("não muda valores nem datas dos documentos (dia fechado intacto)", () => {
    const original = history();
    const preview = pixBaselinePreview(original);
    const applied = applyAssignments(original, preview.assignments);
    for (const tx of applied.transactions) {
      const originalTx = original.transactions.find((t) => t.id === tx.id)!;
      expect(tx.dateCivil).toBe(originalTx.dateCivil);
      expect(tx.valueCents).toBe(originalTx.valueCents);
      expect(tx.paymentMethod).toBe(originalTx.paymentMethod);
    }
  });
});

function balances(partial: Partial<PlaceBalances>): PlaceBalances {
  const gavetaCents = partial.gavetaCents ?? 0;
  const contaCents = partial.contaCents ?? 0;
  const maquininhaCents = partial.maquininhaCents ?? 0;
  const naoInformadoCents = partial.naoInformadoCents ?? 0;
  return {
    gavetaCents,
    contaCents,
    maquininhaCents,
    naoInformadoCents,
    settledFeesCents: partial.settledFeesCents ?? 0,
    totalCents:
      partial.totalCents ??
      gavetaCents + contaCents + maquininhaCents + naoInformadoCents,
  };
}

describe("reconciliação para o dinheiro de hoje", () => {
  it("tudo na Conta (pós-baseline): sai para Gaveta e Maquininha", () => {
    const plan = planPlaceReconciliation(
      balances({ contaCents: 24000 }),
      { gavetaCents: 5000, contaCents: 18000, maquininhaCents: 1000 },
      TODAY
    );
    expect(plan.canApply).toBe(true);
    expect(plan.distributionOnly).toBe(false);
    expect(plan.transfers).toEqual([
      expect.objectContaining({
        kind: "ajuste_inicial",
        fromPlace: "conta",
        toPlace: "gaveta",
        amountCents: 5000,
        feeCents: 0,
        dateCivil: TODAY,
      }),
      expect.objectContaining({
        kind: "ajuste_inicial",
        fromPlace: "conta",
        toPlace: "maquininha",
        amountCents: 1000,
        feeCents: 0,
      }),
    ]);
    expect(plan.finalBalances).toEqual({
      gavetaCents: 5000,
      contaCents: 18000,
      maquininhaCents: 1000,
    });
  });

  it("falta na gaveta e sobra na conta: movimentação cobre a falta", () => {
    const plan = planPlaceReconciliation(
      balances({ gavetaCents: 1000, contaCents: 9000 }),
      { gavetaCents: 4000, contaCents: 6000, maquininhaCents: 0 },
      TODAY
    );
    expect(plan.transfers).toHaveLength(1);
    expect(plan.transfers[0]).toMatchObject({
      fromPlace: "conta",
      toPlace: "gaveta",
      amountCents: 3000,
    });
    expect(plan.finalBalances.gavetaCents).toBe(4000);
  });

  it("sobra na gaveta volta para a conta", () => {
    const plan = planPlaceReconciliation(
      balances({ gavetaCents: 8000, contaCents: 2000 }),
      { gavetaCents: 3000, contaCents: 7000, maquininhaCents: 0 },
      TODAY
    );
    expect(plan.transfers).toHaveLength(1);
    expect(plan.transfers[0]).toMatchObject({
      fromPlace: "gaveta",
      toPlace: "conta",
      amountCents: 5000,
    });
  });

  it("saldos já batendo: nenhuma movimentação", () => {
    const plan = planPlaceReconciliation(
      balances({ gavetaCents: 1000, contaCents: 2000, maquininhaCents: 500 }),
      { gavetaCents: 1000, contaCents: 2000, maquininhaCents: 500 },
      TODAY
    );
    expect(plan.canApply).toBe(true);
    expect(plan.transfers).toEqual([]);
  });

  it("total divergente: só a distribuição, diferença fica na Conta", () => {
    const plan = planPlaceReconciliation(
      balances({ contaCents: 10000 }),
      { gavetaCents: 3000, contaCents: 6000, maquininhaCents: 0 },
      TODAY
    );
    expect(plan.canApply).toBe(true);
    expect(plan.distributionOnly).toBe(true);
    expect(plan.differenceCents).toBe(-1000);
    expect(plan.finalBalances).toEqual({
      gavetaCents: 3000,
      contaCents: 7000,
      maquininhaCents: 0,
    });
    expect(plan.contaDifferenceCents).toBe(1000);
    expect(plan.transfers).toHaveLength(1);
    expect(plan.transfers[0].amountCents).toBe(3000);
  });

  it("Gaveta + Maquininha acima do total do app bloqueia", () => {
    const plan = planPlaceReconciliation(
      balances({ contaCents: 5000 }),
      { gavetaCents: 4000, contaCents: 0, maquininhaCents: 2000 },
      TODAY
    );
    expect(plan.canApply).toBe(false);
    expect(plan.transfers).toEqual([]);
    expect(plan.blockedReason).toMatch(/mais do que todo o dinheiro/);
  });

  it("com movimentações sem lugar, manda fazer o baseline primeiro", () => {
    const plan = planPlaceReconciliation(
      balances({ contaCents: 5000, naoInformadoCents: 3000 }),
      { gavetaCents: 1000, contaCents: 7000, maquininhaCents: 0 },
      TODAY,
      { unorganizedCount: 2 }
    );
    expect(plan.canApply).toBe(false);
    expect(plan.blockedReason).toMatch(/coloque tudo na Conta \(Pix\)/);
  });

  it("valor contado negativo é recusado", () => {
    expect(() =>
      planPlaceReconciliation(
        balances({ contaCents: 5000 }),
        { gavetaCents: -1, contaCents: 0, maquininhaCents: 0 },
        TODAY
      )
    ).toThrow(/negativo/);
  });
});

describe("registro certinho: forma obrigatória nos recebimentos novos", () => {
  it("sem forma escolhida não passa", () => {
    expect(receiptPlaceError(undefined, undefined)).toMatch(/Escolha/);
    expect(receiptPlaceError("nao_informado", undefined)).toMatch(/Escolha/);
    expect(() => assertReceiptPlace(undefined, undefined)).toThrow();
  });

  it("'outro' exige o lugar escolhido", () => {
    expect(receiptPlaceError("outro", undefined)).toMatch(/Gaveta, Conta ou Maquininha/);
    expect(receiptPlaceError("outro", "gaveta")).toBeNull();
  });

  it("Pix, dinheiro e cartão já dizem o lugar", () => {
    expect(receiptPlaceError("pix", undefined)).toBeNull();
    expect(receiptPlaceError("dinheiro", undefined)).toBeNull();
    expect(receiptPlaceError("cartao", undefined)).toBeNull();
  });

  it("lançamento novo sem forma é recusado; fiado não recebido é isento", () => {
    const semForma = sale("n1", TODAY, 1000, "nao_informado");
    expect(() => assertNewTransactionPaymentPlace(semForma)).toThrow();

    const outroSemLugar = sale("n2", TODAY, 1000, "outro");
    expect(() => assertNewTransactionPaymentPlace(outroSemLugar)).toThrow();

    const outroComLugar = new Transaction({
      id: "n3",
      type: "sale",
      valueCents: 1000,
      date: TODAY,
      paymentMethod: "outro",
      moneyPlace: "gaveta",
      items: item(1000),
    });
    expect(() => assertNewTransactionPaymentPlace(outroComLugar)).not.toThrow();

    const fiado = new Transaction({
      id: "n4",
      type: "credit_sale",
      valueCents: 1000,
      date: TODAY,
      paymentMethod: "fiado",
      customerId: "c1",
      customerName: "Ana",
      items: item(1000),
    });
    expect(() => assertNewTransactionPaymentPlace(fiado)).not.toThrow();
  });

  it("sugestão pela descrição e pela regra guardada", () => {
    expect(paymentSuggestionForText("Cliente pagou no pix")).toMatchObject({
      method: "pix",
      place: "conta",
    });
    expect(
      paymentSuggestionForText("Entrega do bolo", [
        { keyword: "bolo", place: "gaveta" },
      ])
    ).toMatchObject({ method: "outro", place: "gaveta" });
    expect(paymentSuggestionForText("Venda da tarde")).toBeNull();
  });
});

describe("movimentação de ajuste inicial", () => {
  it("tem selo próprio e nunca tem taxa", () => {
    const transfer = new MoneyTransfer({
      id: "t1",
      userId: "dono-1",
      kind: "ajuste_inicial",
      fromPlace: "conta",
      toPlace: "gaveta",
      amountCents: 3000,
      date: TODAY,
      status: "active",
    });
    expect(transfer.label).toBe("Ajuste inicial dos lugares");
    expect(transfer.feeCents).toBe(0);

    expect(
      () =>
        new MoneyTransfer({
          id: "t2",
          userId: "dono-1",
          kind: "ajuste_inicial",
          fromPlace: "conta",
          toPlace: "gaveta",
          amountCents: 3000,
          feeCents: 100,
          date: TODAY,
          status: "active",
        })
    ).toThrow(/taxa/);
  });
});
