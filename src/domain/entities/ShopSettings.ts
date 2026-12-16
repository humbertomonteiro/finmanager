import { CREDIT_MARKUP_PERCENTAGE } from "./Transaction";

export interface ShopSettings {
  userId?: string;
  shopName: string;
  pixKey: string;
  /** Acréscimo do fiado em %, aplicado a lançamentos novos. */
  creditMarkupPercentage: number;
  gentleTemplate: string;
  overdueTemplate: string;
  updatedAt?: Date;
}

export const DEFAULT_GENTLE_TEMPLATE =
  "Olá, {nome}! Passando para lembrar do seu fiado aqui na loja:\n{itens}\nTotal: {total}\nVencimento: {vencimento}\n{pix}\nQualquer dúvida, me chama por aqui. Obrigado!";

export const DEFAULT_OVERDUE_TEMPLATE =
  "Olá, {nome}! Seu fiado aqui na loja venceu em {vencimento} e continua em aberto:\n{itens}\nTotal: {total}\n{pix}\nConsegue acertar hoje? Se já pagou, me avisa por aqui. Obrigado!";

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shopName: "",
  pixKey: "",
  creditMarkupPercentage: CREDIT_MARKUP_PERCENTAGE,
  gentleTemplate: DEFAULT_GENTLE_TEMPLATE,
  overdueTemplate: DEFAULT_OVERDUE_TEMPLATE,
};

export function normalizeShopSettings(
  input: Partial<ShopSettings> | null | undefined,
  userId?: string
): ShopSettings {
  const percentage =
    typeof input?.creditMarkupPercentage === "number" &&
    Number.isFinite(input.creditMarkupPercentage)
      ? input.creditMarkupPercentage
      : DEFAULT_SHOP_SETTINGS.creditMarkupPercentage;
  return {
    userId,
    shopName: typeof input?.shopName === "string" ? input.shopName.trim() : "",
    pixKey: typeof input?.pixKey === "string" ? input.pixKey.trim() : "",
    creditMarkupPercentage: Math.min(Math.max(percentage, 0), 100),
    gentleTemplate:
      typeof input?.gentleTemplate === "string" && input.gentleTemplate.trim()
        ? input.gentleTemplate
        : DEFAULT_GENTLE_TEMPLATE,
    overdueTemplate:
      typeof input?.overdueTemplate === "string" && input.overdueTemplate.trim()
        ? input.overdueTemplate
        : DEFAULT_OVERDUE_TEMPLATE,
    updatedAt: input?.updatedAt,
  };
}

export function validateShopSettings(settings: ShopSettings): void {
  if (settings.shopName.length > 120) {
    throw new Error("O nome da loja é muito longo.");
  }
  if (settings.pixKey.length > 200) {
    throw new Error("A chave Pix é muito longa.");
  }
  if (
    !Number.isFinite(settings.creditMarkupPercentage) ||
    settings.creditMarkupPercentage < 0 ||
    settings.creditMarkupPercentage > 100
  ) {
    throw new Error("O acréscimo do fiado precisa ficar entre 0% e 100%.");
  }
  if (!settings.gentleTemplate.trim() || settings.gentleTemplate.length > 2000) {
    throw new Error("O modelo de lembrete precisa ter texto (até 2000 caracteres).");
  }
  if (!settings.overdueTemplate.trim() || settings.overdueTemplate.length > 2000) {
    throw new Error("O modelo de cobrança de atrasado precisa ter texto (até 2000 caracteres).");
  }
}
