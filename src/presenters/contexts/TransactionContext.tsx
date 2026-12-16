import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { TransactionService } from "../../domain/services/TransactionService";
import { CreateTransactionUsecase } from "../../domain/usecases/CreateTransactionUsecase";
import { UpdateTransactionUsecase } from "../../domain/usecases/UpdateTransactionUsecase";
import { DeleteTransactionUsecase } from "../../domain/usecases/DeleteTransactionUsecase";
import type { ProductPriceUpdate } from "../../domain/interfaces/TransactionRepositoryInterface";
import { Transaction, type PaymentMethod } from "../../domain/entities/Transaction";
import { useAuth } from "./AuthContext";

type TransactionContextType = {
  transactions: Transaction[];
  fetchTransactions: () => Promise<void>;
  createTransaction: (
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[]
  ) => Promise<string>;
  deleteTransaction: (transaction: Transaction) => Promise<void>;
  updateTransaction: (
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[]
  ) => Promise<void>;
  markAsPaid: (transactionId: string, paymentMethod?: PaymentMethod) => Promise<void>;
};

export const TransactionContext = createContext<
  TransactionContextType | undefined
>(undefined);

export const TransactionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const deps = useMemo(() => {
    const getUid = () => uid;
    const transactionRepository = new TransactionRepository(getUid);
    return {
      transactionRepository,
      transactionService: new TransactionService(transactionRepository),
      createTransactionUsecase: new CreateTransactionUsecase(transactionRepository),
      updateTransactionUsecase: new UpdateTransactionUsecase(transactionRepository),
      deleteTransactionUsecase: new DeleteTransactionUsecase(transactionRepository),
    };
  }, [uid]);

  const fetchTransactions = useCallback(async () => {
    if (!uid) {
      setTransactions([]);
      return;
    }
    const result = await deps.transactionService.getAll();
    setTransactions(result);
  }, [deps, uid]);

  const createTransaction = useCallback(
    async (transaction: Transaction, priceUpdates: ProductPriceUpdate[] = []) => {
      const transactionId = await deps.createTransactionUsecase.execute(
        transaction,
        priceUpdates
      );
      await fetchTransactions();
      return transactionId;
    },
    [deps, fetchTransactions]
  );

  const deleteTransaction = useCallback(
    async (transaction: Transaction) => {
      await deps.deleteTransactionUsecase.execute(transaction);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const updateTransaction = useCallback(
    async (transaction: Transaction, priceUpdates: ProductPriceUpdate[] = []) => {
      await deps.updateTransactionUsecase.execute(transaction, priceUpdates);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const markAsPaid = useCallback(
    async (transactionId: string, paymentMethod: PaymentMethod = "pix") => {
      await deps.transactionRepository.markAsPaid(transactionId, paymentMethod);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  useEffect(() => {
    fetchTransactions().catch((error) =>
      console.error("Erro ao carregar transações:", error)
    );
  }, [fetchTransactions]);

  return (
    <TransactionContext.Provider
      value={{
        transactions,
        fetchTransactions,
        createTransaction,
        deleteTransaction,
        updateTransaction,
        markAsPaid,
      }}
    >
      {children}
    </TransactionContext.Provider>
  );
};

export const useTransaction = () => {
  const context = useContext(TransactionContext);
  if (!context)
    throw new Error("useTransaction must be used within a TransactionProvider");
  return context;
};
