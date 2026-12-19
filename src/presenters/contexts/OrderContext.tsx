import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { OrderRepository } from "../../infrastructure/repositories/FirebaseOrderRepository";
import type {
  CreateOrderInput,
  RegisterOrderPaymentInput,
  UpdateOrderInput,
} from "../../domain/interfaces/OrderRepositoryInterface";
import type { GraphicOrder } from "../../domain/entities/GraphicOrder";
import type { OrderPayment } from "../../domain/entities/OrderPayment";
import type { CorrectionInput } from "../../domain/services/cashClosing";
import { todayCivilDate } from "../../domain/civilDate";
import { useAuth } from "./AuthContext";
import { useSettings } from "./SettingsContext";
import { placeFromRules } from "../../domain/services/organizePlaces";
import { assertReceiptPlace } from "../../domain/services/moneyPlaces";

type OrderContextType = {
  orders: GraphicOrder[];
  orderPayments: OrderPayment[];
  fetchOrders: () => Promise<void>;
  createOrder: (
    input: CreateOrderInput
  ) => Promise<{ order: GraphicOrder; payment?: OrderPayment }>;
  updateOrder: (orderId: string, input: UpdateOrderInput) => Promise<GraphicOrder>;
  registerOrderPayment: (
    orderId: string,
    input: RegisterOrderPaymentInput
  ) => Promise<OrderPayment>;
  undoOrderPayment: (
    paymentId: string,
    correction?: CorrectionInput
  ) => Promise<OrderPayment>;
  markAwaitingDeposit: (orderId: string) => Promise<GraphicOrder>;
  startProduction: (orderId: string) => Promise<GraphicOrder>;
  markReady: (orderId: string) => Promise<GraphicOrder>;
  deliverOrder: (
    orderId: string,
    correction?: CorrectionInput
  ) => Promise<GraphicOrder>;
  cancelOrder: (
    orderId: string,
    correction?: CorrectionInput
  ) => Promise<GraphicOrder>;
  recordReadyNotice: (orderId: string) => Promise<GraphicOrder>;
  deleteOrder: (
    orderId: string,
    correction?: CorrectionInput
  ) => Promise<void>;
};

export const OrderContext = createContext<OrderContextType | undefined>(undefined);

export const OrderProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { settings } = useSettings();
  const placeRules = settings.placeRules;
  const uid = user?.uid ?? null;
  const [orders, setOrders] = useState<GraphicOrder[]>([]);
  const [orderPayments, setOrderPayments] = useState<OrderPayment[]>([]);

  const repository = useMemo(() => new OrderRepository(() => uid), [uid]);

  const fetchOrders = useCallback(async () => {
    if (!uid) {
      setOrders([]);
      setOrderPayments([]);
      return;
    }
    const [result, payments] = await Promise.all([
      repository.getAll(),
      repository.getAllPayments(),
    ]);
    setOrders(result);
    setOrderPayments(payments);
  }, [repository, uid]);

  const createOrder = useCallback(
    async (input: CreateOrderInput) => {
      // Regra futura de lugar para o sinal recebido na criação.
      const deposit = input.deposit
        ? {
            ...input.deposit,
            moneyPlace:
              input.deposit.moneyPlace ??
              placeFromRules(
                `${input.order.title} ${input.order.customerName}`,
                input.deposit.paymentMethod,
                placeRules
              ),
          }
        : undefined;
      if (deposit) assertReceiptPlace(deposit.paymentMethod, deposit.moneyPlace);
      const result = await repository.create({ ...input, deposit });
      await fetchOrders();
      return result;
    },
    [repository, fetchOrders, placeRules]
  );

  const updateOrder = useCallback(
    async (orderId: string, input: UpdateOrderInput) => {
      const updated = await repository.update(orderId, input);
      await fetchOrders();
      return updated;
    },
    [repository, fetchOrders]
  );

  const registerOrderPayment = useCallback(
    async (orderId: string, input: RegisterOrderPaymentInput) => {
      const order = orders.find((o) => o.id === orderId);
      const moneyPlace =
        input.moneyPlace ??
        (order
          ? placeFromRules(
              `${order.title} ${order.customerName}`,
              input.paymentMethod,
              placeRules
            )
          : undefined);
      assertReceiptPlace(input.paymentMethod, moneyPlace);
      const payment = await repository.registerPayment(orderId, {
        ...input,
        moneyPlace,
      });
      await fetchOrders();
      return payment;
    },
    [repository, fetchOrders, orders, placeRules]
  );

  const undoOrderPayment = useCallback(
    async (paymentId: string, correction?: CorrectionInput) => {
      const payment = await repository.undoPayment(paymentId, correction);
      await fetchOrders();
      return payment;
    },
    [repository, fetchOrders]
  );

  const markAwaitingDeposit = useCallback(
    async (orderId: string) => {
      const order = await repository.markAwaitingDeposit(orderId);
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const startProduction = useCallback(
    async (orderId: string) => {
      const order = await repository.startProduction(orderId);
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const markReady = useCallback(
    async (orderId: string) => {
      const order = await repository.markReady(orderId);
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const deliverOrder = useCallback(
    async (orderId: string, correction?: CorrectionInput) => {
      const order = await repository.deliver(
        orderId,
        todayCivilDate(),
        correction
      );
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const cancelOrder = useCallback(
    async (orderId: string, correction?: CorrectionInput) => {
      const order = await repository.cancel(
        orderId,
        todayCivilDate(),
        correction
      );
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const recordReadyNotice = useCallback(
    async (orderId: string) => {
      const order = await repository.recordReadyNotice(orderId);
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const deleteOrder = useCallback(
    async (orderId: string, correction?: CorrectionInput) => {
      await repository.delete(orderId, correction);
      await fetchOrders();
    },
    [repository, fetchOrders]
  );

  useEffect(() => {
    fetchOrders().catch((error) =>
      console.error("Erro ao carregar pedidos:", error)
    );
  }, [fetchOrders]);

  return (
    <OrderContext.Provider
      value={{
        orders,
        orderPayments,
        fetchOrders,
        createOrder,
        updateOrder,
        registerOrderPayment,
        undoOrderPayment,
        markAwaitingDeposit,
        startProduction,
        markReady,
        deliverOrder,
        cancelOrder,
        recordReadyNotice,
        deleteOrder,
      }}
    >
      {children}
    </OrderContext.Provider>
  );
};

export const useOrders = () => {
  const context = useContext(OrderContext);
  if (!context) throw new Error("useOrders must be used within an OrderProvider");
  return context;
};
