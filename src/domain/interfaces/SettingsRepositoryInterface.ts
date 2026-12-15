import type { ShopSettings } from "../entities/ShopSettings";

export interface ISettingsRepository {
  get(): Promise<ShopSettings>;
  save(settings: ShopSettings): Promise<ShopSettings>;
  deleteForOwner(): Promise<void>;
}
