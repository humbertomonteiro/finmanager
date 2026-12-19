import { Product } from "../../domain/entities/Product";
import {
  Transaction,
  type TransactionItem,
  type TransactionItemInput,
} from "../../domain/entities/Transaction";
import {
  CreditPayment,
  isReceiptPaymentMethod,
} from "../../domain/entities/CreditPayment";
import {
  GraphicOrder,
  isOrderStatus,
  type OrderItem,
} from "../../domain/entities/GraphicOrder";
import { OrderPayment } from "../../domain/entities/OrderPayment";
import {
  MoneyTransfer,
  isMoneyPlace,
} from "../../domain/entities/MoneyTransfer";
import {
  CashClosing,
  type CashClosingCorrectionSummary,
} from "../../domain/entities/CashClosing";
import {
  CASH_METHODS,
  CASH_SOURCES,
  type CashClosingTotals,
  type CashMethod,
  type CashSource,
} from "../../domain/services/cashClosing";
import { parseDateValue } from "./owner";

/**
 * Mapeamento Firestore ⇄ entidades com leitura dupla de dinheiro:
 * prefere os campos em centavos (`*Cents`); quando ausentes, converte
 * os campos legados em reais (float) na leitura. A escrita sempre
 * grava centavos — nunca os campos legados.
 */

export function assertNoUndefined(value: unknown, path = "payload"): void {
  if (value === undefined) {
    throw new Error(`Valor indefinido em ${path}; escrita cancelada.`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoUndefined(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      assertNoUndefined(entry, `${path}.${key}`);
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mapItem(raw: unknown): TransactionItemInput {
  const item = asRecord(raw);
  return {
    productId: String(item.productId ?? ""),
    name: String(item.name ?? ""),
    quantity: typeof item.quantity === "number" ? item.quantity : 0,
    unitPriceCents:
      typeof item.unitPriceCents === "number" ? item.unitPriceCents : undefined,
    unitPrice: typeof item.unitPrice === "number" ? item.unitPrice : undefined,
    unitCostCents:
      typeof item.unitCostCents === "number" ? item.unitCostCents : undefined,
    unitCost: typeof item.unitCost === "number" ? item.unitCost : undefined,
    unitCostEstimated: item.unitCostEstimated === true,
  };
}

export function productFromFirestore(
  data: Record<string, unknown>,
  id: string
): Product {
  return new Product({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    name: String(data.name ?? ""),
    code: typeof data.code === "number" ? data.code : 0,
    costPriceCents:
      typeof data.costPriceCents === "number" ? data.costPriceCents : undefined,
    salePriceCents:
      typeof data.salePriceCents === "number" ? data.salePriceCents : undefined,
    lastSalePriceCents:
      typeof data.lastSalePriceCents === "number"
        ? data.lastSalePriceCents
        : undefined,
    costPrice: typeof data.costPrice === "number" ? data.costPrice : undefined,
    salePrice: typeof data.salePrice === "number" ? data.salePrice : undefined,
    lastSalePrice:
      typeof data.lastSalePrice === "number" ? data.lastSalePrice : undefined,
    supplier: typeof data.supplier === "string" ? data.supplier : null,
    description: typeof data.description === "string" ? data.description : undefined,
    stock: typeof data.stock === "number" ? data.stock : 0,
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
  });
}

export function productToFirestore(
  product: Product,
  uid: string
): Record<string, unknown> {
  const dto = product.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    name: dto.name,
    code: dto.code,
    costPriceCents: dto.costPriceCents,
    salePriceCents: dto.salePriceCents,
    supplier: dto.supplier,
    stock: dto.stock ?? 0,
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.lastSalePriceCents !== undefined) {
    payload.lastSalePriceCents = dto.lastSalePriceCents;
  }
  if (dto.description !== undefined) payload.description = dto.description;
  assertNoUndefined(payload, "product");
  return payload;
}

export function transactionFromFirestore(
  data: Record<string, unknown>,
  id: string
): Transaction {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  return new Transaction({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    type: data.type as Transaction["type"],
    description: typeof data.description === "string" ? data.description : undefined,
    valueCents: typeof data.valueCents === "number" ? data.valueCents : undefined,
    value: typeof data.value === "number" ? data.value : undefined,
    baseValueCents:
      typeof data.baseValueCents === "number" ? data.baseValueCents : undefined,
    items: rawItems.map(mapItem),
    discountCents:
      typeof data.discountCents === "number" ? data.discountCents : undefined,
    discount: typeof data.discount === "number" ? data.discount : undefined,
    date: data.date as string | undefined,
    updatedAt: parseDateValue(data.updatedAt),
    paymentMethod:
      typeof data.paymentMethod === "string" ? data.paymentMethod : undefined,
    moneyPlace: isMoneyPlace(data.moneyPlace) ? data.moneyPlace : undefined,
    placeAssignedAt:
      data.placeAssignedAt !== undefined
        ? parseDateValue(data.placeAssignedAt)
        : undefined,
    serviceCostCents:
      typeof data.serviceCostCents === "number" ? data.serviceCostCents : undefined,
    customerName:
      typeof data.customerName === "string" ? data.customerName : undefined,
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    isPaid: typeof data.isPaid === "boolean" ? data.isPaid : undefined,
    paidAt: data.paidAt as string | undefined,
    dueDate: data.dueDate as string | undefined,
    paidAmountCents:
      typeof data.paidAmountCents === "number" ? data.paidAmountCents : undefined,
    lastPaymentAt: data.lastPaymentAt as string | undefined,
    creditPaymentIds: Array.isArray(data.creditPaymentIds)
      ? data.creditPaymentIds.filter((id): id is string => typeof id === "string")
      : undefined,
    markupApplied: data.markupApplied === true,
    markupCents: typeof data.markupCents === "number" ? data.markupCents : undefined,
    markupPercentage:
      typeof data.markupPercentage === "number" ? data.markupPercentage : undefined,
  });
}

function itemToFirestore(item: TransactionItem): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    productId: item.productId,
    name: item.name,
    quantity: item.quantity,
    unitPriceCents: item.unitPriceCents,
  };
  if (item.unitCostCents !== undefined) payload.unitCostCents = item.unitCostCents;
  if (item.unitCostEstimated) payload.unitCostEstimated = true;
  return payload;
}

export function transactionToFirestore(
  transaction: Transaction,
  uid: string,
  lockMeta?: LockWriteMeta
): Record<string, unknown> {
  const dto = transaction.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    type: dto.type,
    valueCents: dto.valueCents,
    baseValueCents: dto.baseValueCents,
    discountCents: dto.discountCents ?? 0,
    items: (dto.items ?? []).map(itemToFirestore),
    date: dto.date,
    updatedAt: new Date().toISOString(),
    paymentMethod: dto.paymentMethod,
    isPaid: dto.isPaid ?? false,
    paidAmountCents: dto.paidAmountCents,
    creditPaymentIds: dto.creditPaymentIds,
    markupApplied: dto.markupApplied ?? false,
    markupCents: dto.markupCents ?? 0,
  };
  if (dto.moneyPlace !== undefined) payload.moneyPlace = dto.moneyPlace;
  if (dto.placeAssignedAt !== undefined) {
    payload.placeAssignedAt = dto.placeAssignedAt.toISOString();
  }
  if (dto.description !== undefined) payload.description = dto.description;
  if (dto.serviceCostCents !== undefined) {
    payload.serviceCostCents = dto.serviceCostCents;
  }
  if (dto.customerName !== undefined) payload.customerName = dto.customerName;
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.paidAt !== undefined) payload.paidAt = dto.paidAt;
  if (dto.dueDate !== undefined) payload.dueDate = dto.dueDate;
  if (dto.lastPaymentAt !== undefined) payload.lastPaymentAt = dto.lastPaymentAt;
  if (dto.markupPercentage !== undefined) {
    payload.markupPercentage = dto.markupPercentage;
  }
  applyLockMeta(payload, lockMeta);
  assertNoUndefined(payload, "transaction");
  return payload;
}

/**
 * Metadados da trava do fechamento gravados junto da escrita:
 * - `correctionId`: a escrita faz parte de uma correção de dia fechado
 *   (as regras conferem a correção e o fechamento atualizado);
 * - `cashMovementDate`/`cashMovementPaymentId`: atualização só de
 *   alocação (pagamento recebido num dia aberto mexe no saldo de uma
 *   venda/pedido antigo sem mover o caixa do dia fechado).
 */
export interface LockWriteMeta {
  correctionId?: string;
  cashMovementDate?: string;
  cashMovementPaymentId?: string;
}

export function applyLockMeta(
  payload: Record<string, unknown>,
  lockMeta?: LockWriteMeta
): void {
  if (!lockMeta) return;
  if (lockMeta.correctionId !== undefined) {
    payload.cashClosingCorrectionId = lockMeta.correctionId;
  }
  if (lockMeta.cashMovementDate !== undefined) {
    payload.cashMovementDate = lockMeta.cashMovementDate;
  }
  if (lockMeta.cashMovementPaymentId !== undefined) {
    payload.cashMovementPaymentId = lockMeta.cashMovementPaymentId;
  }
}

// ── Pagamentos de fiado ───────────────────────────────────────────────────

export function creditPaymentFromFirestore(
  data: Record<string, unknown>,
  id: string
): CreditPayment {
  const rawAllocations = Array.isArray(data.allocations) ? data.allocations : [];
  return new CreditPayment({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    customerName: String(data.customerName ?? ""),
    amountCents: typeof data.amountCents === "number" ? data.amountCents : 0,
    date: typeof data.date === "string" ? data.date : "",
    paymentMethod: isReceiptPaymentMethod(data.paymentMethod)
      ? data.paymentMethod
      : "outro",
    moneyPlace: isMoneyPlace(data.moneyPlace) ? data.moneyPlace : undefined,
    placeAssignedAt:
      data.placeAssignedAt !== undefined
        ? parseDateValue(data.placeAssignedAt)
        : undefined,
    allocations: rawAllocations.map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      return {
        transactionId: String(item.transactionId ?? ""),
        amountCents: typeof item.amountCents === "number" ? item.amountCents : 0,
        description: String(item.description ?? ""),
        remainingAfterCents:
          typeof item.remainingAfterCents === "number" ? item.remainingAfterCents : 0,
      };
    }),
    remainingAfterCents:
      typeof data.remainingAfterCents === "number" ? data.remainingAfterCents : 0,
    status: data.status === "reversed" ? "reversed" : "active",
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
    reversedAt:
      data.reversedAt !== undefined ? parseDateValue(data.reversedAt) : undefined,
  });
}

export function creditPaymentToFirestore(
  payment: CreditPayment,
  uid: string,
  lockMeta?: LockWriteMeta
): Record<string, unknown> {
  const dto = payment.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    customerName: dto.customerName,
    amountCents: dto.amountCents,
    date: dto.date,
    paymentMethod: dto.paymentMethod,
    allocations: dto.allocations.map((allocation) => ({ ...allocation })),
    // IDs das vendas alocadas em lista simples: as regras usam para
    // reconhecer a atualização só-de-alocação numa venda de dia fechado.
    allocationTransactionIds: dto.allocations.map((a) => a.transactionId),
    remainingAfterCents: dto.remainingAfterCents,
    status: dto.status,
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.moneyPlace !== undefined) payload.moneyPlace = dto.moneyPlace;
  if (dto.placeAssignedAt !== undefined) {
    payload.placeAssignedAt = dto.placeAssignedAt.toISOString();
  }
  if (dto.reversedAt !== undefined) payload.reversedAt = dto.reversedAt.toISOString();
  applyLockMeta(payload, lockMeta);
  assertNoUndefined(payload, "creditPayment");
  return payload;
}

// ── Pedidos da gráfica ────────────────────────────────────────────────────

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
  uid: string,
  lockMeta?: LockWriteMeta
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
  applyLockMeta(payload, lockMeta);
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
    moneyPlace: isMoneyPlace(data.moneyPlace) ? data.moneyPlace : undefined,
    placeAssignedAt:
      data.placeAssignedAt !== undefined
        ? parseDateValue(data.placeAssignedAt)
        : undefined,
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
  uid: string,
  lockMeta?: LockWriteMeta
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
  if (dto.moneyPlace !== undefined) payload.moneyPlace = dto.moneyPlace;
  if (dto.placeAssignedAt !== undefined) {
    payload.placeAssignedAt = dto.placeAssignedAt.toISOString();
  }
  if (dto.reversedAt !== undefined) payload.reversedAt = dto.reversedAt.toISOString();
  applyLockMeta(payload, lockMeta);
  assertNoUndefined(payload, "orderPayment");
  return payload;
}

// ── Movimentações entre lugares ───────────────────────────────────────────

export function moneyTransferFromFirestore(
  data: Record<string, unknown>,
  id: string
): MoneyTransfer {
  const kind =
    data.kind === "deposito" ||
    data.kind === "liquidacao" ||
    data.kind === "ajuste_inicial"
      ? data.kind
      : "transferencia";
  return new MoneyTransfer({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    kind,
    fromPlace: isMoneyPlace(data.fromPlace) ? data.fromPlace : "gaveta",
    toPlace: isMoneyPlace(data.toPlace) ? data.toPlace : "conta",
    amountCents: typeof data.amountCents === "number" ? data.amountCents : 0,
    feeCents: typeof data.feeCents === "number" ? data.feeCents : 0,
    date: typeof data.date === "string" ? data.date : "",
    note: typeof data.note === "string" ? data.note : undefined,
    sourceKind:
      data.sourceKind === "transaction" ||
      data.sourceKind === "creditPayment" ||
      data.sourceKind === "orderPayment"
        ? data.sourceKind
        : undefined,
    sourceId: typeof data.sourceId === "string" ? data.sourceId : undefined,
    status: data.status === "reversed" ? "reversed" : "active",
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
    reversedAt:
      data.reversedAt !== undefined ? parseDateValue(data.reversedAt) : undefined,
  });
}

export function moneyTransferToFirestore(
  transfer: MoneyTransfer,
  uid: string,
  lockMeta?: LockWriteMeta
): Record<string, unknown> {
  const dto = transfer.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    kind: dto.kind,
    fromPlace: dto.fromPlace,
    toPlace: dto.toPlace,
    amountCents: dto.amountCents,
    feeCents: dto.feeCents,
    date: dto.date,
    status: dto.status,
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.note !== undefined) payload.note = dto.note;
  if (dto.sourceKind !== undefined) payload.sourceKind = dto.sourceKind;
  if (dto.sourceId !== undefined) payload.sourceId = dto.sourceId;
  if (dto.reversedAt !== undefined) payload.reversedAt = dto.reversedAt.toISOString();
  applyLockMeta(payload, lockMeta);
  assertNoUndefined(payload, "moneyTransfer");
  return payload;
}

// ── Fechamento de caixa ───────────────────────────────────────────────────

/** ID determinístico do fechamento: um por dia e por conta. */
export function cashClosingDocId(uid: string, dateCivil: string): string {
  return `${uid}__${dateCivil}`;
}

function methodRecordFromFirestore(
  raw: unknown
): Record<CashMethod, number> {
  const data = asRecord(raw);
  const result = {} as Record<CashMethod, number>;
  for (const method of CASH_METHODS) {
    result[method] = typeof data[method] === "number" ? data[method] : 0;
  }
  return result;
}

function sourceRecordFromFirestore(
  raw: unknown
): Record<CashSource, number> {
  const data = asRecord(raw);
  const result = {} as Record<CashSource, number>;
  for (const source of CASH_SOURCES) {
    result[source] = typeof data[source] === "number" ? data[source] : 0;
  }
  return result;
}

function totalsFromFirestore(raw: unknown): CashClosingTotals {
  const data = asRecord(raw);
  const byMethodSourceRaw = asRecord(data.inflowByMethodSource);
  const inflowByMethodSource = {} as Record<CashMethod, Record<CashSource, number>>;
  for (const method of CASH_METHODS) {
    inflowByMethodSource[method] = sourceRecordFromFirestore(
      byMethodSourceRaw[method]
    );
  }
  const int = (value: unknown) =>
    typeof value === "number" ? value : 0;
  return {
    inflowByMethod: methodRecordFromFirestore(data.inflowByMethod),
    inflowBySource: sourceRecordFromFirestore(data.inflowBySource),
    inflowByMethodSource,
    outflowByMethod: methodRecordFromFirestore(data.outflowByMethod),
    netByMethod: methodRecordFromFirestore(data.netByMethod),
    totalInflowCents: int(data.totalInflowCents),
    operationalInflowCents: int(data.operationalInflowCents),
    aportesCents: int(data.aportesCents),
    totalOutflowCents: int(data.totalOutflowCents),
    netCents: int(data.netCents),
    expectedCashCents: int(data.expectedCashCents),
    fiadoSoldCents: int(data.fiadoSoldCents),
    fiadoSoldCount: int(data.fiadoSoldCount),
    fiadoSoldRemainingCents: int(data.fiadoSoldRemainingCents),
    entriesCount: int(data.entriesCount),
  };
}

function correctionSummaryFromFirestore(
  raw: unknown
): CashClosingCorrectionSummary {
  const data = asRecord(raw);
  const rawChanges = Array.isArray(data.changes) ? data.changes : [];
  return {
    id: String(data.id ?? ""),
    reason: String(data.reason ?? ""),
    action: String(data.action ?? ""),
    summary: String(data.summary ?? ""),
    createdAt: String(data.createdAt ?? ""),
    changes: rawChanges.map((change) => {
      const item = asRecord(change);
      return {
        label: String(item.label ?? ""),
        before: String(item.before ?? ""),
        after: String(item.after ?? ""),
      };
    }),
  };
}

export function cashClosingFromFirestore(
  data: Record<string, unknown>,
  id: string
): CashClosing {
  return new CashClosing({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    date: typeof data.date === "string" ? data.date : "",
    totals: totalsFromFirestore(data.totals),
    countedCashCents:
      typeof data.countedCashCents === "number" ? data.countedCashCents : 0,
    differenceCents:
      typeof data.differenceCents === "number" ? data.differenceCents : 0,
    accountExpectedCents:
      typeof data.accountExpectedCents === "number"
        ? data.accountExpectedCents
        : undefined,
    countedAccountCents:
      typeof data.countedAccountCents === "number"
        ? data.countedAccountCents
        : undefined,
    accountDifferenceCents:
      typeof data.accountDifferenceCents === "number"
        ? data.accountDifferenceCents
        : undefined,
    note: typeof data.note === "string" ? data.note : undefined,
    closedAt: typeof data.closedAt === "string" ? data.closedAt : "",
    corrected: data.corrected === true,
    correctionIds: Array.isArray(data.correctionIds)
      ? data.correctionIds.filter((v): v is string => typeof v === "string")
      : [],
    corrections: (Array.isArray(data.corrections) ? data.corrections : []).map(
      correctionSummaryFromFirestore
    ),
    lastCorrectionId:
      typeof data.lastCorrectionId === "string" ? data.lastCorrectionId : undefined,
    createdAt: parseDateValue(data.createdAt),
    updatedAt: parseDateValue(data.updatedAt),
  });
}

export function cashClosingToFirestore(
  closing: CashClosing,
  uid: string
): Record<string, unknown> {
  const dto = closing.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    date: dto.date,
    totals: dto.totals,
    // Duplicado no topo para as regras conferirem a aritmética sem
    // descer no mapa de totais.
    expectedCashCents: dto.totals.expectedCashCents,
    countedCashCents: dto.countedCashCents,
    differenceCents: dto.differenceCents,
    ...(dto.accountExpectedCents !== undefined
      ? { accountExpectedCents: dto.accountExpectedCents }
      : {}),
    ...(dto.countedAccountCents !== undefined
      ? { countedAccountCents: dto.countedAccountCents }
      : {}),
    ...(dto.accountDifferenceCents !== undefined
      ? { accountDifferenceCents: dto.accountDifferenceCents }
      : {}),
    closedAt: dto.closedAt,
    corrected: dto.corrected,
    correctionIds: [...dto.correctionIds],
    corrections: dto.corrections.map((c) => ({
      ...c,
      changes: c.changes.map((change) => ({ ...change })),
    })),
    createdAt: dto.createdAt ? dto.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (dto.note !== undefined) payload.note = dto.note;
  if (dto.lastCorrectionId !== undefined) {
    payload.lastCorrectionId = dto.lastCorrectionId;
  }
  assertNoUndefined(payload, "cashClosing");
  return payload;
}
