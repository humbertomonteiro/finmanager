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
import { useSettings } from "./SettingsContext";
import {
  applyPlaceRuleToTransaction,
  placeFromRules,
} from "../../domain/services/organizePlaces";
import { isOpenCredit } from "../../domain/services/fiado";
import { assertReceiptPlace } from "../../domain/services/moneyPlaces";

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
  const { settings } = useSettings();
  const placeRules = settings.placeRules;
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

  // Atualização manual rara (ex.: depois de restaurar um backup): lê do
  // cache local — 0 leituras de servidor — porque os listeners abaixo
  // mantêm o estado sincronizado. Só vai ao servidor se o cache ainda
  // não tiver sincronizado nada.
  const fetchTransactions = useCallback(async () => {
    if (!uid) {
      setTransactions([]);
      setCreditPayments([]);
      setFiadoCharges([]);
      return;
    }
    const [cachedTx, cachedPayments, cachedCharges] = await Promise.all([
      deps.transactionRepository.getAllFromCache(),
      deps.creditPaymentRepository.getAllFromCache(),
      deps.fiadoChargeRepository.getAllFromCache(),
    ]);
    if (cachedTx.length > 0 || cachedPayments.length > 0 || cachedCharges.length > 0) {
      setTransactions(cachedTx);
      setCreditPayments(cachedPayments);
      setFiadoCharges(cachedCharges);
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
      // Regra futura de lugar: lançamento novo sem forma conhecida e
      // com a palavra-chave na descrição já nasce classificado.
      const withPlaceRule = applyPlaceRuleToTransaction(transaction, placeRules);
      const transactionId = await deps.createTransactionUsecase.execute(
        withPlaceRule,
        priceUpdates,
        correction
      );
      return transactionId;
    },
    [deps, placeRules]
  );

  const deleteTransaction = useCallback(
    async (transaction: Transaction, correction?: CorrectionInput) => {
      await deps.deleteTransactionUsecase.execute(transaction, correction);
    },
    [deps]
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
    },
    [deps]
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
    },
    [deps]
  );

  const registerFiadoPayment = useCallback(
    async (input: RegisterCreditPaymentInput) => {
      // Regra futura de lugar sobre as descrições das vendas abertas
      // do cliente (é delas que o pagamento se compõe).
      const openSalesText = transactions
        .filter(
          (t) =>
            isOpenCredit(t) &&
            (input.customerId
              ? t.customerId === input.customerId
              : t.customerName === input.customerName)
        )
        .map((t) => t.description ?? "")
        .join(" ");
      const moneyPlace =
        input.moneyPlace ??
        placeFromRules(
          `${input.customerName} ${openSalesText}`,
          input.paymentMethod,
          placeRules
        );
      assertReceiptPlace(input.paymentMethod, moneyPlace);
      const payment = await deps.creditPaymentRepository.registerPayment({
        ...input,
        moneyPlace,
      });
      return payment;
    },
    [deps, transactions, placeRules]
  );

  const undoFiadoPayment = useCallback(
    async (paymentId: string, correction?: CorrectionInput) => {
      const payment = await deps.creditPaymentRepository.undoPayment(
        paymentId,
        correction
      );
      return payment;
    },
    [deps]
  );

  const recordFiadoCharge = useCallback(
    async (charge: FiadoCharge) => {
      await deps.fiadoChargeRepository.record(charge);
    },
    [deps]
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
    },
    [deps]
  );

  // Listeners únicos por coleção: o Firestore entrega o cache na hora e
  // depois só as mudanças — abrir o app e registrar vendas não relê a
  // coleção inteira do servidor.
  useEffect(() => {
    if (!uid) {
      setTransactions([]);
      setCreditPayments([]);
      setFiadoCharges([]);
      return;
    }
    const onError = (error: Error) =>
      console.error("Erro ao carregar transações:", error);
    const unsubscribes = [
      deps.transactionRepository.subscribe(setTransactions, onError),
      deps.creditPaymentRepository.subscribe(setCreditPayments, onError),
      deps.fiadoChargeRepository.subscribe(setFiadoCharges, onError),
    ];
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [deps, uid]);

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
