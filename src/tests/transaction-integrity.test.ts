import { describe, expect, it } from "vitest";
import { Transaction, mergeTransactionEdit } from "../domain/entities/Transaction";
import {
  computeStockDeltas,
  applyStockDelta,
  withCostSnapshots,
} from "../domain/services/stockDeltas";

const item = (quantity: number, unitPriceCents = 1200, unitCostCents?: number) => ({
  productId: "p1",
  name: "Caderno",
  quantity,
  unitPriceCents,
  unitCostCents,
});

describe("fiado: acréscimo exatamente uma vez", () => {
  it("cria fiado com base dos itens + 10%", () => {
    const tx = new Transaction({
      type: "credit_sale",
      valueCents: 2400,
      items: [item(2)],
      customerName: "Maria",
      date: "2026-12-10",
    });
    expect(tx.baseValueCents).toBe(2400);
    expect(tx.markupCents).toBe(240);
    expect(tx.valueCents).toBe(2640);
    expect(tx.markupApplied).toBe(true);
    expect(tx.paymentMethod).toBe("fiado");
    expect(tx.isPaid).toBe(false);
  });

  it("re-editar não aplica o acréscimo de novo", () => {
    const original = new Transaction({
      id: "t1",
      type: "credit_sale",
      valueCents: 2640,
      baseValueCents: 2400,
      markupCents: 240,
      markupApplied: true,
      items: [item(2)],
      customerName: "Maria",
      date: "2026-12-10",
    });
    // Edição muda a quantidade para 3: base 3600, acréscimo 360, total 3960.
    const edited = new Transaction({
      type: "credit_sale",
      valueCents: 3600,
      items: [item(3)],
      customerName: "Maria",
      date: "2026-12-10",
    });
    const merged = mergeTransactionEdit(original, edited);
    expect(merged.baseValueCents).toBe(3600);
    expect(merged.markupCents).toBe(360);
    expect(merged.valueCents).toBe(3960);
  });

  it("fiado legado sem flag ganha o acréscimo a partir dos itens", () => {
    const legacy = new Transaction({
      type: "credit_sale",
      value: 24, // valor legado gravado sem o acréscimo exibido
      items: [{ productId: "p1", name: "Caderno", quantity: 2, unitPrice: 12 }],
      customerName: "Maria",
      date: "2026-12-10",
    });
    expect(legacy.valueCents).toBe(2640);
    expect(legacy.markupApplied).toBe(true);
  });

  it("desconto entra na base antes do acréscimo", () => {
    const tx = new Transaction({
      type: "credit_sale",
      valueCents: 0,
      discountCents: 400,
      items: [item(2)],
      customerName: "Maria",
      date: "2026-12-10",
    });
    expect(tx.baseValueCents).toBe(2000);
    expect(tx.markupCents).toBe(200);
    expect(tx.valueCents).toBe(2200);
  });
});

describe("edição preserva data e status de pagamento", () => {
  it("editar fiado pago não reabre o recebimento nem muda a data de pagamento", () => {
    const original = new Transaction({
      id: "t1",
      type: "credit_sale",
      valueCents: 2640,
      baseValueCents: 2400,
      markupCents: 240,
      markupApplied: true,
      items: [item(2)],
      customerName: "Maria",
      date: "2026-12-01",
      isPaid: true,
      paidAt: "2026-12-05",
      paymentMethod: "pix",
    });
    const edited = new Transaction({
      type: "credit_sale",
      valueCents: 1200,
      items: [item(1)],
      customerName: "Maria",
      date: "2026-12-01",
    });
    const merged = mergeTransactionEdit(original, edited);
    expect(merged.isPaid).toBe(true);
    expect(merged.paidAtCivil).toBe("2026-12-05");
    expect(merged.dateCivil).toBe("2026-12-01");
    expect(merged.valueCents).toBe(1320);
    expect(merged.paymentMethod).toBe("pix");
  });

  it("data editada explicitamente é respeitada (não vira hoje)", () => {
    const original = new Transaction({
      id: "t2",
      type: "sale",
      valueCents: 1200,
      items: [item(1)],
      date: "2026-11-20",
      paymentMethod: "pix",
    });
    const edited = new Transaction({
      type: "sale",
      valueCents: 1200,
      items: [item(1)],
      date: "2026-11-25",
      paymentMethod: "pix",
    });
    const merged = mergeTransactionEdit(original, edited);
    expect(merged.dateCivil).toBe("2026-11-25");
  });

  it("rejeita data futura", () => {
    expect(
      () =>
        new Transaction({
          type: "service",
          valueCents: 1000,
          description: "Impressão",
          date: "2999-01-01",
        })
    ).toThrow(/futuro/);
  });
});

describe("delta de estoque na edição", () => {
  it("aumentar quantidade baixa só a diferença", () => {
    const deltas = computeStockDeltas("sale", [item(2)], [item(5)]);
    expect(deltas.get("p1")).toBe(-3);
  });

  it("reduzir quantidade devolve a diferença", () => {
    const deltas = computeStockDeltas("sale", [item(5)], [item(2)]);
    expect(deltas.get("p1")).toBe(3);
  });

  it("excluir venda devolve tudo; compra entra no estoque", () => {
    expect(computeStockDeltas("sale", [item(4)], []).get("p1")).toBe(4);
    expect(computeStockDeltas("purchase", [], [item(10)]).get("p1")).toBe(10);
    expect(computeStockDeltas("purchase", [item(10)], [item(7)]).get("p1")).toBe(-3);
  });

  it("estoque insuficiente falha sem aplicar", () => {
    expect(() => applyStockDelta(2, -5, "Caderno")).toThrow(/Estoque insuficiente/);
    expect(applyStockDelta(5, -5, "Caderno")).toBe(0);
  });

  it("snapshot de custo: item antigo mantém custo da época, item novo usa o atual", () => {
    const originalItems = [{ ...item(1, 1200, 650) }];
    const editedItems = [
      { productId: "p1", name: "Caderno", quantity: 2, unitPriceCents: 1200 },
      { productId: "p2", name: "Caneta", quantity: 1, unitPriceCents: 300 },
    ];
    const result = withCostSnapshots(
      editedItems,
      originalItems,
      new Map([
        ["p1", 900],
        ["p2", 120],
      ])
    );
    expect(result[0].unitCostCents).toBe(650);
    expect(result[1].unitCostCents).toBe(120);
  });
});

describe("serviço fiado e pagamentos parciais", () => {
  it("serviço fiado novo recebe o acréscimo de 10%", () => {
    const tx = new Transaction({
      type: "credit_service",
      valueCents: 5000,
      serviceCostCents: 2000,
      customerName: "Maria",
      description: "Canecas personalizadas",
      date: "2026-12-10",
      applyCreditMarkup: true,
    });
    expect(tx.baseValueCents).toBe(5000);
    expect(tx.markupCents).toBe(500);
    expect(tx.valueCents).toBe(5500);
    expect(tx.markupApplied).toBe(true);
    expect(tx.markupPercentage).toBe(10);
    expect(tx.dueDateCivil).toBe("2026-12-31");
  });

  it("serviço fiado legado mantém o valor como final (sem acréscimo retroativo)", () => {
    const legacy = new Transaction({
      type: "credit_service",
      value: 50,
      customerName: "Maria",
      description: "Canecas personalizadas",
      date: "2026-11-10",
    });
    expect(legacy.valueCents).toBe(5000);
    expect(legacy.markupCents).toBe(0);
    expect(legacy.markupApplied).toBe(false);
    expect(legacy.dueDateCivil).toBe("2026-11-30");
  });

  it("percentual configurado vale para lançamentos novos", () => {
    const tx = new Transaction({
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-12-10",
      markupPercentage: 5,
    });
    expect(tx.markupCents).toBe(500);
    expect(tx.valueCents).toBe(10500);
    expect(tx.markupPercentage).toBe(5);
  });

  it("pagamento parcial: isPaid deriva do recebido e o saldo resta", () => {
    const tx = new Transaction({
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-12-10",
      paidAmountCents: 4000,
      lastPaymentAt: "2026-12-12",
      creditPaymentIds: ["pay1"],
    });
    expect(tx.valueCents).toBe(11000);
    expect(tx.paidAmountCents).toBe(4000);
    expect(tx.remainingCents).toBe(7000);
    expect(tx.isPaid).toBe(false);
    expect(tx.lastPaymentAtCivil).toBe("2026-12-12");
    expect(tx.creditPaymentIds).toEqual(["pay1"]);
  });

  it("fiado legado pago conta o total como recebido", () => {
    const legacy = new Transaction({
      type: "credit_sale",
      value: 100,
      customerName: "Maria",
      date: "2026-11-10",
      isPaid: true,
      paidAt: "2026-11-20",
    });
    expect(legacy.paidAmountCents).toBe(legacy.valueCents);
    expect(legacy.remainingCents).toBe(0);
    expect(legacy.isPaid).toBe(true);
  });

  it("edição preserva o recebido e o percentual original", () => {
    const original = new Transaction({
      id: "t1",
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-12-10",
      markupPercentage: 10,
      paidAmountCents: 4000,
      lastPaymentAt: "2026-12-12",
      creditPaymentIds: ["pay1"],
    });
    const edited = new Transaction({
      type: "credit_sale",
      valueCents: 12000,
      customerName: "Maria",
      date: "2026-12-10",
      dueDate: "2027-01-10",
    });
    const merged = mergeTransactionEdit(original, edited);
    expect(merged.valueCents).toBe(13200);
    expect(merged.paidAmountCents).toBe(4000);
    expect(merged.remainingCents).toBe(9200);
    expect(merged.creditPaymentIds).toEqual(["pay1"]);
    expect(merged.dueDateCivil).toBe("2027-01-10");
  });

  it("edição abaixo do já recebido é recusada quando há pagamentos", () => {
    const original = new Transaction({
      id: "t1",
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-12-10",
      paidAmountCents: 4000,
      lastPaymentAt: "2026-12-12",
      creditPaymentIds: ["pay1"],
    });
    const edited = new Transaction({
      type: "credit_sale",
      valueCents: 3000, // vira 3300 com acréscimo < 4000 recebidos
      customerName: "Maria",
      date: "2026-12-10",
    });
    expect(() => mergeTransactionEdit(original, edited)).toThrow(
      /desfaça o pagamento/i
    );
  });

  it("legado pago sem registro de pagamento ajusta o recebido ao novo valor", () => {
    const original = new Transaction({
      id: "t1",
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria",
      date: "2026-11-10",
      isPaid: true,
      paidAt: "2026-11-20",
    });
    const edited = new Transaction({
      type: "credit_sale",
      valueCents: 8000,
      customerName: "Maria",
      date: "2026-11-10",
    });
    const merged = mergeTransactionEdit(original, edited);
    expect(merged.valueCents).toBe(8800);
    expect(merged.paidAmountCents).toBe(8800);
    expect(merged.isPaid).toBe(true);
  });
});

describe("dual-read de valores legados", () => {
  it("venda legada em reais vira centavos com itens convertidos", () => {
    const tx = new Transaction({
      type: "sale",
      value: 27,
      items: [
        { productId: "p1", name: "Caderno", quantity: 2, unitPrice: 12 },
        { productId: "p2", name: "Caneta", quantity: 1, unitPrice: 3 },
      ],
      date: "2026-12-10T15:00:00.000Z",
    });
    expect(tx.valueCents).toBe(2700);
    expect(tx.items[0].unitPriceCents).toBe(1200);
    expect(tx.dateCivil).toBe("2026-12-10");
  });

  it("serviço com custo opcional valida e guarda o custo", () => {
    const tx = new Transaction({
      type: "service",
      valueCents: 4500,
      serviceCostCents: 1500,
      description: "Impressão colorida",
      date: "2026-12-10",
      paymentMethod: "dinheiro",
    });
    expect(tx.serviceCostCents).toBe(1500);
    expect(tx.paymentMethod).toBe("dinheiro");
  });
});
