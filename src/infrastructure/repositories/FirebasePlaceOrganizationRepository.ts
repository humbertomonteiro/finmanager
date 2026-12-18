import {
  deleteField,
  doc,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import type { IPlaceOrganizationRepository } from "../../domain/interfaces/PlaceOrganizationRepositoryInterface";
import type {
  OrganizableKind,
  PlaceAssignment,
} from "../../domain/services/organizePlaces";
import { requireUid, type UidProvider } from "./owner";

const COLLECTIONS: Record<OrganizableKind, string> = {
  transaction: "transactions",
  creditPayment: "creditPayments",
  orderPayment: "orderPayments",
};

const BATCH_LIMIT = 400;

interface PendingWrite {
  ref: DocumentReference;
  data: Record<string, string | ReturnType<typeof deleteField>>;
}

/**
 * Atribuição de lugar em lote, atravessando transações, pagamentos de
 * fiado e pagamentos de pedidos. Cada escrita toca só a
 * classificação (`moneyPlace`, `placeAssignedAt`, `updatedAt`) — é o
 * que as regras do Firestore aceitam mesmo em dia fechado, sem o
 * fluxo de correção com motivo e sem reescrever o fechamento.
 */
export class PlaceOrganizationRepository
  implements IPlaceOrganizationRepository
{
  constructor(private readonly getUid: UidProvider) {}

  private async commitWrites(writes: PendingWrite[]): Promise<void> {
    for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const write of writes.slice(i, i + BATCH_LIMIT)) {
        batch.update(write.ref, write.data);
      }
      await batch.commit();
    }
  }

  async assignPlaces(assignments: PlaceAssignment[]): Promise<void> {
    requireUid(this.getUid);
    const now = new Date().toISOString();
    const writes: PendingWrite[] = assignments.map((assignment) => ({
      ref: doc(db, COLLECTIONS[assignment.kind], assignment.id),
      data: {
        moneyPlace: assignment.place,
        placeAssignedAt: now,
        updatedAt: now,
      },
    }));
    await this.commitWrites(writes);
  }

  async restorePlaces(assignments: PlaceAssignment[]): Promise<void> {
    requireUid(this.getUid);
    const now = new Date().toISOString();
    const writes: PendingWrite[] = assignments.map((assignment) => ({
      ref: doc(db, COLLECTIONS[assignment.kind], assignment.id),
      data: assignment.previousPlace
        ? {
            moneyPlace: assignment.previousPlace,
            placeAssignedAt: assignment.previousAssignedAt
              ? assignment.previousAssignedAt.toISOString()
              : now,
            updatedAt: now,
          }
        : {
            // Não havia classificação: remove os campos por completo.
            moneyPlace: deleteField(),
            placeAssignedAt: deleteField(),
            updatedAt: now,
          },
    }));
    await this.commitWrites(writes);
  }
}
