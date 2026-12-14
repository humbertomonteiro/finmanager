/**
 * Dono dos dados: todo documento carrega `userId` e só o dono acessa.
 * Os repositórios recebem um provedor de UID (a sessão atual) e recusam
 * qualquer operação sem login ou sobre documento de outra conta.
 * As regras do Firestore (firestore.rules) aplicam a mesma trava no servidor.
 */
export type UidProvider = () => string | null;

export function requireUid(getUid: UidProvider): string {
  const uid = getUid();
  if (!uid) {
    throw new Error("Você precisa estar logado para acessar os dados.");
  }
  return uid;
}

export function assertOwned(
  data: Record<string, unknown> | undefined,
  uid: string
): void {
  if (!data || data.userId !== uid) {
    throw new Error("Registro não encontrado para esta conta.");
  }
}

export function cleanObject<T extends Record<string, unknown>>(
  obj: T
): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && v !== null)
  ) as Partial<T>;
}

/**
 * Converte valores de data vindos do Firestore (Timestamp, texto ISO,
 * número ou mapa {seconds, nanoseconds} de um backup JSON) para Date.
 */
export function parseDateValue(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  if (value && typeof value === "object") {
    const v = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number };
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v.seconds === "number") {
      return new Date(v.seconds * 1000 + Math.floor((v.nanoseconds ?? 0) / 1e6));
    }
  }
  return new Date();
}
