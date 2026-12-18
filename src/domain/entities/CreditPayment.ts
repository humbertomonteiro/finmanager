import { assertCivilDate, todayCivilDate } from "../civilDate";
import type { PaymentMethod } from "./Transaction";
import { isMoneyPlace, type MoneyPlace } from "./MoneyTransfer";

export type ReceiptPaymentMethod = "pix" | "dinheiro" | "cartao" | "outro";

export type CreditPaymentStatus = "active" | "reversed";

export interface CreditPaymentAllocation {
  transactionId: string;
  amountCents: number;
  /** Descrição da venda no momento do pagamento (para o recibo). */
  description: string;
  /** Saldo da venda logo depois desta alocação, em centavos. */
  remainingAfterCents: number;
}

export interface CreditPaymentProps {
  id?: string;
  userId?: string;
  customerId?: string;
  customerName: string;
  amountCents: number;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  date: string;
  paymentMethod: ReceiptPaymentMethod;
  /** Lugar classificado à mão (manda sobre a forma de recebimento). */
  moneyPlace?: MoneyPlace;
  /** Quando o lugar foi classificado à mão. */
  placeAssignedAt?: Date;
  allocations: CreditPaymentAllocation[];
  /** Saldo total do cliente logo depois do pagamento, em centavos. */
  remainingAfterCents: number;
  status: CreditPaymentStatus;
  createdAt?: Date;
  updatedAt?: Date;
  reversedAt?: Date;
}

export function isReceiptPaymentMethod(
  value: unknown
): value is ReceiptPaymentMethod {
  return value === "pix" || value === "dinheiro" || value === "cartao" || value === "outro";
}

export function toReceiptPaymentMethod(
  value: PaymentMethod | string | undefined
): ReceiptPaymentMethod {
  if (isReceiptPaymentMethod(value)) return value;
  throw new Error("Informe como o fiado foi recebido (Pix, dinheiro ou cartão).");
}

/**
 * Pagamento de fiado: um recebimento do cliente, alocado da venda mais
 * antiga para a mais nova. Desfazer marca como `reversed` (o histórico
 * fica, o efeito some) e restaura os saldos das vendas alocadas.
 */
export class CreditPayment {
  private readonly props: CreditPaymentProps;

  constructor(props: CreditPaymentProps) {
    this.props = {
      ...props,
      allocations: props.allocations.map((a) => ({ ...a })),
      createdAt: props.createdAt ?? new Date(),
      updatedAt: props.updatedAt ?? new Date(),
    };
    this.validate();
  }

  private validate() {
    if (!this.props.customerName || this.props.customerName.trim().length < 2) {
      throw new Error("Nome do cliente é obrigatório no pagamento.");
    }
    if (!Number.isSafeInteger(this.props.amountCents) || this.props.amountCents <= 0) {
      throw new Error("O valor do pagamento precisa ser maior que zero.");
    }
    assertCivilDate(this.props.date, "data do pagamento");
    if (this.props.date > todayCivilDate()) {
      throw new Error("A data do pagamento não pode estar no futuro.");
    }
    if (!isReceiptPaymentMethod(this.props.paymentMethod)) {
      throw new Error("Informe como o fiado foi recebido (Pix, dinheiro ou cartão).");
    }
    if (this.props.moneyPlace !== undefined && !isMoneyPlace(this.props.moneyPlace)) {
      throw new Error("Lugar do dinheiro inválido.");
    }
    if (this.props.allocations.length === 0) {
      throw new Error("Pagamento sem venda alocada.");
    }
    let allocated = 0;
    for (const allocation of this.props.allocations) {
      if (!allocation.transactionId) {
        throw new Error("Alocação sem venda identificada.");
      }
      if (!Number.isSafeInteger(allocation.amountCents) || allocation.amountCents <= 0) {
        throw new Error("Valor alocado inválido.");
      }
      if (
        !Number.isSafeInteger(allocation.remainingAfterCents) ||
        allocation.remainingAfterCents < 0
      ) {
        throw new Error("Saldo após o pagamento inválido.");
      }
      allocated += allocation.amountCents;
    }
    if (allocated !== this.props.amountCents) {
      throw new Error("A soma das alocações não confere com o valor do pagamento.");
    }
    if (
      !Number.isSafeInteger(this.props.remainingAfterCents) ||
      this.props.remainingAfterCents < 0
    ) {
      throw new Error("Saldo restante inválido.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get customerId() { return this.props.customerId; }
  get customerName() { return this.props.customerName; }
  get amountCents() { return this.props.amountCents; }
  get dateCivil() { return this.props.date; }
  get paymentMethod() { return this.props.paymentMethod; }
  get moneyPlace() { return this.props.moneyPlace; }
  get placeAssignedAt() { return this.props.placeAssignedAt; }

  /** Classifica (ou limpa) o lugar sem mexer em valor nem data. */
  public assignMoneyPlace(place: MoneyPlace | undefined, at = new Date()) {
    if (place === undefined) {
      delete this.props.moneyPlace;
      delete this.props.placeAssignedAt;
    } else {
      if (!isMoneyPlace(place)) throw new Error("Lugar do dinheiro inválido.");
      this.props.moneyPlace = place;
      this.props.placeAssignedAt = at;
    }
    this.props.updatedAt = at;
  }
  get allocations(): CreditPaymentAllocation[] {
    return this.props.allocations.map((a) => ({ ...a }));
  }
  get remainingAfterCents() { return this.props.remainingAfterCents; }
  get status() { return this.props.status; }
  get isActive() { return this.props.status === "active"; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }
  get reversedAt() { return this.props.reversedAt; }

  public markReversed(at = new Date()) {
    if (this.props.status === "reversed") {
      throw new Error("Este pagamento já foi desfeito.");
    }
    this.props.status = "reversed";
    this.props.reversedAt = at;
    this.props.updatedAt = at;
  }

  public toDTO(): CreditPaymentProps {
    return {
      ...this.props,
      allocations: this.props.allocations.map((a) => ({ ...a })),
    };
  }
}
