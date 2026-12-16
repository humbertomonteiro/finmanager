import type { FiadoCharge } from "../entities/FiadoCharge";

export interface IFiadoChargeRepository {
  getAll(): Promise<FiadoCharge[]>;
  /** Leitura do cache local (0 leituras de servidor); vazia se o cache ainda não sincronizou. */
  getAllFromCache(): Promise<FiadoCharge[]>;
  /** Listener em tempo real: entrega o estado atual e cada mudança; devolve o cancelamento. */
  subscribe(
    onData: (charges: FiadoCharge[]) => void,
    onError?: (error: Error) => void
  ): () => void;
  record(charge: FiadoCharge): Promise<string>;
  deleteAllForOwner(): Promise<void>;
}
