import {
  collection,
  doc,
  getDoc,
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
  ORDER_STATUS_LABELS,
} from "../../domain/entities/GraphicOrder";
import { OrderPayment } from "../../domain/entities/OrderPayment";
import type {
  CreateOrderInput,
  IOrderRepository,
  RegisterOrderPaymentInput,
  UpdateOrderInput,
} from "../../domain/interfaces/OrderRepositoryInterface";
import { assertOrderEditable } from "../../domain/services/orders";
import {
  moneyChange,
  textChange,
  withOrderPaymentChange,
  type CorrectionInput,
} from "../../domain/services/cashClosing";
import {
  buildCorrectionPlan,
  guardLock,
  loadCashEntries,
  readCorrectionPlan,
  writeCorrectionPlan,
  type CorrectionPlan,
} from "./cashClosingLock";
import {
  orderFromFirestore,
  orderPaymentFromFirestore,
  orderPaymentToFirestore,
  orderToFirestore,
  type LockWriteMeta,
} from "./moneyMapping";
import { assertOwned, requireUid, type UidProvider } from "./owner";

export {
  orderFromFirestore,
  orderPaymentFromFirestore,
  orderPaymentToFirestore,
  orderToFirestore,
};

const CORRECTION_RETRY_MESSAGE =
  "O pedido mudou enquanto a correção era preparada. Confira e tente de novo.";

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
      moneyPlace: input.moneyPlace,
      placeAssignedAt: input.moneyPlace ? new Date() : undefined,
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

    const deposit = input.deposit;
    const paymentRef = doc(collection(db, this.paymentsCollection));
    // O sinal é caixa da data dele: se ela está fechada, criar o pedido
    // com sinal é correção com motivo.
    const guard = await guardLock(uid, [deposit.dateCivil], deposit.correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const simulatedPayment = this.buildPayment(withId, paymentRef.id, uid, deposit);
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_pedido_registrado",
        summary: `Sinal de pedido recebido (${withId.title})`,
        changes: [
          moneyChange("Sinal recebido", null, deposit.amountCents),
          textChange("Pedido", null, withId.title),
        ],
        affectedDates: [deposit.dateCivil],
        targets: [
          { collection: this.paymentsCollection, id: paymentRef.id },
          { collection: this.ordersCollection, id: orderRef.id },
        ],
        entriesAfter: withOrderPaymentChange(entries, simulatedPayment),
      });
    }
    return runTransaction(db as Firestore, async (firestoreTx) => {
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const payment = this.buildPayment(withId, paymentRef.id, uid, deposit);
      withId.applyPayment(deposit.amountCents, paymentRef.id, deposit.dateCivil);
      const orderMeta: LockWriteMeta = plan
        ? { correctionId: plan.correctionId }
        : {
            cashMovementDate: deposit.dateCivil,
            cashMovementPaymentId: paymentRef.id,
          };
      firestoreTx.set(orderRef, orderToFirestore(withId, uid, orderMeta));
      firestoreTx.set(
        paymentRef,
        orderPaymentToFirestore(
          payment,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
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

    const preSnap = await getDoc(orderRef);
    if (!preSnap.exists()) throw new Error("Pedido não encontrado.");
    assertOwned(preSnap.data(), uid);
    const preOrder = orderFromFirestore(preSnap.data(), orderId);

    const guard = await guardLock(uid, [input.dateCivil], input.correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const simulatedPayment = this.buildPayment(
        preOrder,
        paymentRef.id,
        uid,
        input
      );
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_pedido_registrado",
        summary: `${simulatedPayment.isDeposit ? "Sinal" : "Saldo"} de pedido recebido (${preOrder.title})`,
        changes: [
          moneyChange(
            simulatedPayment.isDeposit ? "Sinal recebido" : "Saldo recebido",
            null,
            input.amountCents
          ),
          textChange("Pedido", null, preOrder.title),
        ],
        affectedDates: [input.dateCivil],
        targets: [
          { collection: this.paymentsCollection, id: paymentRef.id },
          { collection: this.ordersCollection, id: orderId },
        ],
        entriesAfter: withOrderPaymentChange(entries, simulatedPayment),
      });
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      if (plan && order.paidAmountCents !== preOrder.paidAmountCents) {
        throw new Error(CORRECTION_RETRY_MESSAGE);
      }
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      const payment = this.buildPayment(order, paymentRef.id, uid, input);
      order.applyPayment(input.amountCents, paymentRef.id, input.dateCivil);
      firestoreTx.set(
        paymentRef,
        orderPaymentToFirestore(
          payment,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      firestoreTx.set(
        orderRef,
        orderToFirestore(
          order,
          uid,
          plan
            ? { correctionId: plan.correctionId }
            : {
                cashMovementDate: input.dateCivil,
                cashMovementPaymentId: paymentRef.id,
              }
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return payment;
    });
  }

  async undoPayment(
    paymentId: string,
    correction?: CorrectionInput
  ): Promise<OrderPayment> {
    const uid = requireUid(this.getUid);
    const paymentRef = doc(db, this.paymentsCollection, paymentId);

    const preSnap = await getDoc(paymentRef);
    if (!preSnap.exists()) throw new Error("Pagamento não encontrado.");
    assertOwned(preSnap.data(), uid);
    const prePayment = orderPaymentFromFirestore(preSnap.data(), paymentId);
    if (!prePayment.isActive) {
      throw new Error("Este pagamento já foi desfeito.");
    }

    const guard = await guardLock(uid, [prePayment.dateCivil], correction);
    let plan: CorrectionPlan | null = null;
    if (guard.locked) {
      const entries = await loadCashEntries(uid);
      const reversed = new OrderPayment(prePayment.toDTO());
      reversed.markReversed();
      plan = buildCorrectionPlan(uid, guard.state, {
        reason: guard.reason!,
        action: "pagamento_pedido_desfeito",
        summary: `Pagamento de pedido desfeito (${prePayment.orderTitle})`,
        changes: [
          moneyChange(
            prePayment.isDeposit ? "Sinal recebido" : "Saldo recebido",
            prePayment.amountCents,
            null
          ),
          textChange("Pedido", prePayment.orderTitle, null),
        ],
        affectedDates: [prePayment.dateCivil],
        targets: [
          { collection: this.paymentsCollection, id: paymentId },
          { collection: this.ordersCollection, id: prePayment.orderId },
        ],
        entriesAfter: withOrderPaymentChange(entries, reversed),
      });
    }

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
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      firestoreTx.set(
        orderRef,
        orderToFirestore(
          order,
          uid,
          plan
            ? { correctionId: plan.correctionId }
            : {
                cashMovementDate: payment.dateCivil,
                cashMovementPaymentId: paymentId,
              }
        )
      );
      firestoreTx.set(
        paymentRef,
        orderPaymentToFirestore(
          payment,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
      return payment;
    });
  }

  private async transition(
    orderId: string,
    apply: (order: GraphicOrder) => void,
    lock?: {
      dateCivil: string;
      correction?: CorrectionInput;
      action: string;
      summary: string;
      changes: (order: GraphicOrder) => ReturnType<typeof textChange>[];
    }
  ): Promise<GraphicOrder> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);

    let plan: CorrectionPlan | null = null;
    if (lock) {
      const preSnap = await getDoc(orderRef);
      if (!preSnap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(preSnap.data(), uid);
      const preOrder = orderFromFirestore(preSnap.data(), orderId);
      const guard = await guardLock(uid, [lock.dateCivil], lock.correction);
      if (guard.locked) {
        const entries = await loadCashEntries(uid);
        plan = buildCorrectionPlan(uid, guard.state, {
          reason: guard.reason!,
          action: lock.action,
          summary: lock.summary,
          changes: lock.changes(preOrder),
          affectedDates: [lock.dateCivil],
          targets: [{ collection: this.ordersCollection, id: orderId }],
          entriesAfter: entries,
        });
      }
    }

    return runTransaction(db as Firestore, async (firestoreTx) => {
      const snap = await firestoreTx.get(orderRef);
      if (!snap.exists()) throw new Error("Pedido não encontrado.");
      assertOwned(snap.data(), uid);
      const order = orderFromFirestore(snap.data(), orderId);
      apply(order);
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      firestoreTx.set(
        orderRef,
        orderToFirestore(
          order,
          uid,
          plan ? { correctionId: plan.correctionId } : undefined
        )
      );
      if (plan) writeCorrectionPlan(firestoreTx, plan);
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

  async deliver(
    orderId: string,
    deliveryCivil: string,
    correction?: CorrectionInput
  ): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.deliver(deliveryCivil), {
      dateCivil: deliveryCivil,
      correction,
      action: "pedido_entregue",
      summary: "Pedido entregue",
      changes: (order) => [
        textChange(
          "Status do pedido",
          ORDER_STATUS_LABELS[order.status],
          ORDER_STATUS_LABELS.entregue
        ),
        textChange("Pedido", null, order.title),
      ],
    });
  }

  async cancel(
    orderId: string,
    cancelCivil: string,
    correction?: CorrectionInput
  ): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.cancel(cancelCivil), {
      dateCivil: cancelCivil,
      correction,
      action: "pedido_cancelado",
      summary: "Pedido cancelado (sinal retido)",
      changes: (order) => [
        textChange(
          "Status do pedido",
          ORDER_STATUS_LABELS[order.status],
          ORDER_STATUS_LABELS.cancelado
        ),
        moneyChange("Sinal retido", null, order.paidAmountCents),
        textChange("Pedido", null, order.title),
      ],
    });
  }

  async recordReadyNotice(orderId: string): Promise<GraphicOrder> {
    return this.transition(orderId, (order) => order.recordReadyNotice());
  }

  async delete(orderId: string, correction?: CorrectionInput): Promise<void> {
    const uid = requireUid(this.getUid);
    const orderRef = doc(db, this.ordersCollection, orderId);

    const preSnap = await getDoc(orderRef);
    if (!preSnap.exists()) throw new Error("Pedido não encontrado.");
    assertOwned(preSnap.data(), uid);
    const preOrder = orderFromFirestore(preSnap.data(), orderId);
    // Pedido cancelado num dia fechado faz parte daquele dia (sinal
    // retido na competência): excluir é correção. Sem cancelamento,
    // excluir pedido sem pagamentos não move caixa nenhum.
    let plan: CorrectionPlan | null = null;
    if (preOrder.cancelledAtCivil) {
      const guard = await guardLock(
        uid,
        [preOrder.cancelledAtCivil],
        correction
      );
      if (guard.locked) {
        const entries = await loadCashEntries(uid);
        plan = buildCorrectionPlan(uid, guard.state, {
          reason: guard.reason!,
          action: "pedido_excluido",
          summary: `Pedido excluído (${preOrder.title})`,
          changes: [textChange("Pedido", preOrder.title, null)],
          affectedDates: [preOrder.cancelledAtCivil],
          targets: [{ collection: this.ordersCollection, id: orderId }],
          entriesAfter: entries,
        });
      }
    }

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
      if (plan) await readCorrectionPlan(firestoreTx, uid, plan);
      firestoreTx.delete(orderRef);
      if (plan) writeCorrectionPlan(firestoreTx, plan);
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
