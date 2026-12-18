import type { CashClosing } from "../entities/CashClosing";
import type { CorrectionInput } from "../services/cashClosing";

export interface CloseDayInput {
  /** Dia civil a fechar (AAAA-MM-DD); hoje ou um dia passado em aberto. */
  dateCivil: string;
  /** Dinheiro contado na gaveta, em centavos. */
  countedCashCents: number;
  /** Valor conferido no extrato da conta (opcional). */
  countedAccountCents?: number;
  /** Observação (obrigatória quando a diferença não é zero). */
  note?: string;
}

export interface ICashClosingRepository {
  getAll(): Promise<CashClosing[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (closings: CashClosing[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  /**
   * Fecha o dia: grava o fechamento com os totais de caixa e trava o
   * dia (e os anteriores). Um fechamento por data; futuro bloqueado.
   */
  closeDay(input: CloseDayInput): Promise<CashClosing>;
  /** Corrige a contagem de um dia fechado, com motivo registrado. */
  correctCountedCash(
    closingId: string,
    countedCashCents: number,
    correction: CorrectionInput
  ): Promise<CashClosing>;
  /** Apaga fechamentos, correções e a trava (só o reset do sistema). */
  deleteAllForOwner(): Promise<void>;
}
