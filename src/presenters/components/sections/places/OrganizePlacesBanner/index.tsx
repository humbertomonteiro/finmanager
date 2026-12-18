// Banner "Organizar lugares": aparece no Início e nas Transações
// quando ainda há lançamentos sem lugar do dinheiro.
import React, { useMemo } from "react";
import type { MoneyEntries } from "../../../../../domain/services/moneyPlaces";
import { organizeProgress } from "../../../../../domain/services/organizePlaces";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import styles from "./organizePlacesBanner.module.css";

interface OrganizePlacesBannerProps {
  entries: MoneyEntries;
  onOpen: () => void;
}

export const OrganizePlacesBanner: React.FC<OrganizePlacesBannerProps> = ({
  entries,
  onOpen,
}) => {
  const progress = useMemo(() => organizeProgress(entries), [entries]);

  if (progress.unorganizedCount === 0) return null;

  const percent =
    progress.totalMovements > 0
      ? Math.round((progress.organizedCount / progress.totalMovements) * 100)
      : 100;

  return (
    <button
      type="button"
      className={styles.banner}
      onClick={onOpen}
      aria-label={`Organizar lugares: ${formatCount(progress.unorganizedCount)} lançamentos sem lugar`}
    >
      <span className={styles.main}>
        <span className={styles.title}>
          {formatCount(progress.unorganizedCount)}{" "}
          {progress.unorganizedCount === 1
            ? "lançamento sem lugar"
            : "lançamentos sem lugar"}{" "}
          — Organizar
        </span>
        <span className={styles.meta}>
          {formatCount(progress.organizedCount)} de{" "}
          {formatCount(progress.totalMovements)} organizados ·{" "}
          {formatCurrency(progress.unorganizedNetCents)} ainda sem lugar
        </span>
        <span
          className={styles.track}
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progresso da organização"
        >
          <span className={styles.fill} style={{ width: `${percent}%` }} />
        </span>
      </span>
      <span className={styles.chevron} aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="9 6 15 12 9 18" />
        </svg>
      </span>
    </button>
  );
};
