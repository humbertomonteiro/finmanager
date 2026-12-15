import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { TransactionRepository } from "../../infrastructure/repositories/FirebaseTransactionRepository";
import { CreditPaymentRepository } from "../../infrastructure/repositories/FirebaseCreditPaymentRepository";
import { FiadoChargeRepository } from "../../infrastructure/repositories/FirebaseFiadoChargeRepository";
import type { RegisterCreditPaymentInput } from "../../domain/interfaces/CreditPaymentRepositoryInterface";
import type { CreditPayment } from "../../domain/entities/CreditPayment";
import { FiadoCharge } from "../../domain/entities/FiadoCharge";
import { TransactionService } from "../../domain/services/TransactionService";
import { CreateTransactionUsecase } from "../../domain/usecases/CreateTransactionUsecase";
import { UpdateTransactionUsecase } from "../../domain/usecases/UpdateTransactionUsecase";
import { DeleteTransactionUsecase } from "../../domain/usecases/DeleteTransactionUsecase";
import type { ProductPriceUpdate } from "../../domain/interfaces/TransactionRepositoryInterface";
import { Transaction, type PaymentMethod } from "../../domain/entities/Transaction";
import type { CorrectionInput } from "../../domain/services/cashClosing";
import { useAuth } from "./AuthContext";

type TransactionContextType = {
  transactions: Transaction[];
  creditPayments: CreditPayment[];
  fiadoCharges: FiadoCharge[];
  fetchTransactions: () => Promise<void>;
  createTransaction: (
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[],
    correction?: CorrectionInput
  ) => Promise<string>;
  deleteTransaction: (
    transaction: Transaction,
    correction?: CorrectionInput
  ) => Promise<void>;
  updateTransaction: (
    transaction: Transaction,
    priceUpdates?: ProductPriceUpdate[],
    correction?: CorrectionInput
  ) => Promise<void>;
  markAsPaid: (
    transactionId: string,
    paymentMethod?: PaymentMethod,
    correction?: CorrectionInput
  ) => Promise<void>;
  registerFiadoPayment: (input: RegisterCreditPaymentInput) => Promise<CreditPayment>;
  undoFiadoPayment: (
    paymentId: string,
    correction?: CorrectionInput
  ) => Promise<CreditPayment>;
  recordFiadoCharge: (charge: FiadoCharge) => Promise<void>;
  updateFiadoDueDate: (
    transactionId: string,
    dueDateCivil: string,
    correction?: CorrectionInput
  ) => Promise<void>;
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
  const [creditPayments, setCreditPayments] = useState<CreditPayment[]>([]);
  const [fiadoCharges, setFiadoCharges] = useState<FiadoCharge[]>([]);

  const deps = useMemo(() => {
    const getUid = () => uid;
    const transactionRepository = new TransactionRepository(getUid);
    return {
      transactionRepository,
      creditPaymentRepository: new CreditPaymentRepository(getUid),
      fiadoChargeRepository: new FiadoChargeRepository(getUid),
      transactionService: new TransactionService(transactionRepository),
      createTransactionUsecase: new CreateTransactionUsecase(transactionRepository),
      updateTransactionUsecase: new UpdateTransactionUsecase(transactionRepository),
      deleteTransactionUsecase: new DeleteTransactionUsecase(transactionRepository),
    };
  }, [uid]);

  const fetchTransactions = useCallback(async () => {
    if (!uid) {
      setTransactions([]);
      setCreditPayments([]);
      setFiadoCharges([]);
      return;
    }
    const [result, payments, charges] = await Promise.all([
      deps.transactionService.getAll(),
      deps.creditPaymentRepository.getAll(),
      deps.fiadoChargeRepository.getAll(),
    ]);
    setTransactions(result);
    setCreditPayments(payments);
    setFiadoCharges(charges);
  }, [deps, uid]);

  const createTransaction = useCallback(
    async (
      transaction: Transaction,
      priceUpdates: ProductPriceUpdate[] = [],
      correction?: CorrectionInput
    ) => {
      const transactionId = await deps.createTransactionUsecase.execute(
        transaction,
        priceUpdates,
        correction
      );
      await fetchTransactions();
      return transactionId;
    },
    [deps, fetchTransactions]
  );

  const deleteTransaction = useCallback(
    async (transaction: Transaction, correction?: CorrectionInput) => {
      await deps.deleteTransactionUsecase.execute(transaction, correction);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const updateTransaction = useCallback(
    async (
      transaction: Transaction,
      priceUpdates: ProductPriceUpdate[] = [],
      correction?: CorrectionInput
    ) => {
      await deps.updateTransactionUsecase.execute(
        transaction,
        priceUpdates,
        correction
      );
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const markAsPaid = useCallback(
    async (
      transactionId: string,
      paymentMethod: PaymentMethod = "pix",
      correction?: CorrectionInput
    ) => {
      await deps.transactionRepository.markAsPaid(
        transactionId,
        paymentMethod,
        correction
      );
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const registerFiadoPayment = useCallback(
    async (input: RegisterCreditPaymentInput) => {
      const payment = await deps.creditPaymentRepository.registerPayment(input);
      await fetchTransactions();
      return payment;
    },
    [deps, fetchTransactions]
  );

  const undoFiadoPayment = useCallback(
    async (paymentId: string, correction?: CorrectionInput) => {
      const payment = await deps.creditPaymentRepository.undoPayment(
        paymentId,
        correction
      );
      await fetchTransactions();
      return payment;
    },
    [deps, fetchTransactions]
  );

  const recordFiadoCharge = useCallback(
    async (charge: FiadoCharge) => {
      await deps.fiadoChargeRepository.record(charge);
      await fetchTransactions();
    },
    [deps, fetchTransactions]
  );

  const updateFiadoDueDate = useCallback(
    async (
      transactionId: string,
      dueDateCivil: string,
      correction?: CorrectionInput
    ) => {
      await deps.transactionRepository.updateDueDate(
        transactionId,
        dueDateCivil,
        correction
      );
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
        creditPayments,
        fiadoCharges,
        fetchTransactions,
        createTransaction,
        deleteTransaction,
        updateTransaction,
        markAsPaid,
        registerFiadoPayment,
        undoFiadoPayment,
        recordFiadoCharge,
        updateFiadoDueDate,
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
