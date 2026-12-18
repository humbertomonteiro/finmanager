// src/presenters/components/sections/transaction/TransactionItemsList/index.tsx
// Itens do lançamento com steppers grandes e aviso de estoque em texto.
import React from "react";
import { FaMinus, FaPlus, FaXmark } from "react-icons/fa6";
import { TransactionItem } from "../../../../../domain/entities/Transaction";
import { Product } from "../../../../../domain/entities/Product";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import styles from "./transactionItemsList.module.css";

interface TransactionItemsListProps {
  items: TransactionItem[];
  products: Product[];
  transactionType: "sale" | "purchase" | "aporte";
  onUpdateQuantity: (index: number, newQty: number) => void;
  onRemoveItem: (index: number) => void;
  /** Mantido por compatibilidade; os preços exibidos são os da base (sem acréscimo). */
  applyCreditMarkup?: boolean;
  /** Quantidades já reservadas pela transação em edição, por produto. */
  reservedQuantities?: Map<string, number>;
}

export const TransactionItemsList: React.FC<TransactionItemsListProps> = ({
  items,
  products,
  transactionType,
  onUpdateQuantity,
  onRemoveItem,
  reservedQuantities,
}) => {
  const getProduct = (id: string) => products.find((p) => p.id === id);

  const changeQty = (idx: number, delta: number) => {
    const newQty = items[idx].quantity + delta;
    if (newQty <= 0) onRemoveItem(idx);
    else onUpdateQuantity(idx, newQty);
  };

  const subtotalCents = items.reduce(
    (s, i) => s + i.quantity * i.unitPriceCents,
    0
  );
  const totalQty = items.reduce((s, i) => s + i.quantity, 0);

  if (items.length === 0) return null;

  return (
    <div className={styles.wrapper}>
      <div className={styles.header}>
        <span className={styles.headerTitle}>
          {formatCount(items.length)}{" "}
          {items.length === 1 ? "item" : "itens"} · {formatCount(totalQty)}{" "}
          un.
        </span>
        <span className={styles.headerSubtotal}>
          {formatCurrency(subtotalCents)}
        </span>
      </div>

      <div className={styles.list}>
        {items.map((item, i) => {
          const product = getProduct(item.productId);
          const lineTotalCents = item.quantity * item.unitPriceCents;
          const reserved = reservedQuantities?.get(item.productId) ?? 0;
          const available = (product?.stock ?? 0) + reserved;
          const stockOk =
            transactionType !== "sale" || !product || available >= item.quantity;

          return (
            <div
              key={`${item.productId}-${i}`}
              className={`${styles.row} ${!stockOk ? styles.rowWarning : ""}`}
            >
              <div className={styles.info}>
                <div className={styles.name}>{item.name}</div>
                <div className={styles.meta}>
                  <span>{formatCurrency(item.unitPriceCents)} por unidade</span>
                  {product && stockOk && (
                    <span>Estoque: {formatCount(available)}</span>
                  )}
                </div>
                {product && !stockOk && (
                  <span className="fm-pill fm-pill-red">
                    Estoque insuficiente: só há {formatCount(available)}
                  </span>
                )}
              </div>

              <div className={styles.controls}>
                <div className="fm-stepper">
                  <button
                    type="button"
                    className="fm-stepper-btn"
                    onClick={() => changeQty(i, -1)}
                    aria-label={`Diminuir quantidade de ${item.name}`}
                  >
                    <FaMinus aria-hidden />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="fm-stepper-input"
                    value={item.quantity}
                    min={1}
                    onChange={(e) => {
                      const v = parseInt(e.target.value);
                      if (!isNaN(v) && v > 0) onUpdateQuantity(i, v);
                    }}
                    aria-label={`Quantidade de ${item.name}`}
                  />
                  <button
                    type="button"
                    className="fm-stepper-btn"
                    onClick={() => changeQty(i, 1)}
                    aria-label={`Aumentar quantidade de ${item.name}`}
                  >
                    <FaPlus aria-hidden />
                  </button>
                </div>
                <span className={styles.total}>
                  {formatCurrency(lineTotalCents)}
                </span>
                <button
                  type="button"
                  className={styles.removeBtn}
                  onClick={() => onRemoveItem(i)}
                  aria-label={`Remover ${item.name}`}
                  title="Remover item"
                >
                  <FaXmark aria-hidden />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
