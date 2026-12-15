import {
  assertCivilDate,
  civilDateToDate,
  toCivilDate,
  todayCivilDate,
} from "../civilDate";
import { calculateMarkupCents, legacyMoneyToCents } from "../money";

export type TransactionType =
  | "sale"
  | "purchase"
  | "aporte"
  | "service"
  | "payment"
  | "credit_sale"
  | "credit_service"
  | "adjustment";

export const TRANSACTION_TYPES: TransactionType[] = [
  "sale",
  "purchase",
  "aporte",
  "service",
  "payment",
  "credit_sale",
  "credit_service",
  "adjustment",
];

export type PaymentMethod =
  | "pix"
  | "dinheiro"
  | "cartao"
  | "fiado"
  | "outro"
  | "nao_informado";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  fiado: "Fiado",
  outro: "Outro",
  nao_informado: "Não informado",
};

export function normalizePaymentMethod(
  value: unknown,
  type?: TransactionType
): PaymentMethod {
  if (
    value === "pix" ||
    value === "dinheiro" ||
    value === "cartao" ||
    value === "fiado" ||
    value === "outro" ||
    value === "nao_informado"
  ) {
    return value;
  }
  if (type === "credit_sale" || type === "credit_service") return "fiado";
  return "nao_informado";
}

export interface TransactionItem {
  productId: string;
  name: string;
  quantity: number;
  /** Preço unitário cobrado/pago, em centavos. */
  unitPriceCents: number;
  /** Snapshot do custo unitário no momento da venda, em centavos. */
  unitCostCents?: number;
  /** true quando o snapshot veio da migração (custo atual na época da migração). */
  unitCostEstimated?: boolean;
}

export interface TransactionItemInput {
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents?: number;
  unitPrice?: number;
  unitCostCents?: number;
  unitCost?: number;
  unitCostEstimated?: boolean;
}

export interface TransactionProps {
  id?: string;
  userId?: string;
  type: TransactionType;
  description?: string;
  /** Valor final em centavos (para fiado, já inclui o acréscimo). */
  valueCents: number;
  /** Valor antes do acréscimo de fiado (subtotal − desconto), em centavos. */
  baseValueCents: number;
  items?: TransactionItem[];
  discountCents?: number;
  /** Dia civil do lançamento (AAAA-MM-DD). */
  date: string;
  updatedAt?: Date;
  paymentMethod: PaymentMethod;
  /** Custo opcional do serviço (material etc.), em centavos. */
  serviceCostCents?: number;
  // Campos para venda fiado
  customerName?: string;
  customerId?: string;
  isPaid?: boolean;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  paidAt?: string;
  markupApplied?: boolean;
  markupCents?: number;
  markupPercentage?: number;
}

/** Entrada tolerante: aceita campos legados em reais/datas e normaliza. */
export interface TransactionInput {
  id?: string;
  userId?: string;
  type: TransactionType;
  description?: string;
  valueCents?: number;
  value?: number;
  baseValueCents?: number;
  items?: TransactionItemInput[];
  discountCents?: number;
  discount?: number;
  date?: Date | string;
  updatedAt?: Date | string;
  paymentMethod?: PaymentMethod | string;
  serviceCostCents?: number;
  serviceCost?: number;
  customerName?: string;
  customerId?: string;
  isPaid?: boolean;
  paidAt?: Date | string;
  markupApplied?: boolean;
  markupCents?: number;
  markupPercentage?: number;
}

export const CREDIT_MARKUP_PERCENTAGE = 10;

function resolveItem(item: TransactionItemInput): TransactionItem {
  const unitPriceCents =
    typeof item.unitPriceCents === "number"
      ? item.unitPriceCents
      : typeof item.unitPrice === "number"
        ? legacyMoneyToCents(item.unitPrice)
        : 0;
  const unitCostCents =
    typeof item.unitCostCents === "number"
      ? item.unitCostCents
      : typeof item.unitCost === "number"
        ? legacyMoneyToCents(item.unitCost)
        : undefined;
  return {
    productId: item.productId,
    name: item.name,
    quantity: item.quantity,
    unitPriceCents,
    ...(unitCostCents !== undefined ? { unitCostCents } : {}),
    ...(item.unitCostEstimated ? { unitCostEstimated: true } : {}),
  };
}

export function itemsSubtotalCents(items: TransactionItem[]): number {
  return items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
}

export class Transaction {
  private readonly props: TransactionProps;

  constructor(input: TransactionInput) {
    const items = (input.items ?? []).map(resolveItem);
    const discountCents =
      typeof input.discountCents === "number"
        ? input.discountCents
        : typeof input.discount === "number"
          ? legacyMoneyToCents(input.discount)
          : 0;

    const isCreditSale = input.type === "credit_sale";
    const subtotalCents = itemsSubtotalCents(items);

    let baseValueCents: number;
    let markupCents = input.markupCents ?? 0;
    let markupApplied = input.markupApplied ?? false;
    let valueCents: number;

    if (isCreditSale && items.length > 0) {
      // A base do fiado é sempre derivável dos itens: subtotal − desconto.
      // Isso corrige registros legados em que o valor gravado não incluía
      // o acréscimo exibido (ou incluía com a flag desligada).
      baseValueCents = subtotalCents - discountCents;
      const percentage = input.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE;
      markupCents = calculateMarkupCents(Math.max(baseValueCents, 0), percentage);
      valueCents = baseValueCents + markupCents;
      markupApplied = true;
    } else {
      const rawValue =
        typeof input.valueCents === "number"
          ? input.valueCents
          : typeof input.value === "number"
            ? legacyMoneyToCents(input.value)
            : 0;
      if (isCreditSale && markupApplied) {
        markupCents =
          typeof input.markupCents === "number"
            ? input.markupCents
            : calculateMarkupCents(
                Math.round(rawValue / (1 + CREDIT_MARKUP_PERCENTAGE / 100)),
                CREDIT_MARKUP_PERCENTAGE
              );
        baseValueCents =
          typeof input.baseValueCents === "number"
            ? input.baseValueCents
            : rawValue - markupCents;
        valueCents = rawValue;
      } else if (isCreditSale) {
        // Fiado sem itens (lançado só pelo valor): o valor é a base e o
        // acréscimo entra aqui — fiado nunca salva sem o acréscimo.
        baseValueCents =
          typeof input.baseValueCents === "number" ? input.baseValueCents : rawValue;
        markupCents = calculateMarkupCents(Math.max(baseValueCents, 0));
        valueCents = baseValueCents + markupCents;
        markupApplied = true;
      } else {
        baseValueCents =
          typeof input.baseValueCents === "number" ? input.baseValueCents : rawValue;
        valueCents = rawValue;
        markupCents = 0;
        markupApplied = false;
      }
    }

    const dateCivil = toCivilDate(input.date) ?? todayCivilDate();
    const paidCivil = input.paidAt ? toCivilDate(input.paidAt) ?? undefined : undefined;
    const isCredit = input.type === "credit_sale" || input.type === "credit_service";
    const isPaid = isCredit ? input.isPaid ?? false : true;

    this.props = {
      id: input.id,
      userId: input.userId,
      type: input.type,
      description: input.description,
      valueCents,
      baseValueCents,
      items,
      discountCents,
      date: assertCivilDate(dateCivil),
      updatedAt:
        input.updatedAt instanceof Date
          ? input.updatedAt
          : input.updatedAt
            ? new Date(input.updatedAt)
            : new Date(),
      paymentMethod: normalizePaymentMethod(input.paymentMethod, input.type),
      serviceCostCents:
        typeof input.serviceCostCents === "number"
          ? input.serviceCostCents
          : typeof input.serviceCost === "number"
            ? legacyMoneyToCents(input.serviceCost)
            : undefined,
      customerName: input.customerName,
      customerId: input.customerId,
      isPaid,
      paidAt: isPaid && isCredit ? paidCivil : paidCivil,
      markupApplied: isCreditSale ? markupApplied : false,
      markupCents: isCreditSale ? markupCents : 0,
      markupPercentage: isCreditSale
        ? input.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE
        : undefined,
    };
    this.validate();
  }

  private validate() {
    if (!TRANSACTION_TYPES.includes(this.props.type)) {
      throw new Error("Tipo de transação inválido.");
    }
    if (!Number.isSafeInteger(this.props.valueCents)) {
      throw new Error("O valor precisa estar em centavos inteiros.");
    }
    if (this.props.type !== "adjustment" && this.props.valueCents <= 0) {
      throw new Error("O valor precisa ser maior que zero.");
    }
    if (this.props.type === "adjustment" && this.props.valueCents !== 0) {
      throw new Error("Ajuste de estoque não tem valor financeiro.");
    }
    if (!Number.isSafeInteger(this.props.baseValueCents) || this.props.baseValueCents < 0) {
      throw new Error("O valor base é inválido.");
    }
    const discount = this.props.discountCents ?? 0;
    if (!Number.isSafeInteger(discount) || discount < 0) {
      throw new Error("O desconto não pode ser negativo.");
    }
    if (
      this.props.serviceCostCents !== undefined &&
      (!Number.isSafeInteger(this.props.serviceCostCents) || this.props.serviceCostCents < 0)
    ) {
      throw new Error("O custo do serviço não pode ser negativo.");
    }

    if (
      this.props.type === "credit_sale" &&
      (!this.props.customerName || this.props.customerName.trim().length < 2)
    ) {
      throw new Error("Nome do cliente é obrigatório para venda fiado.");
    }
    if (
      this.props.type === "credit_service" &&
      (!this.props.description || this.props.description.trim().length < 3)
    ) {
      throw new Error("Descrição do serviço é obrigatória.");
    }

    const needsItems =
      this.props.type === "sale" || this.props.type === "purchase";
    const items = this.props.items ?? [];
    if (needsItems && items.length === 0) {
      throw new Error("Adicione ao menos um produto.");
    }

    for (const item of items) {
      if (!item.productId) throw new Error("Item sem produto identificado.");
      if (!Number.isSafeInteger(item.quantity)) {
        throw new Error("A quantidade precisa ser um número inteiro.");
      }
      if (this.props.type === "adjustment") {
        if (item.quantity === 0) throw new Error("A quantidade do ajuste não pode ser zero.");
      } else if (item.quantity <= 0) {
        throw new Error("A quantidade precisa ser maior que zero.");
      }
      if (!Number.isSafeInteger(item.unitPriceCents) || item.unitPriceCents < 0) {
        throw new Error("O preço do item é inválido.");
      }
      if (
        item.unitCostCents !== undefined &&
        (!Number.isSafeInteger(item.unitCostCents) || item.unitCostCents < 0)
      ) {
        throw new Error("O custo do item é inválido.");
      }
    }

    if (needsItems || (this.props.type === "credit_sale" && items.length > 0)) {
      const subtotal = itemsSubtotalCents(items);
      if (discount > subtotal) {
        throw new Error("O desconto não pode ser maior que o subtotal.");
      }
      if (this.props.baseValueCents !== subtotal - discount) {
        throw new Error("O valor não confere com os itens e o desconto.");
      }
    } else if (this.props.type === "service" || this.props.type === "credit_service") {
      if (discount > this.props.baseValueCents + discount) {
        throw new Error("O desconto não pode ser maior que o valor do serviço.");
      }
    }

    if (this.props.type === "credit_sale") {
      const expectedMarkup = calculateMarkupCents(
        this.props.baseValueCents,
        this.props.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE
      );
      if (this.props.markupApplied) {
        if (this.props.markupCents !== expectedMarkup) {
          throw new Error("O acréscimo do fiado não confere com o valor base.");
        }
        if (this.props.valueCents !== this.props.baseValueCents + expectedMarkup) {
          throw new Error("O total do fiado precisa incluir o acréscimo de 10%.");
        }
      } else if (this.props.valueCents !== this.props.baseValueCents) {
        throw new Error("O valor do fiado ainda não inclui o acréscimo.");
      }
    }

    if (this.props.date > todayCivilDate()) {
      throw new Error("A data do lançamento não pode estar no futuro.");
    }
    if (this.props.paidAt && this.props.paidAt < this.props.date) {
      throw new Error("A data de recebimento não pode ser anterior à venda.");
    }
  }

  get id() {
    return this.props.id;
  }
  get userId() {
    return this.props.userId;
  }
  get type() {
    return this.props.type;
  }
  get valueCents() {
    return this.props.valueCents;
  }
  get baseValueCents() {
    return this.props.baseValueCents;
  }
  get description() {
    return this.props.description;
  }
  get items(): TransactionItem[] {
    return (this.props.items ?? []).map((item) => ({ ...item }));
  }
  get discountCents() {
    return this.props.discountCents ?? 0;
  }
  /** Dia civil do lançamento (AAAA-MM-DD). */
  get dateCivil() {
    return this.props.date;
  }
  /** Date representativo do dia civil, para exibições legadas. */
  get date() {
    return civilDateToDate(this.props.date);
  }
  get updatedAt() {
    return this.props.updatedAt;
  }
  get paymentMethod() {
    return this.props.paymentMethod;
  }
  get serviceCostCents() {
    return this.props.serviceCostCents;
  }
  get customerName() {
    return this.props.customerName;
  }
  get customerId() {
    return this.props.customerId;
  }
  get isPaid() {
    return this.props.isPaid;
  }
  get paidAtCivil() {
    return this.props.paidAt;
  }
  get paidAt() {
    return this.props.paidAt ? civilDateToDate(this.props.paidAt) : undefined;
  }
  get markupApplied() {
    return this.props.markupApplied ?? false;
  }
  get markupCents() {
    return this.props.markupCents ?? 0;
  }
  get markupPercentage() {
    return this.props.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE;
  }
  get isCredit() {
    return this.props.type === "credit_sale" || this.props.type === "credit_service";
  }
  get affectsStock() {
    return (
      this.props.type === "sale" ||
      this.props.type === "credit_sale" ||
      this.props.type === "purchase"
    );
  }
  /** Dia civil em que o dinheiro entra/sai (caixa). */
  get cashDateCivil(): string | null {
    if (this.isCredit) {
      return this.props.isPaid ? this.props.paidAt ?? this.props.date : null;
    }
    return this.props.date;
  }

  public markAsPaid(paymentMethod: PaymentMethod = "pix", paidDateCivil?: string) {
    if (!this.isCredit) {
      throw new Error("Apenas vendas fiado podem ser marcadas como pagas.");
    }
    if (paymentMethod === "fiado" || paymentMethod === "nao_informado") {
      throw new Error("Informe como o fiado foi recebido (Pix, dinheiro ou cartão).");
    }
    const paidCivil = paidDateCivil ? assertCivilDate(paidDateCivil, "data de recebimento") : todayCivilDate();
    if (paidCivil < this.props.date) {
      throw new Error("A data de recebimento não pode ser anterior à venda.");
    }
    this.props.isPaid = true;
    this.props.paidAt = paidCivil;
    this.props.paymentMethod = paymentMethod;
    this.props.updatedAt = new Date();
  }

  public applyCreditMarkup(percentage = CREDIT_MARKUP_PERCENTAGE) {
    if (this.props.type !== "credit_sale") {
      throw new Error("Acréscimo de fiado só se aplica a venda fiado.");
    }
    if (this.props.markupApplied) {
      return; // já aplicado: nunca duplica
    }
    const markup = calculateMarkupCents(this.props.baseValueCents, percentage);
    this.props.markupCents = markup;
    this.props.markupPercentage = percentage;
    this.props.valueCents = this.props.baseValueCents + markup;
    this.props.markupApplied = true;
    this.props.updatedAt = new Date();
  }

  public toDTO(): TransactionProps {
    return {
      ...this.props,
      items: (this.props.items ?? []).map((item) => ({ ...item })),
    };
  }
}

/**
 * Prepara a edição de uma transação preservando o que a edição não pode
 * mudar sozinha: status de pagamento e data de recebimento do fiado.
 * A data do lançamento vem da edição (campo de data explícito no formulário).
 */
export function mergeTransactionEdit(
  original: Transaction,
  edited: Transaction
): Transaction {
  const editedDto = edited.toDTO();
  const paymentMethod =
    original.isCredit && original.isPaid
      ? edited.paymentMethod === "fiado" || edited.paymentMethod === "nao_informado"
        ? original.paymentMethod
        : edited.paymentMethod
      : original.isCredit
        ? "fiado"
        : edited.paymentMethod;

  return new Transaction({
    ...editedDto,
    id: original.id,
    userId: original.userId,
    type: original.type,
    date: edited.dateCivil,
    paymentMethod,
    isPaid: original.isPaid,
    paidAt: original.paidAtCivil,
    // O acréscimo é recalculado sobre a nova base pelo caso de uso.
    markupApplied: false,
    markupCents: 0,
    valueCents: edited.baseValueCents,
    baseValueCents: edited.baseValueCents,
  });
}
