import {
  assertCivilDate,
  civilDateToDate,
  endOfMonthCivil,
  toCivilDate,
  todayCivilDate,
} from "../civilDate";
import { calculateMarkupCents, legacyMoneyToCents } from "../money";
import { isMoneyPlace, type MoneyPlace } from "./MoneyTransfer";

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
  /**
   * Lugar do dinheiro classificado à mão (tela "Organizar lugares").
   * Quando existe, manda sobre o lugar derivado da forma de pagamento.
   */
  moneyPlace?: MoneyPlace;
  /** Quando o lugar foi classificado à mão. */
  placeAssignedAt?: Date;
  /** Custo opcional do serviço (material etc.), em centavos. */
  serviceCostCents?: number;
  // Campos para venda fiado
  customerName?: string;
  customerId?: string;
  isPaid?: boolean;
  /** Dia civil do recebimento total (AAAA-MM-DD). */
  paidAt?: string;
  /** Dia civil do vencimento do fiado (AAAA-MM-DD). */
  dueDate?: string;
  /** Quanto já foi recebido deste fiado, em centavos (pagamentos parciais). */
  paidAmountCents: number;
  /** Dia civil do recebimento mais recente (parcial ou total). */
  lastPaymentAt?: string;
  /** IDs dos pagamentos de fiado que tocaram esta venda. */
  creditPaymentIds: string[];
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
  moneyPlace?: MoneyPlace | string;
  placeAssignedAt?: Date | string;
  serviceCostCents?: number;
  serviceCost?: number;
  customerName?: string;
  customerId?: string;
  isPaid?: boolean;
  paidAt?: Date | string;
  dueDate?: Date | string;
  paidAmountCents?: number;
  lastPaymentAt?: Date | string;
  creditPaymentIds?: string[];
  markupApplied?: boolean;
  markupCents?: number;
  markupPercentage?: number;
  /**
   * Serviço fiado novo: aplica o acréscimo sobre a base. Registros legados
   * de serviço fiado (sem percentual gravado) mantêm o valor como final,
   * sem acréscimo retroativo.
   */
  applyCreditMarkup?: boolean;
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
    const isCreditService = input.type === "credit_service";
    const subtotalCents = itemsSubtotalCents(items);
    const markupPercentage = input.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE;
    // Serviço fiado novo também recebe o acréscimo (decisão da usuária:
    // vale para lojinha e gráfica). Serviço fiado legado, sem percentual
    // gravado, mantém o valor como final — nada de acréscimo retroativo.
    const serviceMarkupApplies =
      isCreditService &&
      (input.applyCreditMarkup === true ||
        input.markupApplied === true ||
        typeof input.markupPercentage === "number");

    let baseValueCents: number;
    let markupCents = input.markupCents ?? 0;
    let markupApplied = input.markupApplied ?? false;
    let valueCents: number;

    if (isCreditSale && items.length > 0) {
      // A base do fiado é sempre derivável dos itens: subtotal − desconto.
      // Isso corrige registros legados em que o valor gravado não incluía
      // o acréscimo exibido (ou incluía com a flag desligada).
      baseValueCents = subtotalCents - discountCents;
      markupCents = calculateMarkupCents(Math.max(baseValueCents, 0), markupPercentage);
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
                Math.round(rawValue / (1 + markupPercentage / 100)),
                markupPercentage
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
        markupCents = calculateMarkupCents(Math.max(baseValueCents, 0), markupPercentage);
        valueCents = baseValueCents + markupCents;
        markupApplied = true;
      } else if (serviceMarkupApplies) {
        baseValueCents =
          typeof input.baseValueCents === "number" ? input.baseValueCents : rawValue;
        markupCents = calculateMarkupCents(Math.max(baseValueCents, 0), markupPercentage);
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
    const lastPaymentCivil = input.lastPaymentAt
      ? toCivilDate(input.lastPaymentAt) ?? undefined
      : undefined;
    const isCredit = input.type === "credit_sale" || input.type === "credit_service";

    // Recebido do fiado: campo novo manda; legado pago conta o total.
    const paidAmountCents = isCredit
      ? typeof input.paidAmountCents === "number"
        ? input.paidAmountCents
        : input.isPaid
          ? valueCents
          : 0
      : valueCents;
    const isPaid = isCredit ? paidAmountCents >= valueCents && valueCents > 0 : true;
    const lastPaymentAt = isCredit
      ? paidAmountCents > 0
        ? lastPaymentCivil ?? paidCivil
        : undefined
      : undefined;
    const dueDate = isCredit
      ? input.dueDate
        ? toCivilDate(input.dueDate) ?? endOfMonthCivil(dateCivil)
        : endOfMonthCivil(dateCivil)
      : undefined;
    const creditPaymentIds = Array.isArray(input.creditPaymentIds)
      ? [...new Set(input.creditPaymentIds.filter((id) => typeof id === "string" && id))]
      : [];

    const normalizedMethod = normalizePaymentMethod(input.paymentMethod, input.type);
    const paymentMethod: PaymentMethod = isCredit
      ? paidAmountCents === 0
        ? "fiado"
        : normalizedMethod === "fiado"
          ? "nao_informado"
          : normalizedMethod
      : normalizedMethod;

    const moneyPlace = isMoneyPlace(input.moneyPlace)
      ? input.moneyPlace
      : undefined;
    const placeAssignedAtRaw =
      input.placeAssignedAt instanceof Date
        ? input.placeAssignedAt
        : input.placeAssignedAt
          ? new Date(input.placeAssignedAt)
          : undefined;
    const placeAssignedAt =
      moneyPlace && placeAssignedAtRaw && !Number.isNaN(placeAssignedAtRaw.getTime())
        ? placeAssignedAtRaw
        : undefined;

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
      paymentMethod,
      ...(moneyPlace ? { moneyPlace } : {}),
      ...(placeAssignedAt ? { placeAssignedAt } : {}),
      serviceCostCents:
        typeof input.serviceCostCents === "number"
          ? input.serviceCostCents
          : typeof input.serviceCost === "number"
            ? legacyMoneyToCents(input.serviceCost)
            : undefined,
      customerName: input.customerName,
      customerId: input.customerId,
      isPaid,
      paidAt: isCredit ? (isPaid ? paidCivil ?? lastPaymentAt : undefined) : paidCivil,
      dueDate,
      paidAmountCents,
      lastPaymentAt,
      creditPaymentIds,
      markupApplied: isCredit ? markupApplied : false,
      markupCents: isCredit ? markupCents : 0,
      markupPercentage:
        isCredit && markupApplied ? markupPercentage : undefined,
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

    if (this.props.type === "credit_sale" || this.props.type === "credit_service") {
      const expectedMarkup = calculateMarkupCents(
        this.props.baseValueCents,
        this.props.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE
      );
      if (this.props.markupApplied) {
        if (this.props.markupCents !== expectedMarkup) {
          throw new Error("O acréscimo do fiado não confere com o valor base.");
        }
        if (this.props.valueCents !== this.props.baseValueCents + expectedMarkup) {
          throw new Error("O total do fiado precisa incluir o acréscimo.");
        }
      } else if (this.props.valueCents !== this.props.baseValueCents) {
        throw new Error("O valor do fiado ainda não inclui o acréscimo.");
      }

      if (!Number.isSafeInteger(this.props.paidAmountCents) || this.props.paidAmountCents < 0) {
        throw new Error("O valor já recebido do fiado é inválido.");
      }
      if (this.props.paidAmountCents > this.props.valueCents) {
        throw new Error(
          "O valor do fiado ficou menor que o já recebido. Desfaça o pagamento antes de reduzir o valor."
        );
      }
      if (this.props.dueDate) {
        assertCivilDate(this.props.dueDate, "data de vencimento");
        if (this.props.dueDate < this.props.date) {
          throw new Error("O vencimento não pode ser anterior à data da venda.");
        }
      }
      if (this.props.lastPaymentAt) {
        assertCivilDate(this.props.lastPaymentAt, "data de recebimento");
        if (this.props.lastPaymentAt < this.props.date) {
          throw new Error("A data de recebimento não pode ser anterior à venda.");
        }
        if (this.props.lastPaymentAt > todayCivilDate()) {
          throw new Error("A data de recebimento não pode estar no futuro.");
        }
      }
    }

    if (this.props.date > todayCivilDate()) {
      throw new Error("A data do lançamento não pode estar no futuro.");
    }
    if (this.props.paidAt && this.props.paidAt < this.props.date) {
      throw new Error("A data de recebimento não pode ser anterior à venda.");
    }
    if (this.props.paidAt && this.props.paidAt > todayCivilDate()) {
      throw new Error("A data de recebimento não pode estar no futuro.");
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
  /** Lugar classificado à mão, quando houver (manda sobre a forma). */
  get moneyPlace() {
    return this.props.moneyPlace;
  }
  get placeAssignedAt() {
    return this.props.placeAssignedAt;
  }

  /**
   * Classifica (ou limpa) o lugar do dinheiro sem mexer em valor, data
   * nem forma de pagamento — é a correção de classificação da tela
   * "Organizar lugares".
   */
  public assignMoneyPlace(place: MoneyPlace | undefined, at = new Date()) {
    if (place === undefined) {
      delete this.props.moneyPlace;
      delete this.props.placeAssignedAt;
    } else {
      if (!isMoneyPlace(place)) {
        throw new Error("Lugar do dinheiro inválido.");
      }
      this.props.moneyPlace = place;
      this.props.placeAssignedAt = at;
    }
    this.props.updatedAt = at;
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
  /** Vencimento do fiado; legado sem campo vence no fim do mês da venda. */
  get dueDateCivil(): string | undefined {
    if (!this.isCredit) return undefined;
    return this.props.dueDate ?? endOfMonthCivil(this.props.date);
  }
  get paidAmountCents() {
    return this.props.paidAmountCents;
  }
  /** Saldo ainda aberto do fiado, em centavos. */
  get remainingCents() {
    return this.isCredit ? Math.max(this.props.valueCents - this.props.paidAmountCents, 0) : 0;
  }
  get lastPaymentAtCivil() {
    return this.props.lastPaymentAt;
  }
  get creditPaymentIds(): string[] {
    return [...this.props.creditPaymentIds];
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
      return this.props.paidAmountCents > 0
        ? this.props.lastPaymentAt ?? this.props.paidAt ?? this.props.date
        : null;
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
    this.props.paidAmountCents = this.props.valueCents;
    this.props.paidAt = paidCivil;
    this.props.lastPaymentAt = paidCivil;
    this.props.paymentMethod = paymentMethod;
    // A forma agora é conhecida e define o lugar: a classificação
    // manual antiga (feita sobre o recebido legado) sai de cena.
    delete this.props.moneyPlace;
    delete this.props.placeAssignedAt;
    this.props.updatedAt = new Date();
  }

  public applyCreditMarkup(percentage = this.props.markupPercentage ?? CREDIT_MARKUP_PERCENTAGE) {
    if (!this.isCredit) {
      throw new Error("Acréscimo de fiado só se aplica a venda ou serviço fiado.");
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
      creditPaymentIds: [...this.props.creditPaymentIds],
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
  const hasPaymentRecords = original.creditPaymentIds.length > 0;
  // Valor final após a edição (base + acréscimo quando ele se aplica,
  // com o percentual do registro original).
  const editedValueCents = original.isCredit && original.markupApplied
    ? edited.baseValueCents + calculateMarkupCents(edited.baseValueCents, original.markupPercentage)
    : edited.valueCents;
  // Legado pago sem registros de pagamento: "pago" era só um status, sem
  // valor parcial real — o recebido acompanha o novo valor e continua
  // quitado (comportamento da 1B). Com registros, o recebido é intocável
  // — reduzir abaixo dele é recusado na validação, pedindo para desfazer
  // o pagamento antes.
  const paidAmountCents = original.isCredit
    ? hasPaymentRecords
      ? original.paidAmountCents
      : original.isPaid
        ? editedValueCents
        : Math.min(original.paidAmountCents, editedValueCents)
    : edited.paidAmountCents;
  const stillFullyPaid = original.isCredit && paidAmountCents >= editedValueCents && editedValueCents > 0;
  const paymentMethod =
    original.isCredit && paidAmountCents > 0
      ? edited.paymentMethod === "fiado" || edited.paymentMethod === "nao_informado"
        ? original.paymentMethod
        : edited.paymentMethod
      : original.isCredit
        ? "fiado"
        : edited.paymentMethod;

  // A classificação manual do lugar sobrevive à edição — exceto quando
  // a edição informa uma forma conhecida (Pix/dinheiro/cartão), que
  // passa a definir o lugar sozinha.
  const methodDefinesPlace =
    paymentMethod === "pix" ||
    paymentMethod === "dinheiro" ||
    paymentMethod === "cartao";

  return new Transaction({
    ...editedDto,
    id: original.id,
    userId: original.userId,
    type: original.type,
    date: edited.dateCivil,
    dueDate: edited.dueDateCivil,
    paymentMethod,
    moneyPlace: methodDefinesPlace
      ? undefined
      : (edited.moneyPlace ?? original.moneyPlace),
    placeAssignedAt: methodDefinesPlace
      ? undefined
      : (edited.placeAssignedAt ?? original.placeAssignedAt),
    isPaid: stillFullyPaid,
    paidAt: stillFullyPaid ? original.paidAtCivil ?? original.lastPaymentAtCivil : undefined,
    paidAmountCents,
    lastPaymentAt: paidAmountCents > 0 ? original.lastPaymentAtCivil ?? original.paidAtCivil : undefined,
    creditPaymentIds: original.creditPaymentIds,
    // O acréscimo é recalculado sobre a nova base pelo construtor,
    // preservando o percentual e a regra do registro original
    // (serviço fiado legado sem acréscimo continua sem).
    applyCreditMarkup: original.isCredit ? original.markupApplied : undefined,
    markupApplied: false,
    markupCents: 0,
    markupPercentage: original.isCredit && original.markupApplied
      ? original.markupPercentage
      : edited.markupApplied
        ? edited.markupPercentage
        : undefined,
    valueCents: edited.baseValueCents,
    baseValueCents: edited.baseValueCents,
  });
}
