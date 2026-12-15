import type { CashClosing } from "../entities/CashClosing";
import type { CorrectionInput } from "../services/cashClosing";

export interface CloseDayInput {
  /** Dia civil a fechar (AAAA-MM-DD); hoje ou um dia passado em aberto. */
  dateCivil: string;
  /** Dinheiro contado na gaveta, em centavos. */
  countedCashCents: number;
  /** Observação (obrigatória quando a diferença não é zero). */
  note?: string;
}

export interface ICashClosingRepository {
  getAll(): Promise<CashClosing[]>;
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
