import { describe, expect, it } from "vitest";
import { CreditPayment } from "../domain/entities/CreditPayment";
import { Transaction } from "../domain/entities/Transaction";
import {
  buildReceiptText,
  paymentReceiptData,
  receiptFileName,
  saleReceiptData,
} from "../domain/services/receipt";

// Intl usa espaço não-quebrável depois de "R$"; normaliza para comparar.
const plain = (s: string) => s.replace(/\u00a0/g, " ");

const payment = (overrides: Record<string, unknown> = {}) =>
  new CreditPayment({
    id: "pay1",
    customerName: "Maria Souza",
    amountCents: 980,
    date: "2026-12-15",
    paymentMethod: "pix",
    allocations: [
      {
        transactionId: "t1",
        amountCents: 980,
        description: "2× Caderno",
        remainingAfterCents: 1000,
      },
    ],
    remainingAfterCents: 1000,
    status: "active",
    ...overrides,
  });

describe("recibo de pagamento de fiado", () => {
  it("texto traz loja, cliente, valor, método, itens e saldo restante", () => {
    const text = buildReceiptText(paymentReceiptData(payment(), "Lojinha da Escola"));
    expect(plain(text)).toContain("*Lojinha da Escola*");
    expect(plain(text)).toContain("*Recibo de pagamento*");
    expect(plain(text)).toContain("Recebi de Maria Souza o valor de R$ 9,80 em 15/12/2026, via Pix.");
    expect(plain(text)).toContain("- 2× Caderno — R$ 9,80");
    expect(plain(text)).toContain("Saldo restante do fiado: R$ 10,00");
  });

  it("pagamento final mostra conta quitada", () => {
    const text = buildReceiptText(
      paymentReceiptData(payment({ remainingAfterCents: 0 }), "")
    );
    expect(plain(text)).toContain("Conta quitada. Obrigado!");
    expect(plain(text)).not.toContain("Saldo restante");
  });

  it("nome do arquivo usa data e cliente sem acentos", () => {
    const data = paymentReceiptData(payment({ customerName: "José Ávila" }));
    expect(receiptFileName(data)).toBe("recibo-2026-12-15-jose-avila.png");
  });

  it("pagamento desfeito não conta como ativo", () => {
    expect(payment().isActive).toBe(true);
    expect(payment({ status: "reversed" }).isActive).toBe(false);
  });

  it("recusa alocações que não somam o valor do pagamento", () => {
    expect(() =>
      payment({
        allocations: [
          {
            transactionId: "t1",
            amountCents: 500,
            description: "Caderno",
            remainingAfterCents: 0,
          },
        ],
      })
    ).toThrow(/alocações/i);
  });
});

describe("recibo de venda à vista (componente compartilhado)", () => {
  it("venda à vista gera recibo com itens e total", () => {
    const sale = new Transaction({
      type: "sale",
      valueCents: 2400,
      items: [
        { productId: "p1", name: "Caderno", quantity: 2, unitPriceCents: 1200 },
      ],
      date: "2026-12-15",
      paymentMethod: "pix",
    });
    const text = buildReceiptText(saleReceiptData(sale, "Lojinha"));
    expect(plain(text)).toContain("Valor recebido: R$ 24,00 em 15/12/2026, via Pix.");
    expect(plain(text)).toContain("- Caderno × 2 — R$ 24,00");
    expect(plain(text)).toContain("Obrigado!");
  });

  it("fiado parcialmente pago mostra recebido e saldo", () => {
    const credit = new Transaction({
      type: "credit_sale",
      valueCents: 10000,
      customerName: "Maria Souza",
      date: "2026-12-10",
      paidAmountCents: 1000,
      lastPaymentAt: "2026-12-12",
      paymentMethod: "dinheiro",
    });
    const data = saleReceiptData(credit);
    expect(data.amountCents).toBe(1000);
    expect(data.remainingCents).toBe(10000);
    const text = buildReceiptText(data);
    expect(plain(text)).toContain("Saldo restante do fiado: R$ 100,00");
  });
});
