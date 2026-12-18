/**
 * Formato do arquivo de backup do FinManager (JSON).
 * Funções puras de montagem/validação — testáveis sem Firestore.
 */

// Versão 2: dinheiro em centavos inteiros. A importação aceita a versão 1
// (reais com decimais) e converte para centavos ao gravar.
// Versão 3: fiado/WhatsApp — pagamentos de fiado, cobranças e configurações.
// Versão 4: pedidos da gráfica — pedidos e pagamentos de pedidos.
// Versão 5: fechamento de caixa — fechamentos, correções e a trava do dia.
// Versão 6: lugares do dinheiro — movimentações (depósitos/liquidações) e
// conferência da conta no fechamento.
export const BACKUP_VERSION = 6;

export const BACKUP_COLLECTIONS = [
  "products",
  "customers",
  "transactions",
  "categories",
  "creditPayments",
  "fiadoCharges",
  "settings",
  "orders",
  "orderPayments",
  "cashClosings",
  "cashClosingCorrections",
  "cashClosingLocks",
  "moneyTransfers",
] as const;

export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

export interface BackupDocument {
  id: string;
  data: Record<string, unknown>;
}

export interface BackupFile {
  app: "finmanager";
  version: number;
  exportedAt: string;
  collections: Record<BackupCollection, BackupDocument[]>;
}

export function buildBackup(
  collections: Record<BackupCollection, BackupDocument[]>,
  exportedAt = new Date()
): BackupFile {
  return {
    app: "finmanager",
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    collections,
  };
}

export function backupCounts(
  backup: BackupFile
): Record<BackupCollection, number> {
  return Object.fromEntries(
    BACKUP_COLLECTIONS.map((name) => [name, backup.collections[name].length])
  ) as Record<BackupCollection, number>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Valida um JSON de backup. Lança erro em pt-BR se o arquivo não for
 * um backup válido do FinManager. Nunca confia em `userId` vindo do
 * arquivo: a importação sempre grava o dono da sessão atual.
 */
export function parseBackup(jsonText: string): BackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Arquivo inválido: não é um JSON válido.");
  }

  if (!isRecord(parsed)) {
    throw new Error("Arquivo inválido: formato de backup não reconhecido.");
  }
  if (parsed.app !== "finmanager") {
    throw new Error("Este arquivo não é um backup do FinManager.");
  }
  if (typeof parsed.version !== "number" || parsed.version > BACKUP_VERSION) {
    throw new Error(
      "Backup de uma versão mais nova do FinManager. Atualize o sistema antes de importar."
    );
  }
  if (!isRecord(parsed.collections)) {
    throw new Error("Backup sem as coleções de dados.");
  }

  const collections = {} as Record<BackupCollection, BackupDocument[]>;
  for (const name of BACKUP_COLLECTIONS) {
    const raw = parsed.collections[name];
    if (raw === undefined) {
      collections[name] = [];
      continue;
    }
    if (!Array.isArray(raw)) {
      throw new Error(`Backup inválido: a coleção "${name}" está corrompida.`);
    }
    collections[name] = raw.map((doc, index) => {
      if (!isRecord(doc) || typeof doc.id !== "string" || !doc.id || !isRecord(doc.data)) {
        throw new Error(
          `Backup inválido: documento ${index + 1} de "${name}" está corrompido.`
        );
      }
      return { id: doc.id, data: doc.data };
    });
  }

  return {
    app: "finmanager",
    version: parsed.version,
    exportedAt:
      typeof parsed.exportedAt === "string"
        ? parsed.exportedAt
        : new Date().toISOString(),
    collections,
  };
}

export function backupFileName(date = new Date()): string {
  const stamp = date.toISOString().slice(0, 10);
  return `finmanager-backup-${stamp}.json`;
}
