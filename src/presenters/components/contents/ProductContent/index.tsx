// src/presenters/components/contents/ProductContent/index.tsx
import { useState, useMemo } from "react";
import { useProduct } from "../../../contexts/ProductContext";
import { ActiveViewProps, type EditingData } from "../../../pages/Dashboard";
import { formatCurrency } from "../../../../utils/formatCurrency";
import { formatCount } from "../../../../utils/formatNumber";
import { normalizeNameKey } from "../../../../domain/services/fiado";
import ProductCard from "../../sections/product/ProductCard";
import { EmptyState } from "../../shared/EmptyState";
import styles from "./productContent.module.css";

interface ProductContentProps {
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
}

type StockFilter = "" | "low" | "out" | "ok";

const STOCK_CHIPS: { id: StockFilter; label: string }[] = [
  { id: "", label: "Todos" },
  { id: "low", label: "Acabando (0–5)" },
  { id: "out", label: "Sem estoque" },
  { id: "ok", label: "Em estoque" },
];

export default function ProductContent({
  handleActiveView,
}: ProductContentProps) {
  const { products } = useProduct();
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState<StockFilter>("");
  const [sortBy, setSortBy] = useState("name");

  const displayed = useMemo(() => {
    let list = [...products];

    if (search.trim()) {
      const q = normalizeNameKey(search);
      const digits = search.replace(/\D/g, "");
      list = list.filter(
        (p) =>
          normalizeNameKey(p.name).includes(q) ||
          (digits !== "" && String(p.code).includes(digits)) ||
          normalizeNameKey(p.supplier || "").includes(q)
      );
    }

    if (stockFilter === "ok") list = list.filter((p) => (p.stock ?? 0) > 5);
    if (stockFilter === "low") list = list.filter((p) => (p.stock ?? 0) <= 5);
    if (stockFilter === "out") list = list.filter((p) => (p.stock ?? 0) === 0);

    if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === "stock")
      list.sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
    if (sortBy === "price") list.sort((a, b) => b.salePriceCents - a.salePriceCents);
    if (sortBy === "profit")
      list.sort(
        (a, b) => b.salePriceCents - b.costPriceCents - (a.salePriceCents - a.costPriceCents)
      );
    if (sortBy === "margin") {
      list.sort((a, b) => {
        const ma =
          a.costPriceCents > 0 ? (a.salePriceCents - a.costPriceCents) / a.costPriceCents : 0;
        const mb =
          b.costPriceCents > 0 ? (b.salePriceCents - b.costPriceCents) / b.costPriceCents : 0;
        return mb - ma;
      });
    }

    return list;
  }, [products, search, stockFilter, sortBy]);

  // Resumo (sempre sobre o catálogo inteiro)
  const totalStockUnits = products.reduce((s, p) => s + (p.stock ?? 0), 0);
  const stockValue = products.reduce(
    (s, p) => s + p.costPriceCents * (p.stock ?? 0),
    0
  );
  const lowStock = products.filter((p) => (p.stock ?? 0) <= 5).length;
  const outOfStock = products.filter((p) => (p.stock ?? 0) === 0).length;
  const displayedValue = displayed.reduce(
    (s, p) => s + p.costPriceCents * (p.stock ?? 0),
    0
  );

  const hasFilter = search.trim() !== "" || stockFilter !== "";
  const clearFilters = () => {
    setSearch("");
    setStockFilter("");
  };

  return (
    <div className={styles.container}>
      {/* Faixa de resumo */}
      {products.length > 0 && (
        <div className={styles.summaryGrid}>
          <div className={styles.stat}>
            <span className={styles.statVal}>{formatCount(products.length)}</span>
            <span className={styles.statLbl}>Total de produtos</span>
            <span className={styles.statSub}>{formatCount(totalStockUnits)} un. em estoque</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statVal}>{formatCurrency(stockValue)}</span>
            <span className={styles.statLbl}>Valor em estoque</span>
            <span className={styles.statSub}>pelo preço de custo</span>
          </div>
          <button
            type="button"
            className={`${styles.stat} ${styles.statBtn}`}
            onClick={() => setStockFilter(stockFilter === "low" ? "" : "low")}
            aria-pressed={stockFilter === "low"}
          >
            <span className={`${styles.statVal} ${lowStock > 0 ? styles.amber : ""}`}>
              {formatCount(lowStock)}
            </span>
            <span className={styles.statLbl}>Acabando (0–5 un.)</span>
            <span className={styles.statSub}>toque para filtrar</span>
          </button>
          <button
            type="button"
            className={`${styles.stat} ${styles.statBtn}`}
            onClick={() => setStockFilter(stockFilter === "out" ? "" : "out")}
            aria-pressed={stockFilter === "out"}
          >
            <span className={`${styles.statVal} ${outOfStock > 0 ? styles.red : ""}`}>
              {formatCount(outOfStock)}
            </span>
            <span className={styles.statLbl}>Sem estoque</span>
            <span className={styles.statSub}>toque para filtrar</span>
          </button>
        </div>
      )}

      {/* Busca e filtros */}
      <div className={styles.filterBar}>
        <div className="fm-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="search"
            placeholder="Buscar por nome, código ou fornecedor..."
            aria-label="Buscar produto"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="fm-search-clear" onClick={() => setSearch("")} aria-label="Limpar busca">
              ×
            </button>
          )}
        </div>

        <div className={styles.filterRow}>
          <div className="fm-chips" role="group" aria-label="Filtrar por estoque">
            {STOCK_CHIPS.map((chip) => (
              <button
                key={chip.id || "todos"}
                type="button"
                className={`fm-chip ${stockFilter === chip.id ? "fm-chip-active" : ""}`}
                aria-pressed={stockFilter === chip.id}
                onClick={() => setStockFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>
          <select
            className={styles.select}
            aria-label="Ordenar produtos"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="name">Ordenar: Nome A-Z</option>
            <option value="stock">Ordenar: Menor estoque</option>
            <option value="price">Ordenar: Maior preço</option>
            <option value="profit">Ordenar: Maior lucro</option>
            <option value="margin">Ordenar: Maior margem</option>
          </select>
        </div>

        {hasFilter && (
          <div className="fm-chips" aria-label="Filtros ativos">
            {search.trim() && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setSearch("")}>
                Busca: “{search.trim()}” ×
              </button>
            )}
            {stockFilter && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setStockFilter("")}>
                {STOCK_CHIPS.find((c) => c.id === stockFilter)?.label} ×
              </button>
            )}
          </div>
        )}
      </div>

      {/* Totais do filtro */}
      <div className="fm-totalsbar" role="status">
        <span>
          <strong>{formatCount(displayed.length)}</strong>{" "}
          {displayed.length === 1 ? "produto" : "produtos"}
        </span>
        <span>
          Valor em estoque <strong>{formatCurrency(displayedValue)}</strong>
        </span>
      </div>

      {/* Lista */}
      {displayed.length === 0 ? (
        hasFilter ? (
          <EmptyState
            variant="no-results"
            title="Nenhum produto encontrado"
            text={
              search.trim()
                ? `Nada para “${search.trim()}”. Limpe a busca ou cadastre o produto.`
                : "Nenhum produto com esse filtro de estoque."
            }
            actionLabel="Limpar busca"
            onAction={clearFilters}
            secondaryLabel="Cadastrar produto"
            onSecondary={() => handleActiveView("new-product")}
          />
        ) : (
          <EmptyState
            variant="first"
            title="Nenhum produto cadastrado"
            text="Cadastre o primeiro produto para começar a vender."
            actionLabel="Cadastrar produto"
            onAction={() => handleActiveView("new-product")}
          />
        )
      ) : (
        <div className="fm-list">
          {displayed.map((p) => (
            <div key={p.id} className="fm-list-item">
              <ProductCard product={p} handleActiveView={handleActiveView} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
