import { assertCivilDate, todayCivilDate } from "../civilDate";
import type { CashClosingTotals } from "../services/cashClosing";

export interface CashClosingChange {
  label: string;
  before: string;
  after: string;
}

export interface CashClosingCorrectionSummary {
  id: string;
  /** Motivo escrito pela usuária para corrigir um dia fechado. */
  reason: string;
  action: string;
  summary: string;
  /** Instante da correção (ISO). */
  createdAt: string;
  changes: CashClosingChange[];
}

export interface CashClosingProps {
  id?: string;
  userId?: string;
  /** Dia civil fechado (AAAA-MM-DD). */
  date: string;
  totals: CashClosingTotals;
  /** Dinheiro contado na gaveta, em centavos. */
  countedCashCents: number;
  /** contado − esperado, em centavos (negativo = faltou). */
  differenceCents: number;
  /** Movimento líquido da Conta no dia (Pix + transferências), em centavos. */
  accountExpectedCents?: number;
  /** Valor conferido no extrato da conta, em centavos (opcional). */
  countedAccountCents?: number;
  /** conferido − movimento esperado da conta, em centavos. */
  accountDifferenceCents?: number;
  /** Observação do fechamento (obrigatória quando a diferença não é zero). */
  note?: string;
  /** Instante em que o dia foi fechado (ISO). */
  closedAt: string;
  corrected: boolean;
  correctionIds: string[];
  corrections: CashClosingCorrectionSummary[];
  lastCorrectionId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

function assertInt(value: number, field: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${field} precisa estar em centavos inteiros.`);
  }
}

/**
 * Fechamento de caixa de um dia civil. Ao fechar, o dia fica travado:
 * lançamentos com data até esse dia só mudam pelo fluxo de correção,
 * com motivo registrado (decisão da usuária, 2026-12-15).
 */
export class CashClosing {
  private readonly props: CashClosingProps;

  constructor(props: CashClosingProps) {
    this.props = {
      ...props,
      note: props.note?.trim() ? props.note.trim() : undefined,
      correctionIds: [...(props.correctionIds ?? [])],
      corrections: (props.corrections ?? []).map((c) => ({
        ...c,
        changes: c.changes.map((change) => ({ ...change })),
      })),
      createdAt: props.createdAt ?? new Date(),
      updatedAt: props.updatedAt ?? new Date(),
    };
    this.validate();
  }

  private validate() {
    assertCivilDate(this.props.date, "data do fechamento");
    if (this.props.date > todayCivilDate()) {
      throw new Error("Não dá para fechar um dia que ainda não aconteceu.");
    }
    assertInt(this.props.countedCashCents, "Dinheiro contado");
    if (this.props.countedCashCents < 0) {
      throw new Error("O dinheiro contado não pode ser negativo.");
    }
    assertInt(this.props.differenceCents, "Diferença");
    assertInt(this.props.totals.expectedCashCents, "Dinheiro esperado");
    const expectedDifference =
      this.props.countedCashCents - this.props.totals.expectedCashCents;
    if (this.props.differenceCents !== expectedDifference) {
      throw new Error("A diferença não confere com o contado e o esperado.");
    }
    // A observação é exigida no fechamento. Depois de uma correção, o
    // motivo registrado da correção é a explicação da nova diferença.
    if (this.props.countedAccountCents !== undefined) {
      assertInt(this.props.countedAccountCents, "Valor conferido na conta");
      if (this.props.countedAccountCents < 0) {
        throw new Error("O valor conferido na conta não pode ser negativo.");
      }
      const accountDifference =
        this.props.countedAccountCents - (this.props.accountExpectedCents ?? 0);
      if (this.props.accountDifferenceCents !== accountDifference) {
        throw new Error("A diferença da conta não confere com o extrato informado.");
      }
    }
    if (
      (this.props.differenceCents !== 0 ||
        (this.props.accountDifferenceCents ?? 0) !== 0) &&
      !this.props.note &&
      this.props.corrections.length === 0
    ) {
      throw new Error(
        "A contagem não bateu com o esperado: escreva uma observação explicando a diferença."
      );
    }
    if (!this.props.closedAt || Number.isNaN(Date.parse(this.props.closedAt))) {
      throw new Error("Momento do fechamento inválido.");
    }
    if (this.props.correctionIds.length !== this.props.corrections.length) {
      throw new Error("O histórico de correções do fechamento está inconsistente.");
    }
    for (const correction of this.props.corrections) {
      if (!correction.id || !this.props.correctionIds.includes(correction.id)) {
        throw new Error("Correção sem identificação no fechamento.");
      }
      if (!correction.reason || correction.reason.trim().length < 3) {
        throw new Error("Toda correção precisa de um motivo registrado.");
      }
    }
    if (this.props.corrected !== (this.props.corrections.length > 0)) {
      throw new Error("O selo de corrigido não confere com o histórico.");
    }
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get dateCivil() { return this.props.date; }
  get totals(): CashClosingTotals {
    return structuredClone(this.props.totals);
  }
  get countedCashCents() { return this.props.countedCashCents; }
  get differenceCents() { return this.props.differenceCents; }
  get accountExpectedCents() { return this.props.accountExpectedCents; }
  get countedAccountCents() { return this.props.countedAccountCents; }
  get accountDifferenceCents() { return this.props.accountDifferenceCents; }
  get note() { return this.props.note; }
  get closedAt() { return this.props.closedAt; }
  get corrected() { return this.props.corrected; }
  get correctionIds(): string[] {
    return [...this.props.correctionIds];
  }
  get corrections(): CashClosingCorrectionSummary[] {
    return this.props.corrections.map((c) => ({
      ...c,
      changes: c.changes.map((change) => ({ ...change })),
    }));
  }
  get lastCorrectionId() { return this.props.lastCorrectionId; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }

  /** Aplica uma correção: novos totais/contagem + registro no histórico. */
  public applyCorrection(
    correction: CashClosingCorrectionSummary,
    totals: CashClosingTotals,
    countedCashCents = this.props.countedCashCents
  ): void {
    this.props.totals = structuredClone(totals);
    this.props.countedCashCents = countedCashCents;
    this.props.differenceCents = countedCashCents - totals.expectedCashCents;
    this.props.corrections = [...this.props.corrections, correction];
    this.props.correctionIds = [...this.props.correctionIds, correction.id];
    this.props.corrected = true;
    this.props.lastCorrectionId = correction.id;
    this.props.updatedAt = new Date();
    this.validate();
  }

  public toDTO(): CashClosingProps {
    return {
      ...this.props,
      totals: structuredClone(this.props.totals),
      correctionIds: [...this.props.correctionIds],
      corrections: this.corrections,
    };
  }
}
