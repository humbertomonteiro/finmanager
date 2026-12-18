import { assertCivilDate, todayCivilDate } from "../civilDate";
import {
  isReceiptPaymentMethod,
  type CreditPaymentStatus,
  type ReceiptPaymentMethod,
} from "./CreditPayment";
import { isMoneyPlace, type MoneyPlace } from "./MoneyTransfer";

export type OrderPaymentStatus = CreditPaymentStatus;

export interface OrderPaymentProps {
  id?: string;
  userId?: string;
  orderId: string;
  customerId?: string;
  customerName: string;
  /** Título do pedido no momento do pagamento (para o recibo). */
  orderTitle: string;
  amountCents: number;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  date: string;
  paymentMethod: ReceiptPaymentMethod;
  /** Lugar classificado à mão (manda sobre a forma de recebimento). */
  moneyPlace?: MoneyPlace;
  /** Quando o lugar foi classificado à mão. */
  placeAssignedAt?: Date;
  /** Saldo do pedido logo depois deste pagamento, em centavos. */
  remainingAfterCents: number;
  /** Era o sinal (primeiro pagamento) do pedido? */
  isDeposit: boolean;
  status: OrderPaymentStatus;
  createdAt?: Date;
  updatedAt?: Date;
  reversedAt?: Date;
}

/**
 * Pagamento de pedido da gráfica (sinal ou saldo). Desfazer marca como
 * `reversed` (o histórico fica, o efeito some), como no fiado.
 */
export class OrderPayment {
  private readonly props: OrderPaymentProps;

  constructor(props: OrderPaymentProps) {
    this.props = {
      ...props,
      createdAt: props.createdAt ?? new Date(),
      updatedAt: props.updatedAt ?? new Date(),
    };
    this.validate();
  }

  private validate() {
    if (!this.props.orderId) {
      throw new Error("Pagamento sem pedido identificado.");
    }
    if (!this.props.customerName || this.props.customerName.trim().length < 2) {
      throw new Error("Nome do cliente é obrigatório no pagamento.");
    }
    if (!this.props.orderTitle || this.props.orderTitle.trim().length < 2) {
      throw new Error("Título do pedido é obrigatório no pagamento.");
    }
    if (!Number.isSafeInteger(this.props.amountCents) || this.props.amountCents <= 0) {
      throw new Error("O valor do pagamento precisa ser maior que zero.");
    }
    assertCivilDate(this.props.date, "data do pagamento");
    if (this.props.date > todayCivilDate()) {
      throw new Error("A data do pagamento não pode estar no futuro.");
    }
    if (!isReceiptPaymentMethod(this.props.paymentMethod)) {
      throw new Error("Informe como o pagamento foi recebido (Pix, dinheiro ou cartão).");
    }
    if (this.props.moneyPlace !== undefined && !isMoneyPlace(this.props.moneyPlace)) {
      throw new Error("Lugar do dinheiro inválido.");
    }
    if (
      !Number.isSafeInteger(this.props.remainingAfterCents) ||
      this.props.remainingAfterCents < 0
    ) {
      throw new Error("Saldo após o pagamento inválido.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get orderId() { return this.props.orderId; }
  get customerId() { return this.props.customerId; }
  get customerName() { return this.props.customerName; }
  get orderTitle() { return this.props.orderTitle; }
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
  get remainingAfterCents() { return this.props.remainingAfterCents; }
  get isDeposit() { return this.props.isDeposit; }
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

  public toDTO(): OrderPaymentProps {
    return { ...this.props };
  }
}
