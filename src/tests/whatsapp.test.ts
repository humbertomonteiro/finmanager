import { describe, expect, it } from "vitest";
import {
  DEFAULT_GENTLE_TEMPLATE,
  DEFAULT_OVERDUE_TEMPLATE,
} from "../domain/entities/ShopSettings";
import { Transaction } from "../domain/entities/Transaction";
import {
  buildChargeMessage,
  buildWhatsAppUrl,
  chooseChargeTemplateKind,
  normalizeBrazilianPhone,
  renderChargeTemplate,
} from "../domain/services/whatsapp";

const TODAY = "2026-12-15";

// Intl usa espaço não-quebrável depois de "R$"; normaliza para comparar.
const plain = (s: string) => s.replace(/\u00a0/g, " ");

const sale = (overrides: Record<string, unknown> = {}) =>
  new Transaction({
    type: "credit_sale",
    valueCents: 10000, // 11000 com acréscimo
    customerName: "Maria Souza",
    date: "2026-12-10",
    description: "Caderno e caneta",
    ...overrides,
  });

describe("normalizeBrazilianPhone", () => {
  it("aceita os formatos comuns e devolve 55 + DDD + número", () => {
    expect(normalizeBrazilianPhone("(11) 98765-4321")).toBe("5511987654321");
    expect(normalizeBrazilianPhone("+55 11 98765-4321")).toBe("5511987654321");
    expect(normalizeBrazilianPhone("5511987654321")).toBe("5511987654321");
    expect(normalizeBrazilianPhone("11 3456-7890")).toBe("551134567890");
    expect(normalizeBrazilianPhone("011987654321")).toBe("5511987654321");
    expect(normalizeBrazilianPhone("85999990001")).toBe("5585999990001");
  });

  it("recusa números inválidos ou curtos demais", () => {
    expect(normalizeBrazilianPhone("")).toBeNull();
    expect(normalizeBrazilianPhone(undefined)).toBeNull();
    expect(normalizeBrazilianPhone(null)).toBeNull();
    expect(normalizeBrazilianPhone("9999")).toBeNull();
    expect(normalizeBrazilianPhone("98765-4321")).toBeNull();
    expect(normalizeBrazilianPhone("11 88765-4321")).toBeNull(); // 11 dígitos sem 9
    expect(normalizeBrazilianPhone("00 98765-4321")).toBeNull(); // DDD inválido
  });
});

describe("mensagem de cobrança", () => {
  it("preenche os marcadores com total, vencimento mais próximo e Pix", () => {
    const older = sale({ id: "a", date: "2026-11-05", description: "Mochila" });
    const newer = sale({
      id: "b",
      date: "2026-12-10",
      valueCents: 5000,
      description: "Caderno",
    });
    const message = buildChargeMessage({
      template: DEFAULT_GENTLE_TEMPLATE,
      customerName: "Maria Souza",
      openSales: [newer, older],
      pixKey: "loja@exemplo.com",
    });
    expect(plain(message)).toContain("Olá, Maria!");
    expect(plain(message)).toContain("Mochila");
    expect(plain(message)).toContain("Caderno");
    expect(plain(message)).toContain("R$ 165,00");
    expect(plain(message)).toContain("30/11/2026");
    expect(plain(message)).toContain("Chave Pix para pagamento: loja@exemplo.com");
    expect(plain(message)).not.toContain("{nome}");
    expect(plain(message)).not.toContain("{pix}");
  });

  it("sem chave Pix, a linha do Pix some sem deixar buraco", () => {
    const message = buildChargeMessage({
      template: DEFAULT_GENTLE_TEMPLATE,
      customerName: "Maria Souza",
      openSales: [sale()],
      pixKey: "",
    });
    expect(plain(message)).not.toContain("Pix");
    expect(plain(message)).not.toContain("\n\n\n");
    expect(plain(message)).toContain("R$ 110,00");
  });

  it("mostra o saldo quando a venda já recebeu parte", () => {
    const partial = sale({
      paidAmountCents: 1000,
      lastPaymentAt: "2026-12-12",
    });
    const message = buildChargeMessage({
      template: DEFAULT_GENTLE_TEMPLATE,
      customerName: "Maria Souza",
      openSales: [partial],
      pixKey: "chave",
    });
    expect(plain(message)).toContain("saldo R$ 100,00 (de R$ 110,00)");
    expect(plain(message)).toContain("Total: R$ 100,00");
  });

  it("escolhe o modelo de atrasado quando há venda vencida", () => {
    const overdue = sale({ date: "2026-11-05" });
    const current = sale({ id: "b", date: "2026-12-10" });
    expect(chooseChargeTemplateKind([current], TODAY)).toBe("gentle");
    expect(chooseChargeTemplateKind([current, overdue], TODAY)).toBe("overdue");
    const message = buildChargeMessage({
      template: DEFAULT_OVERDUE_TEMPLATE,
      customerName: "Maria Souza",
      openSales: [overdue],
      pixKey: "chave",
    });
    expect(plain(message)).toContain("venceu");
  });

  it("renderChargeTemplate troca marcadores repetidos", () => {
    const out = renderChargeTemplate("{nome}, total {total}. Obrigado, {nome}!", {
      nome: "Ana",
      itens: "- item",
      total: "R$ 10,00",
      vencimento: "31/12/2026",
      pix: "",
    });
    expect(out).toBe("Ana, total R$ 10,00. Obrigado, Ana!");
  });

  it("buildWhatsAppUrl codifica a mensagem", () => {
    const url = buildWhatsAppUrl("5511987654321", "Olá, Maria! Total: R$ 110,00");
    expect(url.startsWith("https://wa.me/5511987654321?text=")).toBe(true);
    expect(decodeURIComponent(url.split("?text=")[1])).toBe(
      "Olá, Maria! Total: R$ 110,00"
    );
  });
});
