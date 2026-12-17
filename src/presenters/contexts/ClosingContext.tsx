import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { CashClosingRepository } from "../../infrastructure/repositories/FirebaseCashClosingRepository";
import type { CashClosing } from "../../domain/entities/CashClosing";
import type { CloseDayInput } from "../../domain/interfaces/CashClosingRepositoryInterface";
import {
  findLockingClosing,
  isDateLocked,
  lockedThroughOf,
  type CorrectionInput,
} from "../../domain/services/cashClosing";
import { useAuth } from "./AuthContext";

type ClosingContextType = {
  closings: CashClosing[];
  lockedThrough: string | null;
  fetchClosings: () => Promise<void>;
  closeDay: (input: CloseDayInput) => Promise<CashClosing>;
  correctCountedCash: (
    closingId: string,
    countedCashCents: number,
    correction: CorrectionInput
  ) => Promise<CashClosing>;
  isLocked: (dateCivil: string) => boolean;
  lockingClosing: (dateCivil: string) => CashClosing | undefined;
  closingForDate: (dateCivil: string) => CashClosing | undefined;
};

export const ClosingContext = createContext<ClosingContextType | undefined>(
  undefined
);

export const ClosingProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [closings, setClosings] = useState<CashClosing[]>([]);

  const repository = useMemo(() => new CashClosingRepository(() => uid), [uid]);

  const fetchClosings = useCallback(async () => {
    if (!uid) {
      setClosings([]);
      return;
    }
    setClosings(await repository.getAll());
  }, [repository, uid]);

  const closeDay = useCallback(
    async (input: CloseDayInput) => {
      // O listener entrega o fechamento novo; sem refetch.
      return repository.closeDay(input);
    },
    [repository]
  );

  const correctCountedCash = useCallback(
    async (
      closingId: string,
      countedCashCents: number,
      correction: CorrectionInput
    ) => {
      return repository.correctCountedCash(
        closingId,
        countedCashCents,
        correction
      );
    },
    [repository]
  );

  const isLocked = useCallback(
    (dateCivil: string) => isDateLocked(dateCivil, closings),
    [closings]
  );

  const lockingClosing = useCallback(
    (dateCivil: string) => findLockingClosing(dateCivil, closings),
    [closings]
  );

  const closingForDate = useCallback(
    (dateCivil: string) => closings.find((c) => c.dateCivil === dateCivil),
    [closings]
  );

  // Listener único da coleção (mesmo padrão das demais coleções): o
  // Firestore entrega o cache na hora e depois só as mudanças —
  // correções feitas em qualquer tela atualizam a trava e os totais
  // sem reler a coleção.
  useEffect(() => {
    if (!uid) {
      setClosings([]);
      return;
    }
    return repository.subscribe(setClosings, (error) =>
      console.error("Erro ao carregar fechamentos:", error)
    );
  }, [repository, uid]);

  return (
    <ClosingContext.Provider
      value={{
        closings,
        lockedThrough: lockedThroughOf(closings),
        fetchClosings,
        closeDay,
        correctCountedCash,
        isLocked,
        lockingClosing,
        closingForDate,
      }}
    >
      {children}
    </ClosingContext.Provider>
  );
};

export const useClosing = () => {
  const context = useContext(ClosingContext);
  if (!context) throw new Error("useClosing must be used within a ClosingProvider");
  return context;
};
