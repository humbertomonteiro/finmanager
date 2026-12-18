import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { MoneyTransferRepository } from "../../infrastructure/repositories/FirebaseMoneyTransferRepository";
import type { CreateMoneyTransferInput } from "../../domain/interfaces/MoneyTransferRepositoryInterface";
import type { MoneyTransfer } from "../../domain/entities/MoneyTransfer";
import type { CorrectionInput } from "../../domain/services/cashClosing";
import type { CardSettlementSource } from "../../domain/services/moneyPlaces";
import { todayCivilDate } from "../../domain/civilDate";
import { useAuth } from "./AuthContext";

type MoneyPlacesContextType = {
  moneyTransfers: MoneyTransfer[];
  fetchMoneyTransfers: () => Promise<void>;
  createTransfer: (input: CreateMoneyTransferInput) => Promise<MoneyTransfer>;
  /** Confirma que um recebimento no cartão caiu na conta (líquido). */
  settleCardPayment: (
    source: CardSettlementSource,
    dateCivil?: string,
    correction?: CorrectionInput
  ) => Promise<MoneyTransfer>;
  reverseTransfer: (
    transferId: string,
    correction?: CorrectionInput
  ) => Promise<MoneyTransfer>;
};

export const MoneyPlacesContext = createContext<
  MoneyPlacesContextType | undefined
>(undefined);

export const MoneyPlacesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [moneyTransfers, setMoneyTransfers] = useState<MoneyTransfer[]>([]);

  const repository = useMemo(
    () => new MoneyTransferRepository(() => uid),
    [uid]
  );

  const fetchMoneyTransfers = useCallback(async () => {
    if (!uid) {
      setMoneyTransfers([]);
      return;
    }
    setMoneyTransfers(await repository.getAll());
  }, [repository, uid]);

  const createTransfer = useCallback(
    async (input: CreateMoneyTransferInput) => {
      const transfer = await repository.create(input);
      await fetchMoneyTransfers();
      return transfer;
    },
    [repository, fetchMoneyTransfers]
  );

  const settleCardPayment = useCallback(
    async (
      source: CardSettlementSource,
      dateCivil = todayCivilDate(),
      correction?: CorrectionInput
    ) => {
      const transfer = await repository.create({
        kind: "liquidacao",
        fromPlace: "maquininha",
        toPlace: "conta",
        amountCents: source.netCents,
        feeCents: source.feeCents,
        dateCivil,
        note: source.title,
        sourceKind: source.sourceKind,
        sourceId: source.sourceId,
        correction,
      });
      await fetchMoneyTransfers();
      return transfer;
    },
    [repository, fetchMoneyTransfers]
  );

  const reverseTransfer = useCallback(
    async (transferId: string, correction?: CorrectionInput) => {
      const transfer = await repository.reverse(transferId, correction);
      await fetchMoneyTransfers();
      return transfer;
    },
    [repository, fetchMoneyTransfers]
  );

  useEffect(() => {
    void fetchMoneyTransfers();
  }, [fetchMoneyTransfers]);

  const value = useMemo(
    () => ({
      moneyTransfers,
      fetchMoneyTransfers,
      createTransfer,
      settleCardPayment,
      reverseTransfer,
    }),
    [
      moneyTransfers,
      fetchMoneyTransfers,
      createTransfer,
      settleCardPayment,
      reverseTransfer,
    ]
  );

  return (
    <MoneyPlacesContext.Provider value={value}>
      {children}
    </MoneyPlacesContext.Provider>
  );
};

export function useMoneyPlaces() {
  const ctx = useContext(MoneyPlacesContext);
  if (!ctx) {
    throw new Error("useMoneyPlaces deve ser usado dentro de MoneyPlacesProvider.");
  }
  return ctx;
}
