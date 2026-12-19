import type {
  MoneyPlace,
  MoneyTransfer,
  MoneyTransferKind,
} from "../entities/MoneyTransfer";
import type { CorrectionInput } from "../services/cashClosing";

export interface CreateMoneyTransferInput {
  kind: MoneyTransferKind;
  fromPlace: MoneyPlace;
  toPlace: MoneyPlace;
  amountCents: number;
  feeCents?: number;
  dateCivil: string;
  note?: string;
  sourceKind?: MoneyTransfer["sourceKind"];
  sourceId?: string;
  correction?: CorrectionInput;
}

export interface IMoneyTransferRepository {
  getAll(): Promise<MoneyTransfer[]>;
  create(input: CreateMoneyTransferInput): Promise<MoneyTransfer>;
  /** Cria várias movimentações numa transação só (ajuste inicial). */
  createMany(
    inputs: CreateMoneyTransferInput[],
    correction?: CorrectionInput
  ): Promise<MoneyTransfer[]>;
  /** Desfaz a movimentação (o histórico fica, o efeito some). */
  reverse(transferId: string, correction?: CorrectionInput): Promise<MoneyTransfer>;
  /** Desfaz várias movimentações numa transação só. */
  reverseMany(
    transferIds: string[],
    correction?: CorrectionInput
  ): Promise<MoneyTransfer[]>;
}
