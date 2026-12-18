import type { PlaceAssignment } from "../services/organizePlaces";

/**
 * Gravação da classificação de lugares ("Organizar lugares").
 *
 * Atribuir lugar é correção de classificação: só `moneyPlace`,
 * `placeAssignedAt` e `updatedAt` mudam — valor, data e forma de
 * pagamento ficam intactos, mesmo em dia fechado (as regras do
 * Firestore têm uma exceção só para essa classificação; o registro
 * gravado do fechamento não é reescrito).
 */
export interface IPlaceOrganizationRepository {
  /** Grava o lugar das atribuições em lote (writeBatch). */
  assignPlaces(assignments: PlaceAssignment[]): Promise<void>;
  /** Desfaz: restaura a classificação anterior de cada documento. */
  restorePlaces(assignments: PlaceAssignment[]): Promise<void>;
}
