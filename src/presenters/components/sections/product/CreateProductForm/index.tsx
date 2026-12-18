// src/presenters/components/sections/product/CreateProductForm/index.tsx
// Cadastro de produto: essenciais primeiro, detalhes recolhíveis, prévia
// de lucro/margem e rodapé fixo com Salvar sempre visível.
import React, { useState, useEffect } from "react";
import { FaChevronDown, FaChevronUp } from "react-icons/fa6";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useProduct } from "../../../../contexts/ProductContext";
import { Product } from "../../../../../domain/entities/Product";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatPercent } from "../../../../../utils/formatNumber";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./createProductForm.module.css";

interface Props {
  product?: Product;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onClose?: () => void;
  /** Embutido no painel '+' (tipo Produto): sem cabeçalho próprio. */
  embedded?: boolean;
  /** Chamado após salvar no modo embutido (fecha e vai para Produtos). */
  onSaved?: () => void;
}

export const CreateProductForm: React.FC<Props> = ({
  product,
  handleActiveView,
  onClose,
  embedded = false,
  onSaved,
}) => {
  const { createProduct, updateProduct } = useProduct();

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [supplier, setSupplier] = useState("");
  const [description, setDesc] = useState("");
  const [costPrice, setCost] = useState("");
  const [salePrice, setSale] = useState("");
  const [stock, setStock] = useState("0");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);

  const isEditing = !!product;

  useEffect(() => {
    if (product) {
      setName(product.name);
      setCode(String(product.code || ""));
      setSupplier(product.supplier || "");
      setDesc(product.description || "");
      setCost(moneyCentsToInput(product.costPriceCents));
      setSale(moneyCentsToInput(product.salePriceCents));
      setStock(String(product.stock ?? 0));
      setDetailsOpen(true);
    }
  }, [product]);

  const costCents = tryParseMoneyToCents(costPrice) ?? 0;
  const saleCents = tryParseMoneyToCents(salePrice) ?? 0;
  const profitCents = saleCents - costCents;
  const marginPercent = costCents > 0 ? (profitCents / costCents) * 100 : null;
  const showProfit = costCents > 0 && saleCents > 0;

  const handleClose = () => {
    if (onClose) onClose();
    else handleActiveView("products");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (!name.trim() || name.trim().length < 2) throw new Error("Nome deve ter ao menos 2 caracteres.");
      const parsedCostCents = parseMoneyToCents(costPrice);
      const parsedSaleCents = parseMoneyToCents(salePrice);
      if (parsedCostCents <= 0) throw new Error("Preço de custo deve ser maior que zero.");
      if (parsedSaleCents <= 0) throw new Error("Preço de venda deve ser maior que zero.");
      if (parsedSaleCents < parsedCostCents) throw new Error("Preço de venda não pode ser menor que o preço de custo.");

      const stockNum = parseInt(stock) || 0;
      if (!Number.isSafeInteger(stockNum) || stockNum < 0) throw new Error("Estoque não pode ser negativo.");

      const newProduct = new Product({
        id: isEditing ? product!.id : undefined,
        userId: isEditing ? product!.userId : undefined,
        name: name.trim(),
        code: parseInt(code) || 0,
        costPriceCents: parsedCostCents,
        salePriceCents: parsedSaleCents,
        lastSalePriceCents: isEditing ? product!.lastSalePriceCents : undefined,
        supplier: supplier.trim() || null,
        description: description.trim() || undefined,
        stock: stockNum,
        createdAt: isEditing ? product!.createdAt : undefined,
      });

      if (isEditing) {
        await updateProduct(newProduct);
      } else {
        await createProduct(newProduct);
      }

      if (onSaved) onSaved();
      else handleClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className={styles.form} aria-label={isEditing ? "Editar produto" : "Novo produto"}>
      <div className={styles.body}>
        {!embedded && (
          <p className={styles.sub}>
            {isEditing
              ? "Atualize as informações do produto."
              : "Preencha os dados do produto."}
          </p>
        )}

        <div>
          <label className="fm-field-label" htmlFor="product-name">
            Nome do produto *
          </label>
          <input
            id="product-name"
            type="text"
            placeholder="Ex.: Refrigerante 2L"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className={styles.formRow}>
          <div>
            <label className="fm-field-label" htmlFor="product-sale-price">
              Preço de venda (R$) *
            </label>
            <input
              id="product-sale-price"
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={salePrice}
              onChange={(e) => setSale(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="product-cost-price">
              Preço de custo (R$) *
            </label>
            <input
              id="product-cost-price"
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={costPrice}
              onChange={(e) => setCost(e.target.value)}
              required
            />
          </div>
        </div>

        {showProfit && (
          <div className={styles.profitBox}>
            <div className="fm-kv">
              <span className="fm-kv-label">Lucro unitário</span>
              <span
                className={`fm-kv-value ${profitCents < 0 ? styles.profitNeg : ""}`}
              >
                {formatCurrency(profitCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Margem sobre o custo</span>
              <span
                className={`fm-kv-value ${profitCents < 0 ? styles.profitNeg : ""}`}
              >
                {marginPercent !== null ? formatPercent(marginPercent) : "—"}
              </span>
            </div>
            {profitCents < 0 && (
              <p className="fm-hint">
                A venda está abaixo do custo — confira os preços antes de
                salvar.
              </p>
            )}
          </div>
        )}

        <div className={styles.stockField}>
          <label className="fm-field-label" htmlFor="product-stock">
            Estoque inicial
          </label>
          <input
            id="product-stock"
            type="number"
            inputMode="numeric"
            placeholder="0"
            min="0"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />
        </div>

        <div className={styles.detailsBlock}>
          <button
            type="button"
            className={styles.detailsToggle}
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            <span>Mais detalhes (código, fornecedor, descrição)</span>
            {detailsOpen ? <FaChevronUp aria-hidden /> : <FaChevronDown aria-hidden />}
          </button>
          {detailsOpen && (
            <div className={styles.detailsBody}>
              <div className={styles.formRow}>
                <div>
                  <label className="fm-field-label" htmlFor="product-code">
                    Código
                  </label>
                  <input
                    id="product-code"
                    type="text"
                    inputMode="numeric"
                    placeholder="Gerado automaticamente"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
                <div>
                  <label className="fm-field-label" htmlFor="product-supplier">
                    Fornecedor
                  </label>
                  <input
                    id="product-supplier"
                    type="text"
                    placeholder="Nome do fornecedor"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="fm-field-label" htmlFor="product-description">
                  Descrição
                </label>
                <textarea
                  id="product-description"
                  placeholder="Descrição opcional do produto…"
                  value={description}
                  onChange={(e) => setDesc(e.target.value)}
                  rows={2}
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <p className="fm-feedback fm-feedback-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className="fm-btn fm-btn-ghost"
          onClick={handleClose}
          disabled={loading}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="fm-btn fm-btn-primary"
          disabled={loading}
        >
          {loading
            ? "Salvando…"
            : isEditing
              ? "Atualizar Produto"
              : "Salvar Produto"}
        </button>
      </div>
    </form>
  );
};
