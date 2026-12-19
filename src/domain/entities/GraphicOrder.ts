import { assertCivilDate, civilDateFromInstant, todayCivilDate } from "../civilDate";
import { formatMoneyCents } from "../money";

export type OrderStatus =
  | "novo"
  | "aguardando_sinal"
  | "em_producao"
  | "pronto"
  | "entregue"
  | "cancelado";

export const ORDER_STATUSES: OrderStatus[] = [
  "novo",
  "aguardando_sinal",
  "em_producao",
  "pronto",
  "entregue",
  "cancelado",
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  novo: "Novo",
  aguardando_sinal: "Aguardando sinal",
  em_producao: "Em produção",
  pronto: "Pronto",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    value === "novo" ||
    value === "aguardando_sinal" ||
    value === "em_producao" ||
    value === "pronto" ||
    value === "entregue" ||
    value === "cancelado"
  );
}

export interface OrderItem {
  description: string;
  quantity: number;
  unitPriceCents: number;
}

export interface GraphicOrderProps {
  id?: string;
  userId?: string;
  customerId?: string;
  customerName: string;
  title: string;
  items: OrderItem[];
  /** Valor total do pedido em centavos (autoritativo; itens são opcionais). */
  totalCents: number;
  /** Custo do material em centavos (opcional; sem custo, fora do lucro). */
  costCents?: number;
  /** Dia civil da entrega combinada (AAAA-MM-DD). */
  deliveryDate: string;
  notes?: string;
  status: OrderStatus;
  paidAmountCents: number;
  paymentIds: string[];
  /** Dia civil do último recebimento (AAAA-MM-DD). */
  lastPaymentAt?: string;
  /** Dia civil da entrega realizada (AAAA-MM-DD). */
  deliveredAt?: string;
  /** Dia civil do cancelamento (AAAA-MM-DD). */
  cancelledAt?: string;
  /** Instante do último aviso "pedido pronto" aberto no WhatsApp (ISO). */
  lastReadyNoticeAt?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

function assertCents(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} inválido.`);
  }
}

/**
 * Pedido da gráfica (ex.: copos personalizados para entregar em tal dia).
 *
 * Regras da usuária (registradas em 2026-12-15):
 * - o sinal é um valor livre que ela digita (sem percentual fixo);
 * - a produção só começa depois de um sinal registrado — sem sinal, o
 *   pedido fica aguardando e não entra em produção;
 * - a entrega só acontece com o valor total recebido;
 * - pedido cancelado retém o sinal (material/tempo já gasto): cancelar
 *   nunca devolve dinheiro sozinho.
 */
export class GraphicOrder {
  private readonly props: GraphicOrderProps;

  constructor(props: GraphicOrderProps) {
    this.props = {
      ...props,
      title: props.title?.trim() ?? "",
      customerName: props.customerName?.trim() ?? "",
      items: (props.items ?? []).map((item) => ({ ...item })),
      paymentIds: [...(props.paymentIds ?? [])],
      createdAt: props.createdAt ?? new Date(),
      updatedAt: props.updatedAt ?? new Date(),
    };
    this.validate();
  }

  private validate() {
    if (this.props.customerName.length < 2) {
      throw new Error("Informe o cliente do pedido.");
    }
    if (this.props.title.length < 2) {
      throw new Error("Descreva o pedido (ex.: 20 copos personalizados).");
    }
    if (this.props.title.length > 200) {
      throw new Error("A descrição do pedido é muito longa.");
    }
    assertCents(this.props.totalCents, "Valor total do pedido");
    if (this.props.totalCents <= 0) {
      throw new Error("O valor total do pedido precisa ser maior que zero.");
    }
    if (this.props.costCents !== undefined) {
      assertCents(this.props.costCents, "Custo do pedido");
    }
    assertCents(this.props.paidAmountCents, "Valor já recebido");
    if (this.props.paidAmountCents > this.props.totalCents) {
      throw new Error("O valor recebido não pode passar do total do pedido.");
    }
    assertCivilDate(this.props.deliveryDate, "data de entrega");
    if (!isOrderStatus(this.props.status)) {
      throw new Error("Status do pedido inválido.");
    }
    if (this.props.items.length > 100) {
      throw new Error("O pedido tem itens demais.");
    }
    for (const item of this.props.items) {
      if (!item.description || item.description.trim().length < 1) {
        throw new Error("Todo item do pedido precisa de descrição.");
      }
      if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
        throw new Error("A quantidade de um item precisa ser maior que zero.");
      }
      assertCents(item.unitPriceCents, "Preço do item");
    }
    if (this.props.lastPaymentAt !== undefined) {
      assertCivilDate(this.props.lastPaymentAt, "data do último pagamento");
    }
    if (this.props.deliveredAt !== undefined) {
      assertCivilDate(this.props.deliveredAt, "data da entrega");
    }
    if (this.props.cancelledAt !== undefined) {
      assertCivilDate(this.props.cancelledAt, "data do cancelamento");
    }
    // Invariantes das regras da usuária, também na leitura de dados gravados.
    if (
      (this.props.status === "em_producao" || this.props.status === "pronto") &&
      this.props.paidAmountCents <= 0
    ) {
      throw new Error(
        "Pedido em produção ou pronto precisa de sinal registrado."
      );
    }
    if (this.props.status === "entregue" && this.remainingCents > 0) {
      throw new Error("Pedido entregue precisa estar com o valor total recebido.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get customerId() { return this.props.customerId; }
  get customerName() { return this.props.customerName; }
  get title() { return this.props.title; }
  get items(): OrderItem[] {
    return this.props.items.map((item) => ({ ...item }));
  }
  get itemsTotalCents(): number {
    return this.props.items.reduce(
      (sum, item) => sum + item.quantity * item.unitPriceCents,
      0
    );
  }
  get totalCents() { return this.props.totalCents; }
  get costCents() { return this.props.costCents; }
  get deliveryDateCivil() { return this.props.deliveryDate; }
  get notes() { return this.props.notes; }
  get status() { return this.props.status; }
  get paidAmountCents() { return this.props.paidAmountCents; }
  get remainingCents(): number {
    return Math.max(this.props.totalCents - this.props.paidAmountCents, 0);
  }
  get paymentIds(): string[] {
    return [...this.props.paymentIds];
  }
  get lastPaymentAtCivil() { return this.props.lastPaymentAt; }
  get deliveredAtCivil() { return this.props.deliveredAt; }
  get cancelledAtCivil() { return this.props.cancelledAt; }
  get lastReadyNoticeAt() { return this.props.lastReadyNoticeAt; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }

  get isOpen(): boolean {
    return this.props.status !== "entregue" && this.props.status !== "cancelado";
  }
  get isWaitingDeposit(): boolean {
    return this.props.status === "novo" || this.props.status === "aguardando_sinal";
  }
  get hasDeposit(): boolean {
    return this.props.paidAmountCents > 0;
  }
  get isFullyPaid(): boolean {
    return this.remainingCents === 0;
  }
  /** Dia civil em que o pedido foi criado (para validar datas de pagamento). */
  get createdCivil(): string {
    return this.props.createdAt
      ? civilDateFromInstant(this.props.createdAt)
      : todayCivilDate();
  }

  /** Produção liberada: sinal registrado e pedido ainda na espera. */
  public canStartProduction(): boolean {
    return this.isWaitingDeposit && this.hasDeposit;
  }

  public startProduction(at = new Date()): void {
    if (this.props.status === "cancelado") {
      throw new Error("Pedido cancelado não entra em produção.");
    }
    if (this.props.status === "entregue") {
      throw new Error("Pedido já entregue.");
    }
    if (!this.hasDeposit) {
      throw new Error(
        "Registre o sinal para liberar a produção: sem sinal, o pedido fica aguardando."
      );
    }
    if (!this.isWaitingDeposit) {
      throw new Error("Este pedido já está em produção ou pronto.");
    }
    this.props.status = "em_producao";
    this.props.updatedAt = at;
  }

  public markAwaitingDeposit(at = new Date()): void {
    if (this.props.status !== "novo") {
      throw new Error("Só um pedido novo pode passar para aguardando sinal.");
    }
    this.props.status = "aguardando_sinal";
    this.props.updatedAt = at;
  }

  public markReady(at = new Date()): void {
    if (this.props.status !== "em_producao") {
      throw new Error("Só um pedido em produção pode ficar pronto.");
    }
    this.props.status = "pronto";
    this.props.updatedAt = at;
  }

  public canDeliver(): boolean {
    return this.props.status === "pronto" && this.isFullyPaid;
  }

  public deliver(deliveryCivil: string, at = new Date()): void {
    assertCivilDate(deliveryCivil, "data da entrega");
    if (deliveryCivil > todayCivilDate()) {
      throw new Error("A data da entrega não pode estar no futuro.");
    }
    if (this.props.status === "entregue") {
      throw new Error("Este pedido já foi entregue.");
    }
    if (this.props.status === "cancelado") {
      throw new Error("Pedido cancelado não pode ser entregue.");
    }
    if (this.props.status !== "pronto") {
      throw new Error("Marque o pedido como pronto antes de entregar.");
    }
    if (!this.isFullyPaid) {
      throw new Error(
        `Faltam ${formatMoneyCents(this.remainingCents)} para entregar: a entrega só libera com o valor total recebido.`
      );
    }
    this.props.status = "entregue";
    this.props.deliveredAt = deliveryCivil;
    this.props.updatedAt = at;
  }

  public cancel(cancelCivil: string, at = new Date()): void {
    assertCivilDate(cancelCivil, "data do cancelamento");
    if (this.props.status === "entregue") {
      throw new Error("Pedido entregue não pode ser cancelado.");
    }
    if (this.props.status === "cancelado") {
      throw new Error("Este pedido já está cancelado.");
    }
    // O sinal fica retido: cancelar não mexe nos pagamentos registrados.
    this.props.status = "cancelado";
    this.props.cancelledAt = cancelCivil;
    this.props.updatedAt = at;
  }

  /**
   * Aplica um pagamento já validado (valor, data e forma validados no
   * repositório/entidade do pagamento). O primeiro pagamento libera a
   * produção: pedido aguardando sinal passa a "em produção".
   */
  public applyPayment(
    amountCents: number,
    paymentId: string,
    dateCivil: string,
    at = new Date()
  ): void {
    if (this.props.status === "entregue") {
      throw new Error("Pedido já entregue não recebe novos pagamentos.");
    }
    if (this.props.status === "cancelado") {
      throw new Error("Pedido cancelado não recebe novos pagamentos.");
    }
    assertCents(amountCents, "Valor do pagamento");
    if (amountCents <= 0) {
      throw new Error("Informe um valor de pagamento maior que zero.");
    }
    if (amountCents > this.remainingCents) {
      throw new Error(
        `O valor é maior que o saldo do pedido (${formatMoneyCents(this.remainingCents)}). Confira o valor recebido.`
      );
    }
    assertCivilDate(dateCivil, "data do pagamento");
    if (dateCivil > todayCivilDate()) {
      throw new Error("A data do pagamento não pode estar no futuro.");
    }
    if (dateCivil < this.createdCivil) {
      throw new Error("A data do pagamento não pode ser anterior à criação do pedido.");
    }
    this.props.paidAmountCents += amountCents;
    if (!this.props.paymentIds.includes(paymentId)) {
      this.props.paymentIds.push(paymentId);
    }
    this.props.lastPaymentAt =
      this.props.lastPaymentAt && this.props.lastPaymentAt > dateCivil
        ? this.props.lastPaymentAt
        : dateCivil;
    if (this.isWaitingDeposit && this.hasDeposit) {
      this.props.status = "em_producao";
    }
    this.props.updatedAt = at;
  }

  /**
   * Desfaz o efeito de um pagamento (correção de engano). Se o pedido
   * ficar sem nenhum sinal, volta para aguardando sinal. Pedido
   * entregue não aceita desfazer: a entrega já aconteceu com o total
   * recebido, e a correção de um engano aí é um ajuste manual.
   */
  public revertPayment(
    amountCents: number,
    paymentId: string,
    remainingPaymentDates: string[],
    at = new Date()
  ): void {
    if (this.props.status === "entregue") {
      throw new Error(
        "Pedido já entregue: o pagamento não pode ser desfeito aqui. Registre um ajuste nas transações se houve engano."
      );
    }
    const newPaid = this.props.paidAmountCents - amountCents;
    if (newPaid < 0) {
      throw new Error(
        "O saldo do pedido não confere com este pagamento. Confira o histórico antes de desfazer."
      );
    }
    this.props.paidAmountCents = newPaid;
    this.props.paymentIds = this.props.paymentIds.filter((id) => id !== paymentId);
    this.props.lastPaymentAt =
      newPaid > 0
        ? [...remainingPaymentDates].sort().at(-1) ?? this.props.lastPaymentAt
        : undefined;
    if (
      newPaid === 0 &&
      (this.props.status === "em_producao" || this.props.status === "pronto")
    ) {
      this.props.status = "aguardando_sinal";
    }
    this.props.updatedAt = at;
  }

  public recordReadyNotice(at = new Date()): void {
    this.props.lastReadyNoticeAt = at.toISOString();
    this.props.updatedAt = at;
  }

  public toDTO(): GraphicOrderProps {
    return {
      ...this.props,
      items: this.props.items.map((item) => ({ ...item })),
      paymentIds: [...this.props.paymentIds],
    };
  }
}

export interface CreateGraphicOrderInput {
  customerId?: string;
  customerName: string;
  title: string;
  items?: OrderItem[];
  totalCents: number;
  costCents?: number;
  deliveryDate: string;
  notes?: string;
}

/** Pedido novo: sem sinal nasce "novo"; o sinal (se houver) libera a produção. */
export function createGraphicOrder(input: CreateGraphicOrderInput): GraphicOrder {
  return new GraphicOrder({
    customerId: input.customerId,
    customerName: input.customerName,
    title: input.title,
    items: input.items ?? [],
    totalCents: input.totalCents,
    costCents: input.costCents,
    deliveryDate: input.deliveryDate,
    notes: input.notes?.trim() ? input.notes.trim() : undefined,
    status: "novo",
    paidAmountCents: 0,
    paymentIds: [],
  });
}
