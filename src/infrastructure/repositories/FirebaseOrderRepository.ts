import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import {
  GraphicOrder,
  createGraphicOrder,
  isOrderStatus,
  type OrderItem,
} from "../../domain/entities/GraphicOrder";
import { OrderPayment } from "../../domain/entities/OrderPayment";
import { isReceiptPaymentMethod } from "../../domain/entities/CreditPayment";
import type {
  CreateOrderInput,
  IOrderRepository,
  RegisterOrderPaymentInput,
  UpdateOrderInput,
} from "../../domain/interfaces/OrderRepositoryInterface";
import { assertOrderEditable } from "../../domain/services/orders";
import { assertNoUndefined } from "./moneyMapping";
import { assertOwned, parseDateValue, requireUid, type UidProvider } from "./owner";

export function orderFromFirestore(
  data: Record<string, unknown>,
  id: string
): GraphicOrder {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: OrderItem[] = rawItems.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    return {
      description: String(item.description ?? ""),
      quantity: typeof item.quantity === "number" ? item.quantity : 0,
      unitPriceCents:
        typeof item.unitPriceCents === "number" ? item.unitPriceCents : 0,
    };
  });
  return new GraphicOrder({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    customerName: String(data.customerName ?? ""),
    title: String(data.title ?? ""),
    items,
    totalCents: typeof data.totalCents === "number" ? data.totalCents : 0,
    costCents: typeof data.costCents === "number" ? data.costCents : undefined,
    deliveryDate: typeof data.deliveryDate === "string" ? data.deliveryDate : "",
    notes: typeof data.notes === "string" ? data.notes : undefined,
    status: isOrderStatus(data.status) ? data.status : "novo",
    paidAmountCents:
      typeof data.paidAmountCents === "number" ? data.paidAmountCents : 0,
    paymentIds: Array.isArray(data.paymentIds)
      ? data.paymentIds.filter((v): v is string => typeof v === "string")
      : [],
    lastPaymentAt:
      typeof data.lastPaymentAt === "string" ? data.lastPaymentAt : undefined,
    deliveredAt:
      typeof data.deliveredAt === "string" ? data.deliveredAt : undefined,
    cancelledAt:
      typeof data.cancelledAt === "string" ? data.cancelledAt : undefined,
    lastReadyNoticeAt:
      typeof data.lastReadyNoticeAt === "string"
        ? data.lastReadyNoticeAt
        : undefined,
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
  });
}

export function orderToFirestore(
  order: GraphicOrder,
  uid: string
): Record<string, unknown> {
  const dto = order.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    customerName: dto.customerName,
    title: dto.title,
    items: dto.items.map((item) => ({ ...item })),
    totalCents: dto.totalCents,
    deliveryDate: dto.deliveryDate,
    status: dto.status,
    paidAmountCents: dto.paidAmountCents,
    paymentIds: [...dto.paymentIds],
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.costCents !== undefined) payload.costCents = dto.costCents;
  if (dto.notes !== undefined) payload.notes = dto.notes;
  if (dto.lastPaymentAt !== undefined) payload.lastPaymentAt = dto.lastPaymentAt;
  if (dto.deliveredAt !== undefined) payload.deliveredAt = dto.deliveredAt;
  if (dto.cancelledAt !== undefined) payload.cancelledAt = dto.cancelledAt;
  if (dto.lastReadyNoticeAt !== undefined) {
    payload.lastReadyNoticeAt = dto.lastReadyNoticeAt;
  }
  assertNoUndefined(payload, "order");
  return payload;
}

export function orderPaymentFromFirestore(
  data: Record<string, unknown>,
  id: string
): OrderPayment {
  return new OrderPayment({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    orderId: String(data.orderId ?? ""),
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    customerName: String(data.customerName ?? ""),
    orderTitle: String(data.orderTitle ?? ""),
    amountCents: typeof data.amountCents === "number" ? data.amountCents : 0,
    date: typeof data.date === "string" ? data.date : "",
    paymentMethod: isReceiptPaymentMethod(data.paymentMethod)
      ? data.paymentMethod
      : "outro",
    remainingAfterCents:
      typeof data.remainingAfterCents === "number" ? data.remainingAfterCents : 0,
    isDeposit: data.isDeposit === true,
    status: data.status === "reversed" ? "reversed" : "active",
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
    reversedAt:
      data.reversedAt !== undefined ? parseDateValue(data.reversedAt) : undefined,
  });
}

export function orderPaymentToFirestore(
  payment: OrderPayment,
  uid: string
): Record<string, unknown> {
  const dto = payment.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    orderId: dto.orderId,
    customerName: dto.customerName,
    orderTitle: dto.orderTitle,
    amountCents: dto.amountCents,
    date: dto.date,
    paymentMethod: dto.paymentMethod,
    remainingAfterCents: dto.remainingAfterCents,
    isDeposit: dto.isDeposit,
    status: dto.status,
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.reversedAt !== undefined) payload.reversedAt = dto.reversedAt.toISOString();
  assertNoUndefined(payload, "orderPayment");
  return payload;
}

export class OrderRepository implements IOrderRepository {
  private readonly ordersCollection = "orders";
  private readonly paymentsCollection = "orderPayments";

  constructor(private readonly getUid: UidProvider) {}

  async getAll(): Promise<GraphicOrder[]> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDocs(
        query(collection(db, this.ordersCollection), where("userId", "==", uid))
      );
      return snap.docs
        .map((d) => orderFromFirestore(d.data(), d.id))
        .sort((a, b) =>
          a.deliveryDateCivil < b.deliveryDateCivil ? -1 : 1
        );
    } catch (error) {
      console.error("Erro ao buscar pedidos:", error);
      throw new Error("Erro ao carregar os pedidos da gráfica.");
    }
  }

  async getAllPayments(): Promise<OrderPayment[]> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDocs(
        query(
          collection(db, this.paymentsCollection),
          where("userId", "==", uid)
        )
      );
      return snap.docs
        .map((d) => orderPaymentFromFirestore(d.data(), d.id))
        .sort((a, b) => (a.dateCivil < b.dateCivil ? 1 : -1));
    } catch (error) {
      console.error("Erro ao buscar pagamentos de pedidos:", error);
      throw new Error("Erro ao carregar os pagamentos dos pedidos.");
    }
  }

  private buildPayment(
    order: GraphicOrder,
    paymentId: string,
    uid: string,
    input: RegisterOrderPaymentInput
  ): OrderPayment {
    return new OrderPayment({
      id: paymentId,
      userId: uid,
      orderId: order.id!,
      customerId: order.customerId,
      customerName: order.customerName,
      orderTitle: order.title,
      amountCents: input.amountCents,
      date: input.dateCivil,
      paymentMethod: input.paymentMethod,
      remainingAfterCents: order.remainingCents - input.amountCents,
      isDeposit: order.paidAmountCents === 0,
      status: "active",
    });
  }

  async create(
    input: CreateOrderInput
  ): Promise<{ order: GraphicOrder; payment?: OrderPayment }> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(collection(db, this.ordersCollection));
    const order = createGraphicOrder(input.order);
    const withId = new GraphicOrder({ ...order.toDTO(), id: orderRef.id, userId: uid });

    if (!input.deposit) {
      return runTransaction(db as Firestore, async (firestoreTx) => {
        firestoreTx.set(orderRef, orderToFirestore(withId, uid));
        return { order: withId };
      });
    }

    const paymentRef = doc(collection(db, this.paymentsCollection));
    return runTransaction(db as Firestore, async (firestoreTx) => {
      const payment = this.buildPayment(withId, paymentRef.id, uid, input.deposit!);
      withId.applyPayment(
        input.deposit!.amountCents,
        paymentRef.id,
        input.deposit!.dateCivil
      );
      firestoreTx.set(orderRef, orderToFirestore(withId, uid));
      firestoreTx.set(paymentRef, orderPaymentToFirestore(payment, uid));
      return { order: withId, payment };
    });
  }

  async update(orderId: string, input: UpdateOrderInput): Promise<GraphicOrder> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);
    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      assertOrderEditable(order, input.totalCents);
      const updated = new GraphicOrder({
        ...order.toDTO(),
        title: input.title,
        items: input.items,
        totalCents: input.totalCents,
        costCents: input.costCents,
        deliveryDate: input.deliveryDate,
        notes: input.notes?.trim() ? input.notes.trim() : undefined,
        updatedAt: new Date(),
      });
      firestoreTx.set(orderRef, orderToFirestore(updated, uid));
      return updated;
    });
  }

  async registerPayment(
    orderId: string,
    input: RegisterOrderPaymentInput
  ): Promise<OrderPayment> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);
    const paymentRef = doc(collection(db, this.paymentsCollection));
    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      const payment = this.buildPayment(order, paymentRef.id, uid, input);
      order.applyPayment(input.amountCents, paymentRef.id, input.dateCivil);
      firestoreTx.set(paymentRef, orderPaymentToFirestore(payment, uid));
      firestoreTx.set(orderRef, orderToFirestore(order, uid));
      return payment;
    });
  }

  async undoPayment(paymentId: string): Promise<OrderPayment> {
    const uid = requireUid(this.getUid);
    const paymentRef = doc(db, this.paymentsCollection, paymentId);
    return runTransaction(db as Firestore, async (firestoreTx) => {
      const paymentSnap = await firestoreTx.get(paymentRef);
      if (!paymentSnap.exists()) throw new Error("Pagamento não encontrado.");
      assertOwned(paymentSnap.data(), uid);
      const payment = orderPaymentFromFirestore(paymentSnap.data(), paymentId);
      if (!payment.isActive) {
        throw new Error("Este pagamento já foi desfeito.");
      }
      const orderRef = doc(db, this.ordersCollection, payment.orderId);
      const orderSnap = await firestoreTx.get(orderRef);
      if (!orderSnap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(orderSnap.data(), uid);
      const order = orderFromFirestore(orderSnap.data(), payment.orderId);

      const otherIds = order.paymentIds.filter((id) => id !== paymentId);
      const otherSnaps = await Promise.all(
        otherIds.map((id) =>
          firestoreTx.get(doc(db, this.paymentsCollection, id))
        )
      );
      const remainingDates = otherSnaps
        .filter((snap) => snap.exists())
        .map((snap) => {
          assertOwned(snap.data(), uid);
          return orderPaymentFromFirestore(snap.data(), snap.id);
        })
        .filter((p) => p.isActive)
        .map((p) => p.dateCivil);

      order.revertPayment(payment.amountCents, paymentId, remainingDates);
      payment.markReversed();
      firestoreTx.set(orderRef, orderToFirestore(order, uid));
      firestoreTx.set(paymentRef, orderPaymentToFirestore(payment, uid));
      return payment;
    });
  }

  private async transition(
    orderId: string,
    apply: (order: GraphicOrder) => void
  ): Promise<GraphicOrder> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);
    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      apply(order);
      firestoreTx.set(orderRef, orderToFirestore(order, uid));
      return order;
    });
  }

  async markAwaitingDeposit(orderId: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.markAwaitingDeposit());
  }

  async startProduction(orderId: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.startProduction());
  }

  async markReady(orderId: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.markReady());
  }

  async deliver(orderId: string, deliveryCivil: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.deliver(deliveryCivil));
  }

  async cancel(orderId: string, cancelCivil: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.cancel(cancelCivil));
  }

  async recordReadyNotice(orderId: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.recordReadyNotice());
  }

  async delete(orderId: string): Promise<void> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);
    await runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      if (order.paymentIds.length > 0) {
        throw new Error(
          "Pedido com pagamento registrado não pode ser excluído. Cancele o pedido (o sinal fica retido) ou desfaça os pagamentos antes."
        );
      }
      firestoreTx.delete(orderRef);
    });
  }

  async deleteAllForOwner(): Promise<void> {
    const uid = requireUid(this.getUid);
    for (const name of [this.paymentsCollection, this.ordersCollection]) {
      const snap = await getDocs(
        query(collection(db, name), where("userId", "==", uid))
      );
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + 400)) batch.delete(d.ref);
        await batch.commit();
      }
    }
  }
}
