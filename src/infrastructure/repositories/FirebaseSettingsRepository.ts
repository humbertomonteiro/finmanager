import { deleteDoc, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import {
  normalizeShopSettings,
  validateShopSettings,
  type ShopSettings,
} from "../../domain/entities/ShopSettings";
import type { ISettingsRepository } from "../../domain/interfaces/SettingsRepositoryInterface";
import { assertNoUndefined } from "./moneyMapping";
import { assertOwned, parseDateValue, requireUid, type UidProvider } from "./owner";

export function shopSettingsFromFirestore(
  data: Record<string, unknown>,
  uid: string
): ShopSettings {
  return normalizeShopSettings(
    {
      shopName: typeof data.shopName === "string" ? data.shopName : "",
      pixKey: typeof data.pixKey === "string" ? data.pixKey : "",
      creditMarkupPercentage:
        typeof data.creditMarkupPercentage === "number"
          ? data.creditMarkupPercentage
          : undefined,
      gentleTemplate:
        typeof data.gentleTemplate === "string" ? data.gentleTemplate : undefined,
      overdueTemplate:
        typeof data.overdueTemplate === "string" ? data.overdueTemplate : undefined,
      orderReadyTemplate:
        typeof data.orderReadyTemplate === "string"
          ? data.orderReadyTemplate
          : undefined,
      desiredMarginPercentage:
        typeof data.desiredMarginPercentage === "number"
          ? data.desiredMarginPercentage
          : undefined,
      hourlyRateCents:
        typeof data.hourlyRateCents === "number" ? data.hourlyRateCents : undefined,
      monthlyFixedCostsCents:
        typeof data.monthlyFixedCostsCents === "number"
          ? data.monthlyFixedCostsCents
          : undefined,
      averageMonthlyRevenueCents:
        typeof data.averageMonthlyRevenueCents === "number"
          ? data.averageMonthlyRevenueCents
          : undefined,
      cardFeePercentage:
        typeof data.cardFeePercentage === "number"
          ? data.cardFeePercentage
          : undefined,
      cardSettlementDays:
        typeof data.cardSettlementDays === "number"
          ? data.cardSettlementDays
          : undefined,
      taxPercentage:
        typeof data.taxPercentage === "number" ? data.taxPercentage : undefined,
      placeRules: Array.isArray(data.placeRules)
        ? (data.placeRules as ShopSettings["placeRules"])
        : undefined,
      updatedAt: parseDateValue(data.updatedAt),
    },
    uid
  );
}

export function shopSettingsToFirestore(
  settings: ShopSettings,
  uid: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    userId: uid,
    shopName: settings.shopName,
    pixKey: settings.pixKey,
    creditMarkupPercentage: settings.creditMarkupPercentage,
    gentleTemplate: settings.gentleTemplate,
    overdueTemplate: settings.overdueTemplate,
    orderReadyTemplate: settings.orderReadyTemplate,
    desiredMarginPercentage: settings.desiredMarginPercentage,
    hourlyRateCents: settings.hourlyRateCents,
    monthlyFixedCostsCents: settings.monthlyFixedCostsCents,
    averageMonthlyRevenueCents: settings.averageMonthlyRevenueCents,
    cardFeePercentage: settings.cardFeePercentage,
    cardSettlementDays: settings.cardSettlementDays,
    taxPercentage: settings.taxPercentage,
    placeRules: settings.placeRules.map((rule) => ({ ...rule })),
    updatedAt: new Date().toISOString(),
  };
  assertNoUndefined(payload, "settings");
  return payload;
}

export class SettingsRepository implements ISettingsRepository {
  private readonly collectionName = "settings";

  constructor(private readonly getUid: UidProvider) {}

  async get(): Promise<ShopSettings> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDoc(doc(db, this.collectionName, uid));
      if (!snap.exists()) return normalizeShopSettings(null, uid);
      assertOwned(snap.data(), uid);
      return shopSettingsFromFirestore(snap.data(), uid);
    } catch (error) {
      console.error("Erro ao buscar configurações:", error);
      throw new Error("Erro ao carregar as configurações.");
    }
  }

  subscribe(
    onData: (settings: ShopSettings) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    return onSnapshot(
      doc(db, this.collectionName, uid),
      (snap) => {
        if (!snap.exists()) {
          onData(normalizeShopSettings(null, uid));
          return;
        }
        try {
          assertOwned(snap.data(), uid);
          onData(shopSettingsFromFirestore(snap.data(), uid));
        } catch (error) {
          console.error("Erro ao ouvir configurações:", error);
          onError?.(new Error("Erro ao carregar as configurações."));
        }
      },
      (error) => {
        console.error("Erro ao ouvir configurações:", error);
        onError?.(new Error("Erro ao carregar as configurações."));
      }
    );
  }

  async save(settings: ShopSettings): Promise<ShopSettings> {
    const uid = requireUid(this.getUid);
    const normalized = normalizeShopSettings(settings, uid);
    validateShopSettings(normalized);
    await setDoc(
      doc(db, this.collectionName, uid),
      shopSettingsToFirestore(normalized, uid)
    );
    return { ...normalized, updatedAt: new Date() };
  }

  async deleteForOwner(): Promise<void> {
    const uid = requireUid(this.getUid);
    await deleteDoc(doc(db, this.collectionName, uid));
  }
}
