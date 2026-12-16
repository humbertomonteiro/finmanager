import type { ShopSettings } from "../entities/ShopSettings";

export interface ISettingsRepository {
  get(): Promise<ShopSettings>;
  save(settings: ShopSettings): Promise<ShopSettings>;
  deleteForOwner(): Promise<void>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (settings: ShopSettings) => void,
    onError?: (error: Error) => void
  ): () => void;
}
