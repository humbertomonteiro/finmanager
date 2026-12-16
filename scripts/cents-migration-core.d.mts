/** Tipos do núcleo puro da migração para centavos (scripts/cents-migration-core.mjs). */

export interface LegacyConversion {
  cents: number;
  exact: boolean;
}

export interface NonExactConversion {
  field: string;
  from: number;
  toCents: number;
}

export interface ProductTransformReport {
  nonExact: NonExactConversion[];
  problems: string[];
}

export interface TransactionTransformReport {
  nonExact: NonExactConversion[];
  problems: string[];
  warnings: string[];
  creditValueAdjusted: boolean;
  valueAdjusted: boolean;
  valueDeltaCents: number;
  costBackfills: number;
  missingProducts: string[];
}

export interface TransformResult<Report> {
  set: Record<string, unknown> & { items?: Array<Record<string, unknown>> } | null;
  remove: string[];
  report: Report;
}

export function calculateMarkupCents(baseCents: number, percentage?: number): number;
export function convertLegacyMoneyToCents(value: number): LegacyConversion | null;
export function toCivilDateString(value: unknown): string | null;
export function transformProduct(
  data: Record<string, unknown>
): TransformResult<ProductTransformReport> | null;
export function productCostCents(data: Record<string, unknown> | undefined): number | null;
export function transformTransaction(
  data: Record<string, unknown>,
  productsById?: Map<string, Record<string, unknown>>
): TransformResult<TransactionTransformReport> | null;
export function checkProduct(data: Record<string, unknown>): string[];
export function checkTransaction(
  data: Record<string, unknown>,
  productsById?: Map<string, Record<string, unknown>>
): { problems: string[]; warnings: string[] };
