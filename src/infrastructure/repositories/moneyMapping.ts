import { Product } from "../../domain/entities/Product";
import {
  Transaction,
  type TransactionItem,
  type TransactionItemInput,
} from "../../domain/entities/Transaction";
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
  uid: string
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
  assertNoUndefined(payload, "transaction");
  return payload;
}
