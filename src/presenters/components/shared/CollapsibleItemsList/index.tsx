// Lista de itens com subtotal por linha, recolhida quando é longa.
// Acima do limite, mostra os primeiros itens e um botão grande
// "Ver todos os N itens" que expande no toque.
import React, { useState } from "react";
import { FaChevronDown, FaChevronUp } from "react-icons/fa6";
import { formatCurrency } from "../../../../utils/formatCurrency";
import { ITEMS_COLLAPSE_LIMIT } from "../../../../utils/itemsPreview";
import styles from "./collapsibleItemsList.module.css";

export interface CollapsibleItemRow {
  label: string;
  subtotalCents: number;
}

interface CollapsibleItemsListProps {
  rows: CollapsibleItemRow[];
  /** Itens visíveis antes de expandir. Padrão: ITEMS_COLLAPSE_LIMIT. */
  limit?: number;
  /** Linha final opcional (ex.: total), sempre visível. */
  footer?: React.ReactNode;
}

export const CollapsibleItemsList: React.FC<CollapsibleItemsListProps> = ({
  rows,
  limit = ITEMS_COLLAPSE_LIMIT,
  footer,
}) => {
  const [expanded, setExpanded] = useState(false);
  const collapsible = rows.length > limit;
  const visibleRows = expanded || !collapsible ? rows : rows.slice(0, limit);
  const hiddenCount = rows.length - limit;

  return (
    <div>
      {visibleRows.map((row, i) => (
        <div key={i} className="fm-kv">
          <span className="fm-kv-label">{row.label}</span>
          <span className="fm-kv-value">{formatCurrency(row.subtotalCents)}</span>
        </div>
      ))}

      {collapsible && (
        <button
          type="button"
          className={styles.toggleBtn}
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? (
            <>
              Mostrar menos <FaChevronUp aria-hidden />
            </>
          ) : (
            <>
              Ver todos os {rows.length} itens (+{hiddenCount}){" "}
              <FaChevronDown aria-hidden />
            </>
          )}
        </button>
      )}

      {footer}
    </div>
  );
};
