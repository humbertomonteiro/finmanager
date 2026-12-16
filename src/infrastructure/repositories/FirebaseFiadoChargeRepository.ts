import {
  collection,
  doc,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import { FiadoCharge } from "../../domain/entities/FiadoCharge";
import type { IFiadoChargeRepository } from "../../domain/interfaces/FiadoChargeRepositoryInterface";
import { assertNoUndefined } from "./moneyMapping";
import { requireUid, type UidProvider } from "./owner";

export function fiadoChargeFromFirestore(
  data: Record<string, unknown>,
  id: string
): FiadoCharge {
  return new FiadoCharge({
    id,
    userId: typeof data.userId === "string" ? data.userId : undefined,
    customerId: typeof data.customerId === "string" ? data.customerId : undefined,
    customerName: String(data.customerName ?? ""),
    sentAt: typeof data.sentAt === "string" ? data.sentAt : new Date(0).toISOString(),
    templateKind: data.templateKind === "overdue" ? "overdue" : "gentle",
    totalCents: typeof data.totalCents === "number" ? data.totalCents : 0,
    dueDate: typeof data.dueDate === "string" ? data.dueDate : undefined,
    phone: typeof data.phone === "string" ? data.phone : undefined,
  });
}

export function fiadoChargeToFirestore(
  charge: FiadoCharge,
  uid: string
): Record<string, unknown> {
  const dto = charge.toDTO();
  const payload: Record<string, unknown> = {
    userId: uid,
    customerName: dto.customerName,
    sentAt: dto.sentAt,
    templateKind: dto.templateKind,
    totalCents: dto.totalCents,
  };
  if (dto.customerId !== undefined) payload.customerId = dto.customerId;
  if (dto.dueDate !== undefined) payload.dueDate = dto.dueDate;
  if (dto.phone !== undefined) payload.phone = dto.phone;
  assertNoUndefined(payload, "fiadoCharge");
  return payload;
}

export class FiadoChargeRepository implements IFiadoChargeRepository {
  private readonly collectionName = "fiadoCharges";

  constructor(private readonly getUid: UidProvider) {}

  private ownerQuery(uid: string) {
    return query(
      collection(db, this.collectionName),
      where("userId", "==", uid)
    );
  }

  private mapDocs(docs: QueryDocumentSnapshot[]): FiadoCharge[] {
    return docs
      .map((d) => fiadoChargeFromFirestore(d.data(), d.id))
      .sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1));
  }

  async getAll(): Promise<FiadoCharge[]> {
    const uid = requireUid(this.getUid);
    try {
      const snap = await getDocs(this.ownerQuery(uid));
      return this.mapDocs(snap.docs);
    } catch (error) {
      console.error("Erro ao buscar cobranças de fiado:", error);
      throw new Error("Erro ao carregar o histórico de cobranças.");
    }
  }

  async getAllFromCache(): Promise<FiadoCharge[]> {
    const uid = requireUid(this.getUid);
    const snap = await getDocsFromCache(this.ownerQuery(uid));
    return this.mapDocs(snap.docs);
  }

  subscribe(
    onData: (charges: FiadoCharge[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const uid = requireUid(this.getUid);
    return onSnapshot(
      this.ownerQuery(uid),
      (snap) => onData(this.mapDocs(snap.docs)),
      (error) => {
        console.error("Erro ao ouvir cobranças de fiado:", error);
        onError?.(new Error("Erro ao carregar o histórico de cobranças."));
      }
    );
  }

  async record(charge: FiadoCharge): Promise<string> {
    const uid = requireUid(this.getUid);
    if (charge.userId && charge.userId !== uid) {
      throw new Error("Não é possível registrar cobrança de outra conta.");
    }
    const ref = charge.id
      ? doc(db, this.collectionName, charge.id)
      : doc(collection(db, this.collectionName));
    await setDoc(ref, fiadoChargeToFirestore(charge, uid));
    return ref.id;
  }

  async deleteAllForOwner(): Promise<void> {
    const uid = requireUid(this.getUid);
    const snap = await getDocs(
      query(collection(db, this.collectionName), where("userId", "==", uid))
    );
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of snap.docs.slice(i, i + 400)) batch.delete(d.ref);
      await batch.commit();
    }
  }
}
