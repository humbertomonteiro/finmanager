import type {
  CreditPayment,
  ReceiptPaymentMethod,
} from "../entities/CreditPayment";
import type { CorrectionInput } from "../services/cashClosing";
import type { MoneyPlace } from "../entities/MoneyTransfer";

export interface RegisterCreditPaymentInput {
  customerId?: string;
  customerName: string;
  amountCents: number;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  dateCivil: string;
  paymentMethod: ReceiptPaymentMethod;
  /** Lugar vindo de uma regra futura (palavra-chave), quando houver. */
  moneyPlace?: MoneyPlace;
  /** Correção de dia fechado (motivo), quando a data está travada. */
  correction?: CorrectionInput;
}

export interface ICreditPaymentRepository {
  getAll(): Promise<CreditPayment[]>;
  /** Leitura do cache local (0 leituras de servidor); vazia se o cache ainda não sincronizou. */
  getAllFromCache(): Promise<CreditPayment[]>;
  /** Pagamentos recebidos no período civil [startCivil, endCivil], mais recentes primeiro. */
  getByPeriod(startCivil: string, endCivil: string): Promise<CreditPayment[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (payments: CreditPayment[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  /** Registra o pagamento alocando da venda mais antiga para a mais nova, atomicamente. */
  registerPayment(input: RegisterCreditPaymentInput): Promise<CreditPayment>;
  /** Desfaz o pagamento restaurando os saldos, atomicamente. */
  undoPayment(
    paymentId: string,
    correction?: CorrectionInput
  ): Promise<CreditPayment>;
  deleteAllForOwner(): Promise<void>;
}
