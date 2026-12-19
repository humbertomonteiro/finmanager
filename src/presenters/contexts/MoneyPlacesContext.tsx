import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { MoneyTransferRepository } from "../../infrastructure/repositories/FirebaseMoneyTransferRepository";
import { PlaceOrganizationRepository } from "../../infrastructure/repositories/FirebasePlaceOrganizationRepository";
import type { PlaceAssignment } from "../../domain/services/organizePlaces";
import { useOrders } from "./OrderContext";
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
  /** Cria o ajuste inicial (várias movimentações) numa transação só. */
  createTransfers: (
    inputs: CreateMoneyTransferInput[],
    correction?: CorrectionInput
  ) => Promise<MoneyTransfer[]>;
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
  /** Desfaz o ajuste inicial inteiro numa transação só. */
  reverseTransfers: (
    transferIds: string[],
    correction?: CorrectionInput
  ) => Promise<MoneyTransfer[]>;
  /** Classifica lugares em lote ("Organizar lugares"). */
  assignPlaces: (assignments: PlaceAssignment[]) => Promise<void>;
  /** Desfaz a última classificação, restaurando os lugares anteriores. */
  restorePlaces: (assignments: PlaceAssignment[]) => Promise<void>;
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
  const organizationRepository = useMemo(
    () => new PlaceOrganizationRepository(() => uid),
    [uid]
  );
  const { fetchOrders } = useOrders();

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

  const createTransfers = useCallback(
    async (inputs: CreateMoneyTransferInput[], correction?: CorrectionInput) => {
      const transfers = await repository.createMany(inputs, correction);
      await fetchMoneyTransfers();
      return transfers;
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

  const reverseTransfers = useCallback(
    async (transferIds: string[], correction?: CorrectionInput) => {
      const transfers = await repository.reverseMany(transferIds, correction);
      await fetchMoneyTransfers();
      return transfers;
    },
    [repository, fetchMoneyTransfers]
  );

  // Transações e pagamentos de fiado se atualizam pelos listeners;
  // pagamentos de pedidos precisam de uma releitura.
  const assignPlaces = useCallback(
    async (assignments: PlaceAssignment[]) => {
      await organizationRepository.assignPlaces(assignments);
      await fetchOrders();
    },
    [organizationRepository, fetchOrders]
  );

  const restorePlaces = useCallback(
    async (assignments: PlaceAssignment[]) => {
      await organizationRepository.restorePlaces(assignments);
      await fetchOrders();
    },
    [organizationRepository, fetchOrders]
  );

  useEffect(() => {
    void fetchMoneyTransfers();
  }, [fetchMoneyTransfers]);

  const value = useMemo(
    () => ({
      moneyTransfers,
      fetchMoneyTransfers,
      createTransfer,
      createTransfers,
      settleCardPayment,
      reverseTransfer,
      reverseTransfers,
      assignPlaces,
      restorePlaces,
    }),
    [
      moneyTransfers,
      fetchMoneyTransfers,
      createTransfer,
      createTransfers,
      settleCardPayment,
      reverseTransfer,
      reverseTransfers,
      assignPlaces,
      restorePlaces,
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
