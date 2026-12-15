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
  assertNoUndefined,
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
 */
export async function importAccountData(
  uid: string,
  backup: BackupFile
): Promise<ImportResult> {
  const imported = {} as Record<BackupCollection, number>;
  const BATCH_LIMIT = 400;

  for (const name of BACKUP_COLLECTIONS) {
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
