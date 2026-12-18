import {
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../config/firebaseConfig";
import {
  BACKUP_COLLECTIONS,
  buildBackup,
  type BackupCollection,
  type BackupDocument,
  type BackupFile,
} from "./backupFormat";
import {
  productFromFirestore,
  productToFirestore,
  transactionFromFirestore,
  transactionToFirestore,
  cashClosingDocId,
  cashClosingFromFirestore,
  cashClosingToFirestore,
  assertNoUndefined,
  moneyTransferFromFirestore,
  moneyTransferToFirestore,
} from "../repositories/moneyMapping";
import {
  creditPaymentFromFirestore,
  creditPaymentToFirestore,
} from "../repositories/FirebaseCreditPaymentRepository";
import {
  fiadoChargeFromFirestore,
  fiadoChargeToFirestore,
} from "../repositories/FirebaseFiadoChargeRepository";
import {
  shopSettingsFromFirestore,
  shopSettingsToFirestore,
} from "../repositories/FirebaseSettingsRepository";
import {
  orderFromFirestore,
  orderPaymentFromFirestore,
  orderPaymentToFirestore,
  orderToFirestore,
} from "../repositories/FirebaseOrderRepository";

/** Converte Timestamps do Firestore para texto ISO (JSON não guarda Timestamp). */
function normalizeForBackup(value: unknown): unknown {
  if (value && typeof value === "object") {
    const v = value as { toDate?: () => Date };
    if (typeof v.toDate === "function") return v.toDate().toISOString();
    if (Array.isArray(value)) return value.map(normalizeForBackup);
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, val]) => [
        k,
        normalizeForBackup(val),
      ])
    );
  }
  return value;
}

/** Lê todos os documentos da conta e monta o arquivo de backup. */
export async function exportAccountData(uid: string): Promise<BackupFile> {
  const collections = {} as Record<BackupCollection, BackupDocument[]>;
  for (const name of BACKUP_COLLECTIONS) {
    const q = query(collection(db, name), where("userId", "==", uid));
    const snap = await getDocs(q);
    collections[name] = snap.docs.map((d) => ({
      id: d.id,
      data: normalizeForBackup(d.data()) as Record<string, unknown>,
    }));
  }
  return buildBackup(collections);
}

export interface ImportResult {
  imported: Record<BackupCollection, number>;
}

/**
 * Importa um backup para a conta atual.
 * - Mantém os IDs originais (documentos com o mesmo ID são sobrescritos).
 * - Força `userId` = conta atual em todos os documentos (ignora o do arquivo).
 * - Grava em lotes (writeBatch) de até 400 operações.
 * - Fechamentos de caixa entram por último (trava + fechamentos +
 *   correções): os lançamentos precisam gravar antes de a trava existir.
 *   Restaurar sobre uma conta que já tem dias fechados exige o reset da
 *   zona de perigo antes — a trava recusaria os lançamentos antigos.
 */
export async function importAccountData(
  uid: string,
  backup: BackupFile
): Promise<ImportResult> {
  const imported = {} as Record<BackupCollection, number>;
  const BATCH_LIMIT = 400;
  const CLOSING_COLLECTIONS: BackupCollection[] = [
    "cashClosings",
    "cashClosingCorrections",
    "cashClosingLocks",
  ];

  for (const name of BACKUP_COLLECTIONS) {
    if (CLOSING_COLLECTIONS.includes(name)) continue;
    const docs = backup.collections[name];
    imported[name] = 0;
    for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const item of docs.slice(i, i + BATCH_LIMIT)) {
        // As configurações vivem em settings/{uid}: o ID do arquivo é
        // remapeado para a conta atual.
        const docId = name === "settings" ? uid : item.id;
        const ref = doc(db, name, docId);
        // Dinheiro é normalizado para centavos na importação: backups
        // antigos (reais com decimais) são convertidos e os campos legados
        // não voltam para o banco.
        let payload: Record<string, unknown>;
        if (name === "products") {
          payload = productToFirestore(productFromFirestore(item.data, item.id), uid);
        } else if (name === "transactions") {
          payload = transactionToFirestore(
            transactionFromFirestore(item.data, item.id),
            uid
          );
        } else if (name === "creditPayments") {
          payload = creditPaymentToFirestore(
            creditPaymentFromFirestore(item.data, item.id),
            uid
          );
        } else if (name === "fiadoCharges") {
          payload = fiadoChargeToFirestore(
            fiadoChargeFromFirestore(item.data, item.id),
            uid
          );
        } else if (name === "settings") {
          payload = shopSettingsToFirestore(
            shopSettingsFromFirestore(item.data, uid),
            uid
          );
        } else if (name === "orders") {
          payload = orderToFirestore(orderFromFirestore(item.data, item.id), uid);
        } else if (name === "moneyTransfers") {
          payload = moneyTransferToFirestore(
            moneyTransferFromFirestore(item.data, item.id),
            uid
          );
        } else if (name === "orderPayments") {
          payload = orderPaymentToFirestore(
            orderPaymentFromFirestore(item.data, item.id),
            uid
          );
        } else {
          payload = { ...item.data, userId: uid };
        }
        assertNoUndefined(payload, name);
        batch.set(ref, payload);
      }
      await batch.commit();
      imported[name] += Math.min(BATCH_LIMIT, docs.length - i);
    }
  }

  // Fechamentos: a trava e os fechamentos vão no primeiro lote (as
  // regras conferem a trava ao criar o fechamento); as correções
  // depois, com os fechamentos já gravados. IDs de fechamento e da
  // trava são remapeados para a conta atual.
  imported.cashClosings = 0;
  imported.cashClosingCorrections = 0;
  imported.cashClosingLocks = 0;
  const closings = backup.collections.cashClosings;
  const corrections = backup.collections.cashClosingCorrections;
  const locks = backup.collections.cashClosingLocks;
  if (closings.length > 0 || corrections.length > 0 || locks.length > 0) {
    const remapClosingId = (oldId: string): string => {
      const date = oldId.split("__").at(-1) ?? "";
      return cashClosingDocId(uid, date);
    };
    const closingWrites = closings.map((item) => {
      const date =
        typeof item.data.date === "string"
          ? item.data.date
          : (item.id.split("__").at(-1) ?? "");
      const newId = cashClosingDocId(uid, date);
      const payload = cashClosingToFirestore(
        cashClosingFromFirestore(item.data, newId),
        uid
      );
      assertNoUndefined(payload, "cashClosings");
      return { ref: doc(db, "cashClosings", newId), payload };
    });
    const lockWrites = locks.map((item) => {
      const lockedThrough =
        typeof item.data.lockedThrough === "string"
          ? item.data.lockedThrough
          : "";
      const payload: Record<string, unknown> = {
        userId: uid,
        lockedThrough,
        updatedAt: new Date().toISOString(),
      };
      if (typeof item.data.lastCorrectionId === "string") {
        payload.lastCorrectionId = item.data.lastCorrectionId;
      }
      assertNoUndefined(payload, "cashClosingLocks");
      return { ref: doc(db, "cashClosingLocks", uid), payload };
    });
    const firstBatchWrites = [...lockWrites, ...closingWrites];
    for (let i = 0; i < firstBatchWrites.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const write of firstBatchWrites.slice(i, i + BATCH_LIMIT)) {
        batch.set(write.ref, write.payload);
      }
      await batch.commit();
    }
    imported.cashClosings = closings.length;
    imported.cashClosingLocks = locks.length;

    for (let i = 0; i < corrections.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const item of corrections.slice(i, i + BATCH_LIMIT)) {
        const affected = Array.isArray(item.data.affectedClosingIds)
          ? item.data.affectedClosingIds
              .filter((v): v is string => typeof v === "string")
              .map(remapClosingId)
          : [];
        const payload: Record<string, unknown> = {
          ...item.data,
          userId: uid,
          affectedClosingIds: affected,
        };
        assertNoUndefined(payload, "cashClosingCorrections");
        batch.set(doc(db, "cashClosingCorrections", item.id), payload);
      }
      await batch.commit();
      imported.cashClosingCorrections += Math.min(
        BATCH_LIMIT,
        corrections.length - i
      );
    }
  }

  return { imported };
}

/** Dispara o download do backup como arquivo JSON. */
export function downloadBackup(backup: BackupFile, fileName: string): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}
