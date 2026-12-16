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
import { todayCivilDate } from "../../domain/civilDate";
import { useAuth } from "./AuthContext";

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
  undoOrderPayment: (paymentId: string) => Promise<OrderPayment>;
  markAwaitingDeposit: (orderId: string) => Promise<GraphicOrder>;
  startProduction: (orderId: string) => Promise<GraphicOrder>;
  markReady: (orderId: string) => Promise<GraphicOrder>;
  deliverOrder: (orderId: string) => Promise<GraphicOrder>;
  cancelOrder: (orderId: string) => Promise<GraphicOrder>;
  recordReadyNotice: (orderId: string) => Promise<GraphicOrder>;
  deleteOrder: (orderId: string) => Promise<void>;
};

export const OrderContext = createContext<OrderContextType | undefined>(undefined);

export const OrderProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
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
      const result = await repository.create(input);
      await fetchOrders();
      return result;
    },
    [repository, fetchOrders]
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
      const payment = await repository.registerPayment(orderId, input);
      await fetchOrders();
      return payment;
    },
    [repository, fetchOrders]
  );

  const undoOrderPayment = useCallback(
    async (paymentId: string) => {
      const payment = await repository.undoPayment(paymentId);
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
    async (orderId: string) => {
      const order = await repository.deliver(orderId, todayCivilDate());
      await fetchOrders();
      return order;
    },
    [repository, fetchOrders]
  );

  const cancelOrder = useCallback(
    async (orderId: string) => {
      const order = await repository.cancel(orderId, todayCivilDate());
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
    async (orderId: string) => {
      await repository.delete(orderId);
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
