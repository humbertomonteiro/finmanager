// src/presenters/components/shared/EmptyState/index.tsx
// Estado vazio desenhado: ícone, título, texto e uma ação.
// Variantes: primeiro uso, sem resultados, concluído.
import React from "react";
import styles from "./emptyState.module.css";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  text?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  variant?: "first" | "no-results" | "done";
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  text,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  variant = "first",
}) => {
  return (
    <div className={`${styles.empty} ${variant === "done" ? styles.done : ""}`}>
      <div className={styles.icon} aria-hidden="true">
        {icon ?? (
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            {variant === "done" ? (
              <polyline points="20 6 9 17 4 12" />
            ) : (
              <>
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.35-4.35" />
              </>
            )}
          </svg>
        )}
      </div>
      <div className={styles.title}>{title}</div>
      {text && <p className={styles.text}>{text}</p>}
      {(actionLabel || secondaryLabel) && (
        <div className={styles.actions}>
          {actionLabel && onAction && (
            <button type="button" className="fm-btn fm-btn-primary" onClick={onAction}>
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondary && (
            <button type="button" className="fm-btn fm-btn-secondary" onClick={onSecondary}>
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
