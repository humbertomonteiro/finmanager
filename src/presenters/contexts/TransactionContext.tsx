import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { ProductRepository } from "../../infrastructure/repositories/FirebaseProductRepository";
import { TransactionService } from "../../domain/services/TransactionService";
import { CreateTransactionUsecase } from "../../domain/usecases/CreateTransactionUsecase";
import { DeleteTransactionUsecase } from "../../domain/usecases/DeleteTransactionUsecase";
import { Transaction } from "../../domain/entities/Transaction";
import { useAuth } from "./AuthContext";

type TransactionContextType = {
  transactions: Transaction[];
  fetchTransactions: () => Promise<void>;
  createTransaction: (transaction: Transaction) => Promise<string>;
  deleteTransaction: (transaction: Transaction) => Promise<string | void>;
  updateTransaction: (transaction: Transaction) => Promise<void>;
  markAsPaid: (transactionId: string) => Promise<void>;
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
    const productRepository = new ProductRepository(getUid);
    return {
      transactionRepository,
      transactionService: new TransactionService(transactionRepository),
      createTransactionUsecase: new CreateTransactionUsecase(
        transactionRepository,
        productRepository
      ),
      deleteTransactionUsecase: new DeleteTransactionUsecase(
        transactionRepository,
        productRepository
      ),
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
    async (transaction: Transaction) => {
      const transactionId =
        await deps.createTransactionUsecase.execute(transaction);
      await fetchTransactions();
      return transactionId;
    },
    [deps, fetchTransactions]
  );

  const deleteTransaction = useCallback(
    async (transaction: Transaction) => {
      const transactionId =
        await deps.deleteTransactionUsecase.execute(transaction);
      await fetchTransactions();
      return transactionId;
    },
    [deps, fetchTransactions]
  );

  const updateTransaction = useCallback(
    async (transaction: Transaction) => {
      await deps.transactionService.update(transaction);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const markAsPaid = useCallback(
    async (transactionId: string) => {
      await deps.transactionRepository.markAsPaid(transactionId);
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
