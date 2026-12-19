import type { ReceiptPaymentMethod } from "../../../../domain/entities/CreditPayment";
import type { MoneyPlace } from "../../../../domain/entities/MoneyTransfer";
import {
  placeOfMethod,
  receiptPlaceError,
} from "../../../../domain/services/moneyPlaces";

export type PaymentSelectionMethod = ReceiptPaymentMethod | "";

export interface PaymentSuggestion {
  method: ReceiptPaymentMethod;
  place: MoneyPlace;
  reason: string;
}

export function paymentSelectionError(
  method: PaymentSelectionMethod,
  moneyPlace: MoneyPlace | ""
): string | null {
  return receiptPlaceError(method || undefined, moneyPlace || undefined);
}

export function selectedPlace(
  method: PaymentSelectionMethod,
  moneyPlace: MoneyPlace | ""
): MoneyPlace | null {
  if (!method) return null;
  if (method === "outro") return moneyPlace || null;
  const place = placeOfMethod(method);
  return place === "nao_informado" ? null : place;
}

/** Lugar manual a gravar: só "outro" precisa dele; os demais derivam da forma. */
export function moneyPlaceForSelection(
  method: PaymentSelectionMethod,
  moneyPlace: MoneyPlace | ""
): MoneyPlace | undefined {
  return method === "outro" && moneyPlace ? moneyPlace : undefined;
}
