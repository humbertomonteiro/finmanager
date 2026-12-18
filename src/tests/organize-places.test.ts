import { describe, expect, it } from "vitest";
import { Transaction } from "../domain/entities/Transaction";
import { CreditPayment } from "../domain/entities/CreditPayment";
import { OrderPayment } from "../domain/entities/OrderPayment";
import { CashClosing } from "../domain/entities/CashClosing";
import {
  normalizePlaceRules,
  normalizeShopSettings,
} from "../domain/entities/ShopSettings";
import { computeDaySummary } from "../domain/services/cashClosing";
import {
  cardSettlements,
  computePlaceBalances,
  effectivePlaceOf,
  type MoneyEntries,
} from "../domain/services/moneyPlaces";
import {
  applyAssignments,
  applyPlaceRuleToTransaction,
  collectMoneyMovements,
  collectUnorganized,
  groupUnorganized,
  organizeProgress,
  placeFromRules,
  planAssignments,
  restoreAssignments,
  suggestPlaceForText,
} from "../domain/services/organizePlaces";
import { buildTimeline } from "../domain/services/timeline";
import {
  cashClosingToFirestore,
  creditPaymentFromFirestore,
  creditPaymentToFirestore,
  orderPaymentFromFirestore,
  orderPaymentToFirestore,
  transactionFromFirestore,
  transactionToFirestore,
} from "../infrastructure/repositories/moneyMapping";
import {
  shopSettingsFromFirestore,
  shopSettingsToFirestore,
} from "../infrastructure/repositories/FirebaseSettingsRepository";

const item = (valueCents: number, name = "Caderno") => [
  {
    productId: "p1",
    name,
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
  description: string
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

function payment(
  id: string,
  date: string,
  valueCents: number,
  paymentMethod: string,
  description: string
): Transaction {
  return new Transaction({
    id,
    type: "payment",
    valueCents,
    date,
    paymentMethod,
    description,
  });
}

function entries(overrides: Partial<MoneyEntries> = {}): MoneyEntries {
  return {
    transactions: [
      // Já organizado pela forma: Pix → Conta
      sale("v-pix", "2026-11-10", 10000, "pix", "Venda balcão"),
      // Sem lugar, com sinal de Pix
      sale("v-sinal-pix", "2026-11-10", 5000, "nao_informado", "Cliente pagou no pix"),
      // Sem lugar, com sinal de transferência (com acento)
      sale("v-transf", "2026-11-11", 7000, "nao_informado", "Recebido por transferência"),
      // Sem lugar, com sinal de cartão
      sale("v-cartao", "2026-11-12", 8000, "outro", "Venda no cartão de crédito"),
      // Sem lugar, com sinal de dinheiro em espécie
      sale("v-especie", "2026-11-13", 3000, "nao_informado", "Pagou em espécie"),
      // Saída sem lugar, boleto
      payment("p-boleto", "2026-11-14", 4000, "nao_informado", "Boleto do fornecedor"),
      // Sem sinal nenhum
      sale("v-sem-sinal", "2026-11-15", 2000, "nao_informado", "Venda da tarde"),
      // Outro sem sinal
      payment("p-outro", "2026-11-16", 1500, "outro", "Papelaria"),
    ],
    creditPayments: [],
    orderPayments: [],
    moneyTransfers: [],
    ...overrides,
  };
}

describe("sugestões pela descrição", () => {
  it("reconhece Pix, transferência e TED como Conta, com ou sem acento", () => {
    expect(suggestPlaceForText("pagou no pix")?.place).toBe("conta");
    expect(suggestPlaceForText("Recebido por transferência")?.place).toBe("conta");
    expect(suggestPlaceForText("TRANSFERENCIA bancaria")?.place).toBe("conta");
    expect(suggestPlaceForText("caiu por TED")?.place).toBe("conta");
  });

  it("reconhece cartão, maquininha, crédito e débito como Maquininha", () => {
    expect(suggestPlaceForText("venda no cartão")?.place).toBe("maquininha");
    expect(suggestPlaceForText("passou na maquininha")?.place).toBe("maquininha");
    expect(suggestPlaceForText("cartao de credito")?.place).toBe("maquininha");
    expect(suggestPlaceForText("débito")?.place).toBe("maquininha");
  });

  it("reconhece dinheiro e espécie como Gaveta", () => {
    expect(suggestPlaceForText("pagou em dinheiro")?.place).toBe("gaveta");
    expect(suggestPlaceForText("recebido em espécie")?.place).toBe("gaveta");
    expect(suggestPlaceForText("ESPECIE")?.place).toBe("gaveta");
  });

  it("boleto sugere Conta; texto sem pista não sugere nada", () => {
    expect(suggestPlaceForText("boleto do fornecedor")?.place).toBe("conta");
    expect(suggestPlaceForText("venda da tarde")).toBeNull();
    expect(suggestPlaceForText("")).toBeNull();
  });

  it("palavra curta não casa no meio de outra palavra", () => {
    // "tédio" não é TED; "pixel" não é Pix.
    expect(suggestPlaceForText("ficou um tédio")).toBeNull();
    expect(suggestPlaceForText("adesivo pixel")).toBeNull();
  });
});

describe("coleta e agrupamento", () => {
  it("coleta só os movimentos sem lugar e conta o progresso", () => {
    const data = entries();
    const unorganized = collectUnorganized(data);
    expect(unorganized.map((e) => e.id).sort()).toEqual([
      "p-boleto",
      "p-outro",
      "v-cartao",
      "v-especie",
      "v-sem-sinal",
      "v-sinal-pix",
      "v-transf",
    ]);
    const progress = organizeProgress(data);
    expect(progress.totalMovements).toBe(8);
    expect(progress.organizedCount).toBe(1);
    expect(progress.unorganizedCount).toBe(7);
    // Entradas sem lugar (5000+7000+8000+3000+2000) − saídas (4000+1500)
    expect(progress.unorganizedNetCents).toBe(19500);
  });

  it("agrupa por palavra-chave, por 'outro' e por tipo+mês", () => {
    const groups = groupUnorganized(collectUnorganized(entries()));

    const pixGroup = groups.find((g) => g.keyword === "pix");
    expect(pixGroup?.suggestedPlace).toBe("conta");
    expect(pixGroup?.count).toBe(2);
    expect(pixGroup?.totalCents).toBe(12000);
    expect(pixGroup?.examples.length).toBeGreaterThan(0);

    const cardGroup = groups.find((g) => g.keyword === "cartao");
    expect(cardGroup?.suggestedPlace).toBe("maquininha");
    expect(cardGroup?.count).toBe(1);

    const cashGroup = groups.find((g) => g.keyword === "dinheiro");
    expect(cashGroup?.suggestedPlace).toBe("gaveta");

    const boletoGroup = groups.find((g) => g.keyword === "boleto");
    expect(boletoGroup?.suggestedPlace).toBe("conta");
    expect(boletoGroup?.totalCents).toBe(-4000);

    const outroGroup = groups.find((g) => g.id.startsWith("outro-"));
    expect(outroGroup?.suggestedPlace).toBeNull();
    expect(outroGroup?.entries.map((e) => e.id)).toEqual(["p-outro"]);

    const restGroup = groups.find((g) => g.id.startsWith("sem-sinal-"));
    expect(restGroup?.suggestedPlace).toBeNull();
    expect(restGroup?.title).toContain("novembro");
    expect(restGroup?.entries.map((e) => e.id)).toEqual(["v-sem-sinal"]);
  });

  it("inclui fiado legado pago, pagamento de fiado e de pedido sem lugar", () => {
    const legacy = new Transaction({
      id: "fiado-legado",
      type: "credit_sale",
      valueCents: 11000,
      baseValueCents: 10000,
      date: "2026-10-05",
      paymentMethod: "nao_informado",
      customerName: "Maria",
      description: "Fiado antigo pix",
      items: item(10000),
      isPaid: true,
      paidAmountCents: 11000,
      lastPaymentAt: "2026-11-02",
      paidAt: "2026-11-02",
      markupApplied: true,
      markupCents: 1000,
      markupPercentage: 10,
    });
    const creditPayment = new CreditPayment({
      id: "cp1",
      customerName: "João",
      amountCents: 6000,
      date: "2026-11-03",
      paymentMethod: "outro",
      allocations: [
        {
          transactionId: "outra-venda",
          amountCents: 6000,
          description: "Caderno",
          remainingAfterCents: 0,
        },
      ],
      remainingAfterCents: 0,
      status: "active",
    });
    const orderPayment = new OrderPayment({
      id: "op1",
      orderId: "ped1",
      customerName: "Ana",
      orderTitle: "Convites",
      amountCents: 9000,
      date: "2026-11-04",
      paymentMethod: "outro",
      remainingAfterCents: 0,
      isDeposit: false,
      status: "active",
    });
    const data = entries({
      transactions: [legacy],
      creditPayments: [creditPayment],
      orderPayments: [orderPayment],
    });

    const unorganized = collectUnorganized(data);
    expect(unorganized).toHaveLength(3);
    const legacyEntry = unorganized.find((e) => e.id === "fiado-legado");
    expect(legacyEntry?.legacyFiado).toBe(true);
    expect(legacyEntry?.kind).toBe("transaction");
    expect(legacyEntry?.dateCivil).toBe("2026-11-02");
    expect(legacyEntry?.signedCents).toBe(11000);

    const groups = groupUnorganized(unorganized);
    expect(groups.find((g) => g.keyword === "pix")?.count).toBe(1);
  });

  it("fiado ainda não recebido não é movimento de dinheiro", () => {
    const open = new Transaction({
      id: "fiado-aberto",
      type: "credit_sale",
      valueCents: 11000,
      baseValueCents: 10000,
      date: "2026-11-05",
      paymentMethod: "fiado",
      customerName: "Maria",
      items: item(10000),
      paidAmountCents: 0,
    });
    const data = entries({ transactions: [open] });
    expect(collectMoneyMovements(data)).toHaveLength(0);
    expect(organizeProgress(data).totalMovements).toBe(0);
  });
});

describe("atribuição em lote e desfazer", () => {
  it("organizar tudo zera o não informado sem mudar o total", () => {
    const data = entries();
    const before = computePlaceBalances(data);
    expect(before.naoInformadoCents).toBe(19500);
    expect(before.totalCents).toBe(29500);

    const groups = groupUnorganized(collectUnorganized(data));
    let organized = data;
    for (const group of groups) {
      const place = group.suggestedPlace ?? "gaveta";
      organized = applyAssignments(organized, planAssignments(group.entries, place));
    }

    const after = computePlaceBalances(organized);
    expect(after.naoInformadoCents).toBe(0);
    expect(after.totalCents).toBe(before.totalCents);
    // Conta: 10000 (pix) + 12000 (sinal pix) − 4000 (boleto)
    expect(after.contaCents).toBe(18000);
    // Maquininha: 8000 (cartão)
    expect(after.maquininhaCents).toBe(8000);
    // Gaveta: 3000 (espécie) + 2000 (sem sinal) − 1500 (outro)
    expect(after.gavetaCents).toBe(3500);
    expect(organizeProgress(organized).unorganizedCount).toBe(0);
  });

  it("desfazer restaura exatamente a classificação anterior", () => {
    const data = entries();
    const group = groupUnorganized(collectUnorganized(data)).find(
      (g) => g.keyword === "pix"
    )!;
    const assignments = planAssignments(group.entries, "conta");
    const organized = applyAssignments(data, assignments);
    expect(organizeProgress(organized).unorganizedCount).toBe(5);

    const restored = restoreAssignments(organized, assignments);
    expect(organizeProgress(restored).unorganizedCount).toBe(7);
    const tx = restored.transactions.find((t) => t.id === "v-sinal-pix");
    expect(tx?.moneyPlace).toBeUndefined();
    expect(tx?.placeAssignedAt).toBeUndefined();
    expect(computePlaceBalances(restored)).toEqual(computePlaceBalances(data));
  });

  it("reclassificar guarda o lugar anterior para desfazer", () => {
    const data = entries();
    const first = planAssignments(collectUnorganized(data).slice(0, 1), "gaveta");
    const once = applyAssignments(data, first);
    const entry = collectMoneyMovements(once).find((e) => e.id === first[0].id)!;
    const second = planAssignments([entry], "conta");
    expect(second[0].previousPlace).toBe("gaveta");
    const twice = applyAssignments(once, second);
    const back = restoreAssignments(twice, second);
    expect(
      back.transactions.find((t) => t.id === first[0].id)?.moneyPlace
    ).toBe("gaveta");
  });

  it("organizar para Maquininha não cria previsão de liquidação nem taxa", () => {
    const data = entries();
    const config = { cardFeePercentage: 4, cardSettlementDays: 1 };
    const before = cardSettlements(data, config);
    const cardGroup = groupUnorganized(collectUnorganized(data)).find(
      (g) => g.keyword === "cartao"
    )!;
    const organized = applyAssignments(
      data,
      planAssignments(cardGroup.entries, "maquininha")
    );
    expect(cardSettlements(organized, config)).toEqual(before);
    expect(computePlaceBalances(organized).settledFeesCents).toBe(0);
  });

  it("linha do tempo usa o lugar efetivo", () => {
    const data = entries();
    const group = groupUnorganized(collectUnorganized(data)).find(
      (g) => g.keyword === "dinheiro"
    )!;
    const organized = applyAssignments(data, planAssignments(group.entries, "gaveta"));
    const timeline = buildTimeline(
      organized.transactions,
      organized.creditPayments,
      organized.orderPayments
    );
    const entry = timeline.find((e) => e.transaction?.id === "v-especie");
    expect(entry?.place).toBe("gaveta");
    expect(effectivePlaceOf({ moneyPlace: "conta", paymentMethod: "dinheiro" })).toBe(
      "conta"
    );
  });
});

describe("dia fechado", () => {
  it("organizar lançamentos de dia fechado não reescreve o fechamento nem muda o total", () => {
    const day = "2026-11-10";
    const data = entries();
    const totals = computeDaySummary(day, data);
    const closing = new CashClosing({
      id: `dono__${day}`,
      userId: "dono",
      date: day,
      totals,
      countedCashCents: totals.expectedCashCents,
      differenceCents: 0,
      closedAt: "2026-11-10T23:00:00.000Z",
      corrected: false,
      correctionIds: [],
      corrections: [],
    });
    const closingBefore = cashClosingToFirestore(closing, "dono");
    const balancesBefore = computePlaceBalances(data);

    // Organiza os lançamentos daquele dia (v-sinal-pix → Conta).
    const dayEntries = collectUnorganized(data).filter((e) => e.dateCivil === day);
    expect(dayEntries.map((e) => e.id)).toEqual(["v-sinal-pix"]);
    const organized = applyAssignments(data, planAssignments(dayEntries, "conta"));

    // O documento gravado do fechamento é o mesmo objeto: nada o reescreve.
    const closingAfter = cashClosingToFirestore(closing, "dono");
    expect(closingAfter.totals).toEqual(closingBefore.totals);
    expect(closingAfter.countedCashCents).toBe(closingBefore.countedCashCents);
    expect(closingAfter.differenceCents).toBe(closingBefore.differenceCents);
    expect(closingAfter.corrected).toBe(false);
    expect(closingAfter.corrections).toEqual([]);

    // Totais do dia (entradas/saídas/líquido) não mudam ao reclassificar.
    const totalsAfter = computeDaySummary(day, organized);
    expect(totalsAfter.totalInflowCents).toBe(totals.totalInflowCents);
    expect(totalsAfter.totalOutflowCents).toBe(totals.totalOutflowCents);
    expect(totalsAfter.netCents).toBe(totals.netCents);
    expect(totalsAfter.inflowByMethod).toEqual(totals.inflowByMethod);

    // Saldo em caixa igual; só a divisão entre lugares mudou.
    const balancesAfter = computePlaceBalances(organized);
    expect(balancesAfter.totalCents).toBe(balancesBefore.totalCents);
    expect(balancesAfter.contaCents).toBe(balancesBefore.contaCents + 5000);
    expect(balancesAfter.naoInformadoCents).toBe(
      balancesBefore.naoInformadoCents - 5000
    );
  });

  it("organizar para Gaveta reflete no esperado do dia aberto", () => {
    const day = "2026-11-13";
    const data = entries();
    const before = computeDaySummary(day, data);
    expect(before.expectedCashCents).toBe(0);
    const dayEntries = collectUnorganized(data).filter((e) => e.dateCivil === day);
    const organized = applyAssignments(data, planAssignments(dayEntries, "gaveta"));
    const after = computeDaySummary(day, organized);
    expect(after.expectedCashCents).toBe(3000);
    expect(after.netCents).toBe(before.netCents);
  });
});

describe("regras para lançamentos futuros", () => {
  const rules = [
    { keyword: "pix", place: "conta" as const },
    { keyword: "feira", place: "gaveta" as const },
  ];

  it("lançamento novo sem forma conhecida nasce classificado pela regra", () => {
    const tx = sale("novo", "2026-12-01", 2500, "nao_informado", "Venda pix da manhã");
    const withRule = applyPlaceRuleToTransaction(tx, rules);
    expect(withRule.moneyPlace).toBe("conta");
    expect(withRule.placeAssignedAt).toBeInstanceOf(Date);
  });

  it("forma conhecida não é sobrescrita pela regra", () => {
    const tx = sale("novo2", "2026-12-01", 2500, "dinheiro", "Venda pix da manhã");
    expect(applyPlaceRuleToTransaction(tx, rules).moneyPlace).toBeUndefined();
    expect(placeFromRules("pix", "cartao", rules)).toBeUndefined();
  });

  it("sem regra casando, nada muda; 'outro' também recebe regra", () => {
    const tx = sale("novo3", "2026-12-01", 2500, "nao_informado", "Venda balcão");
    expect(applyPlaceRuleToTransaction(tx, rules)).toBe(tx);
    expect(placeFromRules("venda na feira", "outro", rules)).toBe("gaveta");
    expect(placeFromRules("venda na feira", "outro", [])).toBeUndefined();
  });

  it("normalização das regras é tolerante", () => {
    expect(normalizePlaceRules(undefined)).toEqual([]);
    expect(normalizePlaceRules("pix")).toEqual([]);
    expect(
      normalizePlaceRules([
        { keyword: " pix ", place: "conta" },
        { keyword: "PIX", place: "gaveta" },
        { keyword: "", place: "conta" },
        { keyword: "x".repeat(61), place: "conta" },
        { keyword: "boleto", place: "lugar-inventado" },
        null,
        { keyword: "feira", place: "gaveta" },
      ])
    ).toEqual([
      { keyword: "pix", place: "conta" },
      { keyword: "feira", place: "gaveta" },
    ]);
    const settings = normalizeShopSettings({ placeRules: rules });
    expect(settings.placeRules).toEqual(rules);
    expect(normalizeShopSettings(null).placeRules).toEqual([]);
  });
});

describe("persistência (Firestore e backup)", () => {
  it("moneyPlace sobrevive ao mapeamento de transação e pagamentos", () => {
    const assignedAt = new Date("2026-12-18T10:00:00.000Z");
    const tx = new Transaction({
      ...sale("v1", "2026-11-10", 5000, "nao_informado", "pix").toDTO(),
      moneyPlace: "conta",
      placeAssignedAt: assignedAt,
    });
    const txPayload = transactionToFirestore(tx, "dono");
    expect(txPayload.moneyPlace).toBe("conta");
    expect(txPayload.placeAssignedAt).toBe(assignedAt.toISOString());
    const txBack = transactionFromFirestore(txPayload, "v1");
    expect(txBack.moneyPlace).toBe("conta");
    expect(txBack.placeAssignedAt?.toISOString()).toBe(assignedAt.toISOString());

    const cp = new CreditPayment({
      id: "cp1",
      customerName: "João",
      amountCents: 1000,
      date: "2026-11-10",
      paymentMethod: "outro",
      moneyPlace: "gaveta",
      placeAssignedAt: assignedAt,
      allocations: [
        {
          transactionId: "v1",
          amountCents: 1000,
          description: "Caderno",
          remainingAfterCents: 0,
        },
      ],
      remainingAfterCents: 0,
      status: "active",
    });
    const cpBack = creditPaymentFromFirestore(
      creditPaymentToFirestore(cp, "dono"),
      "cp1"
    );
    expect(cpBack.moneyPlace).toBe("gaveta");

    const op = new OrderPayment({
      id: "op1",
      orderId: "ped1",
      customerName: "Ana",
      orderTitle: "Convites",
      amountCents: 1000,
      date: "2026-11-10",
      paymentMethod: "outro",
      moneyPlace: "maquininha",
      placeAssignedAt: assignedAt,
      remainingAfterCents: 0,
      isDeposit: true,
      status: "active",
    });
    const opBack = orderPaymentFromFirestore(
      orderPaymentToFirestore(op, "dono"),
      "op1"
    );
    expect(opBack.moneyPlace).toBe("maquininha");
  });

  it("documento antigo sem moneyPlace lê sem classificação", () => {
    const payload = transactionToFirestore(
      sale("v1", "2026-11-10", 5000, "pix", "Venda"),
      "dono"
    );
    expect(payload.moneyPlace).toBeUndefined();
    expect(transactionFromFirestore(payload, "v1").moneyPlace).toBeUndefined();
    const legacyDoc = { ...payload, moneyPlace: "lugar-inventado" };
    expect(transactionFromFirestore(legacyDoc, "v1").moneyPlace).toBeUndefined();
  });

  it("placeRules sobrevivem ao mapeamento das configurações (backup v6)", () => {
    const settings = normalizeShopSettings({
      placeRules: [{ keyword: "pix", place: "conta" }],
    });
    const payload = shopSettingsToFirestore(settings, "dono");
    expect(payload.placeRules).toEqual([{ keyword: "pix", place: "conta" }]);
    const back = shopSettingsFromFirestore(payload, "dono");
    expect(back.placeRules).toEqual([{ keyword: "pix", place: "conta" }]);
    // Configurações antigas, sem o campo, leem com lista vazia.
    const oldPayload: Record<string, unknown> = { ...payload };
    delete oldPayload.placeRules;
    expect(shopSettingsFromFirestore(oldPayload, "dono").placeRules).toEqual([]);
  });
});
