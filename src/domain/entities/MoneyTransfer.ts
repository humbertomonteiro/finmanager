import { assertCivilDate, todayCivilDate } from "../civilDate";

/** Lugares onde o dinheiro da loja fica. */
export type MoneyPlace = "gaveta" | "conta" | "maquininha";

export const MONEY_PLACES: MoneyPlace[] = ["gaveta", "conta", "maquininha"];

export const MONEY_PLACE_LABELS: Record<MoneyPlace, string> = {
  gaveta: "Gaveta",
  conta: "Conta",
  maquininha: "Maquininha",
};

export function isMoneyPlace(value: unknown): value is MoneyPlace {
  return value === "gaveta" || value === "conta" || value === "maquininha";
}

export type MoneyTransferKind =
  | "deposito"
  | "liquidacao"
  | "transferencia"
  | "ajuste_inicial";

export type MoneyTransferStatus = "active" | "reversed";

export interface MoneyTransferProps {
  id?: string;
  userId?: string;
  kind: MoneyTransferKind;
  fromPlace: MoneyPlace;
  toPlace: MoneyPlace;
  /** Valor que chegou ao destino, em centavos. */
  amountCents: number;
  /** Taxa retida no caminho (liquidação da maquininha), em centavos. */
  feeCents?: number;
  /** Dia civil da movimentação (AAAA-MM-DD). */
  date: string;
  note?: string;
  /** Origem da liquidação (venda/pagamento no cartão), quando houver. */
  sourceKind?: "transaction" | "creditPayment" | "orderPayment";
  sourceId?: string;
  status: MoneyTransferStatus;
  createdAt?: Date;
  updatedAt?: Date;
  reversedAt?: Date;
}

/**
 * Movimentação entre lugares do dinheiro: depósito da gaveta na conta,
 * liquidação da maquininha (cartão que caiu) ou transferência manual.
 * Nunca é venda nem recebimento novo — só muda onde o dinheiro está.
 * Desfazer marca como `reversed`, como nos pagamentos.
 */
export class MoneyTransfer {
  private readonly props: MoneyTransferProps;

  constructor(props: MoneyTransferProps) {
    this.props = {
      ...props,
      feeCents: props.feeCents ?? 0,
      note: props.note?.trim() ? props.note.trim() : undefined,
      createdAt: props.createdAt ?? new Date(),
      updatedAt: props.updatedAt ?? new Date(),
    };
    this.validate();
  }

  private validate() {
    if (!isMoneyPlace(this.props.fromPlace) || !isMoneyPlace(this.props.toPlace)) {
      throw new Error("Informe de onde e para onde o dinheiro foi.");
    }
    if (this.props.fromPlace === this.props.toPlace) {
      throw new Error("A movimentação precisa sair de um lugar e chegar em outro.");
    }
    if (!Number.isSafeInteger(this.props.amountCents) || this.props.amountCents <= 0) {
      throw new Error("O valor da movimentação precisa ser maior que zero.");
    }
    if (!Number.isSafeInteger(this.props.feeCents) || (this.props.feeCents ?? 0) < 0) {
      throw new Error("Taxa da movimentação inválida.");
    }
    assertCivilDate(this.props.date, "data da movimentação");
    if (this.props.date > todayCivilDate()) {
      throw new Error("A data da movimentação não pode estar no futuro.");
    }
    if (this.props.kind === "liquidacao" && this.props.fromPlace !== "maquininha") {
      throw new Error("Liquidação sai sempre da maquininha.");
    }
    if (this.props.kind === "deposito" && this.props.fromPlace !== "gaveta") {
      throw new Error("Depósito sai sempre da gaveta.");
    }
    if (this.props.kind !== "liquidacao" && this.feeCents !== 0) {
      throw new Error("Só a liquidação da maquininha tem taxa.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get kind() { return this.props.kind; }
  get fromPlace() { return this.props.fromPlace; }
  get toPlace() { return this.props.toPlace; }
  get amountCents() { return this.props.amountCents; }
  get feeCents() { return this.props.feeCents ?? 0; }
  /** Valor bruto que saiu da origem (líquido + taxa). */
  get grossCents() { return this.props.amountCents + this.feeCents; }
  get dateCivil() { return this.props.date; }
  get note() { return this.props.note; }
  get sourceKind() { return this.props.sourceKind; }
  get sourceId() { return this.props.sourceId; }
  get status() { return this.props.status; }
  get isActive() { return this.props.status === "active"; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }
  get reversedAt() { return this.props.reversedAt; }

  get label(): string {
    if (this.props.kind === "deposito") return "Depósito na conta";
    if (this.props.kind === "liquidacao") return "Maquininha caiu na conta";
    if (this.props.kind === "ajuste_inicial") return "Ajuste inicial dos lugares";
    return `Transferência ${MONEY_PLACE_LABELS[this.props.fromPlace]} → ${MONEY_PLACE_LABELS[this.props.toPlace]}`;
  }

  public markReversed(at = new Date()) {
    if (this.props.status === "reversed") {
      throw new Error("Esta movimentação já foi desfeita.");
    }
    this.props.status = "reversed";
    this.props.reversedAt = at;
    this.props.updatedAt = at;
  }

  public toDTO(): MoneyTransferProps {
    return { ...this.props };
  }
}
