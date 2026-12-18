// src/presenters/components/sections/product/ProductSearchInput/index.tsx
// Busca de produto com cadastro rápido inline: insensível a acentos, por
// nome/código/fornecedor, recentes primeiro com o campo vazio.
import React, { useState, useMemo, useRef, useEffect } from "react";
import { FaCheck, FaMagnifyingGlass, FaPlus } from "react-icons/fa6";
import { Product } from "../../../../../domain/entities/Product";
import {
  findProductByName,
  searchProducts,
} from "../../../../../domain/services/productSearch";
import { tryParseMoneyToCents, moneyCentsToInput } from "../../../../../domain/money";
import { PricingAssistant } from "../../pricing/PricingAssistant";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { errorMessage } from "../../../../../utils/errorMessage";
import styles from "./productSearchInput.module.css";

export interface NewProductInput {
  name: string;
  salePriceCents: number;
  costPriceCents: number;
  stock: number;
}

interface ProductSearchInputProps {
  products: Product[];
  onProductSelect: (product: Product) => void;
  type: "sale" | "purchase";
  /** IDs de produtos recentes (mais recente primeiro) para o campo vazio. */
  recentIds?: string[];
  /**
   * Cadastra um produto novo e devolve o produto criado (com id). Quando
   * presente, o seletor mostra a ação "Novo produto" com cadastro rápido
   * inline e já seleciona o produto, sem sair do formulário.
   */
  onCreateProduct?: (input: NewProductInput) => Promise<Product>;
  placeholder?: string;
}

export const ProductSearchInput: React.FC<ProductSearchInputProps> = ({
  products,
  onProductSelect,
  type,
  recentIds,
  onCreateProduct,
  placeholder = "Buscar por nome, código ou fornecedor…",
}) => {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(-1);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSalePrice, setNewSalePrice] = useState("");
  const [newCostPrice, setNewCostPrice] = useState("");
  const [newStock, setNewStock] = useState("0");
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const ignoreBlur = useRef(false);

  useEffect(() => {
    if (creating) nameRef.current?.focus();
  }, [creating]);

  const filtered = useMemo(
    () => searchProducts(products, term, { recentIds }),
    [products, term, recentIds]
  );

  const duplicate = useMemo(
    () => (creating ? findProductByName(products, newName) : undefined),
    [creating, products, newName]
  );

  const showCreateRow = !!onCreateProduct && !creating;
  const totalItems = filtered.length + (showCreateRow ? 1 : 0);
  const showRecentsHeader =
    !term.trim() && (recentIds?.length ?? 0) > 0 && filtered.length > 0;

  useEffect(() => {
    if (idx >= 0 && listRef.current) {
      const items = listRef.current.querySelectorAll("[data-item]");
      items[idx]?.scrollIntoView({ block: "nearest" });
    }
  }, [idx]);

  const select = (p: Product) => {
    onProductSelect(p);
    setTerm("");
    setOpen(false);
    setIdx(-1);
    setCreating(false);
    inputRef.current?.focus();
  };

  const startCreate = () => {
    setNewName(term.trim());
    setNewSalePrice("");
    setNewCostPrice("");
    setNewStock(type === "purchase" ? "1" : "0");
    setCreateError("");
    setCreating(true);
    setOpen(false);
    setIdx(-1);
  };

  const cancelCreate = () => {
    setCreating(false);
    setCreateError("");
    setOpen(true);
    inputRef.current?.focus();
  };

  const saveNewProduct = async () => {
    if (!onCreateProduct || saving) return;
    const name = newName.trim();
    if (name.length < 2) {
      setCreateError("Nome deve ter ao menos 2 caracteres.");
      return;
    }
    if (duplicate) {
      setCreateError(
        `Já existe um produto chamado "${duplicate.name}". Use o cadastrado.`
      );
      return;
    }
    const salePriceCents = tryParseMoneyToCents(newSalePrice);
    if (salePriceCents === null || salePriceCents <= 0) {
      setCreateError("Preço de venda deve ser maior que zero.");
      return;
    }
    const costPriceCents = tryParseMoneyToCents(newCostPrice);
    if (costPriceCents === null || costPriceCents <= 0) {
      setCreateError("Preço de custo deve ser maior que zero.");
      return;
    }
    if (salePriceCents < costPriceCents) {
      setCreateError("Preço de venda não pode ser menor que o preço de custo.");
      return;
    }
    const stock = Number(newStock);
    if (!Number.isSafeInteger(stock) || stock < 0) {
      setCreateError("Estoque inicial deve ser um número inteiro maior ou igual a 0.");
      return;
    }
    setSaving(true);
    setCreateError("");
    try {
      const created = await onCreateProduct({
        name,
        salePriceCents,
        costPriceCents,
        stock,
      });
      select(created);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key !== "Escape") setOpen(true);
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setIdx((i) => (i < totalItems - 1 ? i + 1 : 0));
        break;
      case "ArrowUp":
        e.preventDefault();
        setIdx((i) => (i > 0 ? i - 1 : totalItems - 1));
        break;
      case "Enter":
        e.preventDefault();
        if (idx >= 0 && idx < filtered.length) {
          select(filtered[idx]);
        } else if (idx === filtered.length && showCreateRow) {
          startCreate();
        }
        break;
      case "Escape":
        setOpen(false);
        setIdx(-1);
        break;
    }
  };

  const price = (p: Product) =>
    type === "sale" ? p.salePriceCents : p.costPriceCents;

  const stockPill = (p: Product) => {
    const s = p.stock ?? 0;
    if (s === 0) return <span className="fm-pill fm-pill-red">Acabou</span>;
    if (s <= 5)
      return (
        <span className="fm-pill fm-pill-amber">
          Restam {formatCount(s)}
        </span>
      );
    return (
      <span className="fm-pill fm-pill-neutral">{formatCount(s)} un.</span>
    );
  };

  const priceFields = [
    {
      key: "sale",
      label: "Preço de venda (R$)",
      ariaLabel: "Preço de venda do novo produto",
      value: newSalePrice,
      set: setNewSalePrice,
    },
    {
      key: "cost",
      label: "Custo (R$)",
      ariaLabel: "Custo do novo produto",
      value: newCostPrice,
      set: setNewCostPrice,
    },
  ];
  const orderedPriceFields =
    type === "purchase" ? [...priceFields].reverse() : priceFields;

  return (
    <div className={styles.wrapper}>
      <div className={`${styles.inputBox} ${open ? styles.inputBoxOpen : ""}`}>
        <FaMagnifyingGlass className={styles.searchIcon} aria-hidden />
        <input
          ref={inputRef}
          type="text"
          value={term}
          placeholder={placeholder}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
            setIdx(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            if (!ignoreBlur.current) setOpen(false);
            ignoreBlur.current = false;
          }}
          onKeyDown={handleKey}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label="Buscar produto"
        />
        {term && (
          <button
            type="button"
            className={styles.clearBtn}
            aria-label="Limpar busca de produto"
            onMouseDown={(e) => {
              e.preventDefault();
              setTerm("");
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>

      {creating && (
        <div
          className={styles.createPanel}
          onMouseDown={() => {
            ignoreBlur.current = true;
          }}
        >
          <div className={styles.createTitle}>Novo produto</div>
          <div>
            <label className="fm-field-label" htmlFor="new-product-name">
              Nome do produto
            </label>
            <input
              ref={nameRef}
              id="new-product-name"
              type="text"
              placeholder="Ex.: Caderno pautado"
              aria-label="Nome do novo produto"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className={styles.createGrid}>
            {orderedPriceFields.map((field) => (
              <div key={field.key}>
                <label
                  className="fm-field-label"
                  htmlFor={`new-product-${field.key}`}
                >
                  {field.label}
                </label>
                <input
                  id={`new-product-${field.key}`}
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  aria-label={field.ariaLabel}
                  value={field.value}
                  onChange={(e) => field.set(e.target.value)}
                />
              </div>
            ))}
            <div>
              <label className="fm-field-label" htmlFor="new-product-stock">
                Estoque inicial
              </label>
              <input
                id="new-product-stock"
                type="number"
                inputMode="numeric"
                min={0}
                aria-label="Estoque inicial do novo produto"
                value={newStock}
                onChange={(e) => setNewStock(e.target.value)}
              />
            </div>
          </div>
          {(tryParseMoneyToCents(newCostPrice) ?? 0) > 0 && (
            <PricingAssistant
              compact
              baseCostCents={tryParseMoneyToCents(newCostPrice) ?? 0}
              currentPriceCents={tryParseMoneyToCents(newSalePrice) ?? 0}
              onApplyPrice={(cents) => setNewSalePrice(moneyCentsToInput(cents))}
            />
          )}
          {duplicate && (
            <button
              type="button"
              className={styles.duplicateHint}
              onClick={() => select(duplicate)}
            >
              <FaCheck aria-hidden /> Já existe "{duplicate.name}" — tocar
              para usar esse produto
            </button>
          )}
          {createError && (
            <p className="fm-feedback fm-feedback-error" role="alert">
              {createError}
            </p>
          )}
          <div className={styles.createActions}>
            <button
              type="button"
              className="fm-btn fm-btn-ghost"
              onClick={cancelCreate}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              onClick={() => void saveNewProduct()}
              disabled={saving || newName.trim().length < 2}
            >
              {saving ? "Salvando…" : "Salvar e usar"}
            </button>
          </div>
        </div>
      )}

      {open && !creating && (
        <div
          ref={listRef}
          className={styles.dropdown}
          onMouseDown={() => {
            ignoreBlur.current = true;
          }}
        >
          {showRecentsHeader && (
            <div className={styles.listHeader}>Produtos recentes</div>
          )}
          {filtered.map((p, i) => (
            <button
              key={p.id}
              type="button"
              data-item
              className={`${styles.item} ${i === idx ? styles.itemActive : ""}`}
              onClick={() => select(p)}
              onMouseEnter={() => setIdx(i)}
              role="option"
              aria-selected={i === idx}
            >
              <span className={styles.itemMain}>
                <span className={styles.itemName}>{p.name}</span>
                <span className={styles.itemMeta}>
                  Código {p.code}
                  {p.supplier && p.supplier !== "Desconhecido"
                    ? ` · ${p.supplier}`
                    : ""}
                </span>
              </span>
              <span className={styles.itemSide}>
                {stockPill(p)}
                <span className={styles.itemPrice}>
                  {formatCurrency(price(p))}
                </span>
                <span className={styles.itemPriceLabel}>
                  {type === "sale" ? "venda" : "custo"}
                </span>
              </span>
            </button>
          ))}

          {filtered.length === 0 && (
            <div className={styles.noResults}>
              {term.trim()
                ? `Nenhum produto encontrado para "${term.trim()}"`
                : "Nenhum produto cadastrado ainda"}
            </div>
          )}

          {showCreateRow && (
            <button
              type="button"
              data-item
              className={`${styles.createOption} ${
                filtered.length === 0 ? styles.createOptionHighlight : ""
              } ${idx === filtered.length ? styles.itemActive : ""}`}
              onClick={startCreate}
              onMouseEnter={() => setIdx(filtered.length)}
              role="option"
              aria-selected={idx === filtered.length}
            >
              <FaPlus aria-hidden />
              {term.trim().length >= 2
                ? `Novo produto "${term.trim()}"`
                : "Novo produto"}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
