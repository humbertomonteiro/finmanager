// src/presenters/components/sections/product/ProductCard/index.tsx
// Linha de produto: nome, pill de estoque e preço; detalhe ao tocar.
import { useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { Product } from "../../../../../domain/entities/Product";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount, formatPercent } from "../../../../../utils/formatNumber";
import { useProduct } from "../../../../contexts/ProductContext";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./productCard.module.css";
import { MdEdit, MdDelete } from "react-icons/md";

interface ProductCardProps {
  product: Product;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
}

export default function ProductCard({
  product,
  handleActiveView,
}: ProductCardProps) {
  const { deleteProduct } = useProduct();
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const profit = product.salePriceCents - product.costPriceCents;
  const margin =
    product.costPriceCents > 0 ? (profit / product.costPriceCents) * 100 : 0;

  const stock = product.stock ?? 0;
  const stockPill =
    stock === 0
      ? { label: "Acabou", className: "fm-pill-red" }
      : stock <= 5
        ? { label: `Restam ${formatCount(stock)}`, className: "fm-pill-amber" }
        : { label: `${formatCount(stock)} un.`, className: "fm-pill-neutral" };

  const handleDelete = async () => {
    if (!confirm(`Excluir "${product.name}"? Esta ação não pode ser desfeita.`))
      return;
    setDeleting(true);
    try {
      await deleteProduct(product.id!);
    } catch (err) {
      alert(`Erro: ${errorMessage(err)}`);
    } finally {
      setDeleting(false);
    }
  };

  const metaParts = [`#${product.code}`];
  if (product.supplier && product.supplier !== "Desconhecido") {
    metaParts.push(product.supplier);
  }

  return (
    <div>
      <button
        type="button"
        className="fm-row"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="fm-row-main">
          <span className="fm-row-title">{product.name}</span>
          <span className="fm-row-meta">{metaParts.join(" · ")}</span>
        </span>
        <span className="fm-row-side">
          <span className="fm-row-value">{formatCurrency(product.salePriceCents)}</span>
          <span className={`fm-pill ${stockPill.className}`}>{stockPill.label}</span>
        </span>
      </button>

      {expanded && (
        <div className="fm-detail">
          {product.description && (
            <div className="fm-detail-desc">{product.description}</div>
          )}
          <div className="fm-pairs">
            <div>
              <div className="fm-pair-label">Custo</div>
              <div className="fm-pair-value">{formatCurrency(product.costPriceCents)}</div>
            </div>
            <div>
              <div className="fm-pair-label">Venda</div>
              <div className="fm-pair-value">{formatCurrency(product.salePriceCents)}</div>
            </div>
            <div>
              <div className="fm-pair-label">Lucro unitário</div>
              <div className={`fm-pair-value ${profit >= 0 ? styles.profit : styles.loss}`}>
                {formatCurrency(profit)} ({formatPercent(margin)})
              </div>
            </div>
            <div>
              <div className="fm-pair-label">Estoque</div>
              <div className="fm-pair-value">{formatCount(stock)} un.</div>
            </div>
            <div>
              <div className="fm-pair-label">Fornecedor</div>
              <div className="fm-pair-value">
                {product.supplier && product.supplier !== "Desconhecido"
                  ? product.supplier
                  : "Não informado"}
              </div>
            </div>
            <div>
              <div className="fm-pair-label">Código</div>
              <div className="fm-pair-value">#{product.code}</div>
            </div>
          </div>
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              onClick={() => handleActiveView("new-product", product)}
            >
              <MdEdit /> Editar
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-danger-text"
              onClick={handleDelete}
              disabled={deleting}
            >
              <MdDelete /> {deleting ? "Excluindo…" : "Excluir"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
