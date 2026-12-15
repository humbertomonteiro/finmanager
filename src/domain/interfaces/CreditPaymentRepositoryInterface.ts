import type {
  CreditPayment,
  ReceiptPaymentMethod,
} from "../entities/CreditPayment";
import type { CorrectionInput } from "../services/cashClosing";

export interface RegisterCreditPaymentInput {
  customerId?: string;
  customerName: string;
  amountCents: number;
  /** Dia civil do recebimento (AAAA-MM-DD). */
  dateCivil: string;
  paymentMethod: ReceiptPaymentMethod;
  /** Correção de dia fechado (motivo), quando a data está travada. */
  correction?: CorrectionInput;
}

export interface ICreditPaymentRepository {
  getAll(): Promise<CreditPayment[]>;
  /** Registra o pagamento alocando da venda mais antiga para a mais nova, atomicamente. */
  registerPayment(input: RegisterCreditPaymentInput): Promise<CreditPayment>;
  /** Desfaz o pagamento restaurando os saldos, atomicamente. */
  undoPayment(
    paymentId: string,
    correction?: CorrectionInput
  ): Promise<CreditPayment>;
  deleteAllForOwner(): Promise<void>;
}
