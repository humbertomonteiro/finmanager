import type { FiadoCharge } from "../entities/FiadoCharge";

export interface IFiadoChargeRepository {
  getAll(): Promise<FiadoCharge[]>;
  record(charge: FiadoCharge): Promise<string>;
  deleteAllForOwner(): Promise<void>;
}
