/**
 * Datas civis (YYYY-MM-DD) no fuso da loja.
 *
 * A data de um lançamento é um dia do calendário, não um instante:
 * gravar "2026-12-15" evita que um lançamento da noite caia no dia
 * vizinho por causa de fuso. Valores legados (ISO com hora, Timestamp)
 * são convertidos para o dia civil em America/Fortaleza na leitura.
 */

export const STORE_TIME_ZONE = "America/Fortaleza";

const CIVIL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCivilDate(value: unknown): value is string {
  if (typeof value !== "string" || !CIVIL_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function assertCivilDate(value: string, field = "data"): string {
  if (!isCivilDate(value)) {
    throw new Error(`A ${field} precisa ser uma data válida (AAAA-MM-DD).`);
  }
  return value;
}

/** Dia civil de hoje no fuso da loja. */
export function todayCivilDate(now = new Date()): string {
  return civilDateFromInstant(now);
}

/** Converte um instante para o dia civil correspondente na loja. */
export function civilDateFromInstant(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Normaliza qualquer valor de data vindo do Firestore/backup para dia civil.
 * Texto "AAAA-MM-DD" é usado como está; instantes ISO/Timestamp viram o
 * dia civil na loja. Retorna null quando não dá para interpretar.
 */
export function toCivilDate(value: unknown): string | null {
  if (isCivilDate(value)) return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : civilDateFromInstant(value);
  }
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : civilDateFromInstant(date);
  }
  if (value && typeof value === "object") {
    const v = value as {
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
      _seconds?: number;
      _nanoseconds?: number;
    };
    if (typeof v.toDate === "function") return civilDateFromInstant(v.toDate());
    const seconds = v.seconds ?? v._seconds;
    if (typeof seconds === "number") {
      const nanos = v.nanoseconds ?? v._nanoseconds ?? 0;
      return civilDateFromInstant(new Date(seconds * 1000 + Math.floor(nanos / 1e6)));
    }
  }
  return null;
}

/**
 * Date representativo do dia civil (meio-dia UTC), para exibições que
 * ainda trabalham com Date sem deslocar o dia no fuso da loja.
 */
export function civilDateToDate(civil: string): Date {
  assertCivilDate(civil);
  const [year, month, day] = civil.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function formatCivilDate(civil: string | undefined | null): string {
  if (!civil || !isCivilDate(civil)) return "—";
  const [year, month, day] = civil.split("-");
  return `${day}/${month}/${year}`;
}

export function addDaysCivil(civil: string, days: number): string {
  const date = civilDateToDate(civil);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfMonthCivil(civil: string): string {
  assertCivilDate(civil);
  return `${civil.slice(0, 8)}01`;
}

/** Último dia civil do mês da data (vencimento padrão do fiado). */
export function endOfMonthCivil(civil: string): string {
  assertCivilDate(civil);
  const [year, month] = civil.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${civil.slice(0, 8)}${String(lastDay).padStart(2, "0")}`;
}

/** Diferença em dias civis: positivo quando `to` está depois de `from`. */
export function diffDaysCivil(from: string, to: string): number {
  const fromMs = civilDateToDate(from).getTime();
  const toMs = civilDateToDate(to).getTime();
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function monthKeyCivil(civil: string): string {
  assertCivilDate(civil);
  return civil.slice(0, 7);
}

export interface CivilPeriod {
  startCivil?: string;
  endCivil?: string;
}

export function civilInPeriod(civil: string, period?: CivilPeriod): boolean {
  if (!period) return true;
  if (period.startCivil && civil < period.startCivil) return false;
  if (period.endCivil && civil > period.endCivil) return false;
  return true;
}
