import { useId, useState, type ReactNode } from "react";
import styles from "./collapsibleSection.module.css";

/**
 * Seção recolhível: o cabeçalho (sempre visível) traz o título e o
 * resumo essencial do bloco — ex.: o total — e o detalhe abre ao
 * tocar. Fundos separados: cabeçalho em surface-2, corpo em surface-1.
 */
export interface CollapsibleSectionProps {
  title: string;
  /** Resumo essencial sempre visível no cabeçalho (ex.: total do bloco). */
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  summary,
  defaultOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  return (
    <section className={styles.block} aria-label={title}>
      <button
        type="button"
        className={styles.head}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.title}>{title}</span>
        <span className={styles.headSide}>
          {summary && <span className={styles.summary}>{summary}</span>}
          <span className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </span>
      </button>
      {open && (
        <div id={bodyId} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  );
};
