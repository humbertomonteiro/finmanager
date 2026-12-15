// src/presenters/components/sections/product/CreateProductForm/index.tsx
import React, { useState, useEffect } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useProduct } from "../../../../contexts/ProductContext";
import { Product } from "../../../../../domain/entities/Product";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./createProductForm.module.css";
import { IoClose } from "react-icons/io5";
import { FaBox } from "react-icons/fa6";

interface Props {
  product?: Product;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onClose?: () => void;
}

export const CreateProductForm: React.FC<Props> = ({
  product,
  handleActiveView,
  onClose,
}) => {
  const { createProduct, updateProduct } = useProduct();

  const [name, setName]         = useState("");
  const [code, setCode]         = useState("");
  const [supplier, setSupplier] = useState("");
  const [description, setDesc]  = useState("");
  const [costPrice, setCost]    = useState("");
  const [salePrice, setSale]    = useState("");
  const [stock, setStock]       = useState("0");
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState("");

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
    }
  }, [product]);

  const costCents = tryParseMoneyToCents(costPrice) ?? 0;
  const saleCents = tryParseMoneyToCents(salePrice) ?? 0;
  const profitCents = saleCents - costCents;
  const margin = costCents > 0 ? ((profitCents / costCents) * 100).toFixed(1) : null;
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
      if (parsedCostCents <= 0)  throw new Error("Preço de custo deve ser maior que zero.");
      if (parsedSaleCents <= 0)  throw new Error("Preço de venda deve ser maior que zero.");
      if (parsedSaleCents < parsedCostCents) throw new Error("Preço de venda não pode ser menor que o preço de custo.");

      const stockNum = parseInt(stock) || 0;
      if (!Number.isSafeInteger(stockNum) || stockNum < 0) throw new Error("Estoque não pode ser negativo.");

      const newProduct = new Product({
        id: isEditing ? product!.id : undefined,
        userId: isEditing ? product!.userId : undefined,
        name:        name.trim(),
        code:        parseInt(code) || 0,
        costPriceCents: parsedCostCents,
        salePriceCents: parsedSaleCents,
        lastSalePriceCents: isEditing ? product!.lastSalePriceCents : undefined,
        supplier:    supplier.trim() || null,
        description: description.trim() || undefined,
        stock:       stockNum,
        createdAt:   isEditing ? product!.createdAt : undefined,
      });

      if (isEditing) {
        await updateProduct(newProduct);
      } else {
        await createProduct(newProduct);
      }

      handleClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <div className={styles.headerIcon}>
            <FaBox />
          </div>
          <div>
            <div className={styles.title}>{isEditing ? "Editar Produto" : "Novo Produto"}</div>
            <div className={styles.sub}>{isEditing ? "Atualize as informações" : "Preencha os dados do produto"}</div>
          </div>
        </div>
        <button className={styles.closeBtn} onClick={handleClose}>
          <IoClose />
        </button>
      </div>

      <form onSubmit={handleSubmit} className={styles.form}>
        {/* Identity */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Identificação</div>
          <div className={styles.formGroup}>
            <label className={styles.label}>Nome do produto *</label>
            <input
              className={styles.input}
              type="text"
              placeholder="Ex: Refrigerante 2L"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label}>Código</label>
              <input
                className={styles.input}
                type="text"
                placeholder="Gerado automaticamente"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Fornecedor</label>
              <input
                className={styles.input}
                type="text"
                placeholder="Nome do fornecedor"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              />
            </div>
          </div>
          <div className={styles.formGroup}>
            <label className={styles.label}>Descrição</label>
            <textarea
              className={styles.textarea}
              placeholder="Descrição opcional do produto..."
              value={description}
              onChange={(e) => setDesc(e.target.value)}
              rows={2}
            />
          </div>
        </div>

        {/* Prices */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Preços e Estoque</div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label}>Preço de custo (R$) *</label>
              <input
                className={styles.input}
                type="text"
                placeholder="0,00"
                value={costPrice}
                onChange={(e) => setCost(e.target.value)}
                required
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Preço de venda (R$) *</label>
              <input
                className={styles.input}
                type="text"
                placeholder="0,00"
                value={salePrice}
                onChange={(e) => setSale(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Profit preview */}
          {showProfit && (
            <div className={`${styles.profitBox} ${profitCents < 0 ? styles.profitNeg : ""}`}>
              <div className={styles.profitItem}>
                <span className={styles.profitLabel}>Lucro unitário</span>
                <span className={`${styles.profitValue} ${profitCents < 0 ? styles.profitValNeg : ""}`}>
                  {formatCurrency(profitCents)}
                </span>
              </div>
              <div className={styles.profitDivider} />
              <div className={styles.profitItem}>
                <span className={styles.profitLabel}>Margem</span>
                <span className={`${styles.profitValue} ${profitCents < 0 ? styles.profitValNeg : ""}`}>
                  {margin}%
                </span>
              </div>
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.label}>Estoque inicial</label>
            <input
              className={styles.input}
              type="number"
              placeholder="0"
              min="0"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            />
          </div>
        </div>

        {/* Error */}
        {error && <div className={styles.error}>{error}</div>}

        {/* Actions */}
        <div className={styles.actions}>
          <button type="button" className={styles.btnCancel} onClick={handleClose}>
            Cancelar
          </button>
          <button type="submit" className={styles.btnSubmit} disabled={loading}>
            {loading ? "Salvando…" : isEditing ? "Atualizar Produto" : "Salvar Produto"}
          </button>
        </div>
      </form>
    </div>
  );
};
