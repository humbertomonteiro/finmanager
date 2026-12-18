import type { ReceiptPaymentMethod } from "../entities/CreditPayment";
import type {
  CreateGraphicOrderInput,
  GraphicOrder,
} from "../entities/GraphicOrder";
import type { OrderPayment } from "../entities/OrderPayment";
import type { CorrectionInput } from "../services/cashClosing";
import type { MoneyPlace } from "../entities/MoneyTransfer";

export interface RegisterOrderPaymentInput {
  amountCents: number;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  dateCivil: string;
  paymentMethod: ReceiptPaymentMethod;
  /** Lugar vindo de uma regra futura (palavra-chave), quando houver. */
  moneyPlace?: MoneyPlace;
  /** Correção de dia fechado (motivo), quando a data está travada. */
  correction?: CorrectionInput;
}

export interface CreateOrderInput {
  order: CreateGraphicOrderInput;
  /** Sinal recebido já na criação (valor livre), se houver. */
  deposit?: RegisterOrderPaymentInput;
}

export interface UpdateOrderInput {
  title: string;
  items: GraphicOrder["items"];
  totalCents: number;
  costCents?: number;
  deliveryDate: string;
  notes?: string;
}

export interface IOrderRepository {
  getAll(): Promise<GraphicOrder[]>;
  getAllPayments(): Promise<OrderPayment[]>;
  /** Cria o pedido e, se houver sinal, o pagamento — atomicamente. */
  create(input: CreateOrderInput): Promise<{ order: GraphicOrder; payment?: OrderPayment }>;
  /** Edita dados do pedido (total nunca abaixo do recebido). */
  update(orderId: string, input: UpdateOrderInput): Promise<GraphicOrder>;
  /** Registra sinal/saldo atomicamente; o primeiro pagamento libera a produção. */
  registerPayment(orderId: string, input: RegisterOrderPaymentInput): Promise<OrderPayment>;
  /** Desfaz um pagamento restaurando o saldo (bloqueado após a entrega). */
  undoPayment(
    paymentId: string,
    correction?: CorrectionInput
  ): Promise<OrderPayment>;
  /** Novo → aguardando sinal (ela já pediu o sinal ao cliente). */
  markAwaitingDeposit(orderId: string): Promise<GraphicOrder>;
  /** Aguardando sinal → em produção (exige sinal registrado). */
  startProduction(orderId: string): Promise<GraphicOrder>;
  /** Em produção → pronto. */
  markReady(orderId: string): Promise<GraphicOrder>;
  /** Pronto → entregue (exige o valor total recebido). */
  deliver(
    orderId: string,
    deliveryCivil: string,
    correction?: CorrectionInput
  ): Promise<GraphicOrder>;
  /** Cancela retendo o sinal já recebido. */
  cancel(
    orderId: string,
    cancelCivil: string,
    correction?: CorrectionInput
  ): Promise<GraphicOrder>;
  /** Registra o aviso "pedido pronto" aberto no WhatsApp. */
  recordReadyNotice(orderId: string): Promise<GraphicOrder>;
  /** Exclui o pedido (só sem pagamentos registrados). */
  delete(orderId: string, correction?: CorrectionInput): Promise<void>;
  deleteAllForOwner(): Promise<void>;
}
