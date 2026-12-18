// src/presenters/components/sections/product/StockAdjustmentForm/index.tsx
// Ajuste de estoque: steppers grandes, agrupamento por situação, salvar
// visível só quando há mudança.
import React, { useState, useMemo } from "react";
import { FaMinus, FaPlus, FaCheck } from "react-icons/fa6";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useProduct } from "../../../../contexts/ProductContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import { CorrectionReasonField } from "../../closing/CorrectionReason";
import { todayCivilDate } from "../../../../../domain/civilDate";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { searchProducts } from "../../../../../domain/services/productSearch";
import { EmptyState } from "../../../shared/EmptyState";
import styles from "./stockAdjustmentForm.module.css";

interface Props {
  onClose: () => void;
}

export const StockAdjustmentForm: React.FC<Props> = () => {
  const { products, adjustStock } = useProduct();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();
  const [search, setSearch] = useState("");
  const [adjustments, setAdjustments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const today = todayCivilDate();
  const todayLocked = isLocked(today);

  const filtered = useMemo(
    () =>
      searchProducts(products, search).sort(
        (a, b) => (a.stock ?? 0) - (b.stock ?? 0)
      ),
    [products, search]
  );

  const groups = useMemo(() => {
    const semEstoque = filtered.filter((p) => (p.stock ?? 0) === 0);
    const baixo = filtered.filter((p) => {
      const s = p.stock ?? 0;
      return s >= 1 && s <= 5;
    });
    const emEstoque = filtered.filter((p) => (p.stock ?? 0) > 5);
    return [
      { key: "sem", title: "Sem estoque", items: semEstoque },
      { key: "baixo", title: "Baixo (1 a 5)", items: baixo },
      { key: "em", title: "Em estoque", items: emEstoque },
    ].filter((g) => g.items.length > 0);
  }, [filtered]);

  const setValue = (id: string, value: number) => {
    setAdjustments((prev) => ({ ...prev, [id]: String(Math.max(0, value)) }));
  };

  const handleSave = async (id: string) => {
    const newStock = parseInt(adjustments[id] ?? "");
    if (isNaN(newStock) || newStock < 0) {
      setError("Estoque deve ser um número inteiro maior ou igual a 0.");
      return;
    }
    if (todayLocked && correctionReason.trim().length < 3) {
      setError(
        "Hoje está fechado: escreva o motivo da correção para ajustar o estoque."
      );
      return;
    }
    setSaving(id);
    setError(null);
    try {
      // O ajuste grava o registro do ajuste junto do estoque. Em dia
      // fechado, entra como correção com motivo.
      await adjustStock(
        { productId: id, newStock },
        todayLocked ? { reason: correctionReason.trim() } : undefined
      );
      if (todayLocked) await fetchClosings();
      setSaved((prev) => ({ ...prev, [id]: true }));
      setTimeout(() => setSaved((prev) => ({ ...prev, [id]: false })), 2000);
      setAdjustments((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch (err) {
      setError(`Erro: ${errorMessage(err)}`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className={styles.container}>
      <p className={styles.pageSub}>
        {formatCount(products.length)} produtos. Ajuste a quantidade e salve.
      </p>

      {error && (
        <p className="fm-feedback fm-feedback-error" role="alert">
          {error}
        </p>
      )}

      {todayLocked && (
        <CorrectionReasonField
          lockedDateCivil={today}
          closingDateCivil={lockingClosing(today)?.dateCivil}
          value={correctionReason}
          onChange={setCorrectionReason}
          id="stock-correction-reason"
        />
      )}

      <div className="fm-search">
        <input
          type="search"
          placeholder="Buscar produto por nome, código ou fornecedor"
          aria-label="Buscar produto para ajustar estoque"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          variant="no-results"
          title="Nenhum produto encontrado"
          text={
            search.trim()
              ? `Nada com "${search.trim()}". Confira a busca ou limpe para ver todos.`
              : "Ainda não há produtos cadastrados."
          }
          actionLabel={search.trim() ? "Limpar busca" : undefined}
          onAction={search.trim() ? () => setSearch("") : undefined}
        />
      ) : (
        groups.map((group) => (
          <section key={group.key} aria-label={group.title}>
            <h2 className="fm-section-title">
              {group.title} · {formatCount(group.items.length)}
            </h2>
            <div className="fm-list">
              {group.items.map((p) => {
                const current = p.stock ?? 0;
                const adjusted = adjustments[p.id!];
                const value =
                  adjusted !== undefined
                    ? Math.max(0, parseInt(adjusted) || 0)
                    : current;
                const diff = value - current;
                const changed = adjusted !== undefined && diff !== 0;
                return (
                  <div key={p.id} className="fm-list-item">
                    <div className={styles.row}>
                      <div className={styles.prodInfo}>
                        <div className={styles.prodName}>{p.name}</div>
                        <div className={styles.prodMeta}>
                          <span className={styles.stockNow}>
                            Estoque atual: {formatCount(current)} un.
                          </span>
                          <span>
                            Código {p.code} · venda{" "}
                            {formatCurrency(p.salePriceCents)}
                          </span>
                        </div>
                      </div>
                      <div className={styles.adjControl}>
                        {changed && (
                          <span
                            className={`${styles.diff} ${
                              diff > 0 ? styles.diffPos : styles.diffNeg
                            }`}
                          >
                            {diff > 0 ? "+" : "−"}
                            {formatCount(Math.abs(diff))}
                          </span>
                        )}
                        <div className="fm-stepper">
                          <button
                            type="button"
                            className="fm-stepper-btn"
                            aria-label={`Diminuir estoque de ${p.name}`}
                            onClick={() => setValue(p.id!, value - 1)}
                            disabled={value <= 0}
                          >
                            <FaMinus aria-hidden />
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            className="fm-stepper-input"
                            aria-label={`Nova quantidade de ${p.name}`}
                            value={adjusted ?? current}
                            min={0}
                            onChange={(e) =>
                              setAdjustments((prev) => ({
                                ...prev,
                                [p.id!]: e.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="fm-stepper-btn"
                            aria-label={`Aumentar estoque de ${p.name}`}
                            onClick={() => setValue(p.id!, value + 1)}
                          >
                            <FaPlus aria-hidden />
                          </button>
                        </div>
                        <button
                          type="button"
                          className={
                            saved[p.id!]
                              ? "fm-btn fm-btn-green fm-btn-sm"
                              : "fm-btn fm-btn-primary fm-btn-sm"
                          }
                          onClick={() => handleSave(p.id!)}
                          disabled={saving === p.id || !changed}
                        >
                          {saving === p.id ? (
                            "Salvando…"
                          ) : saved[p.id!] ? (
                            <>
                              <FaCheck aria-hidden /> Salvo
                            </>
                          ) : changed ? (
                            "Salvar"
                          ) : (
                            "Sem alteração"
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
};
