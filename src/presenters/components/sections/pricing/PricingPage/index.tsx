// src/presenters/components/sections/pricing/PricingPage/index.tsx
// Página de Precificação: simulador (produto ou serviço/pedido) com
// cenários Pix × cartão × fiado e a revisão das margens dos produtos
// cadastrados, com ajuste de preço em um toque.
import React, { useMemo, useState } from "react";
import { FaTag, FaTriangleExclamation } from "react-icons/fa6";
import { useSettings } from "../../../../contexts/SettingsContext";
import { useProduct } from "../../../../contexts/ProductContext";
import {
  assessMargin,
  calculatePricing,
  compareMarginWorstFirst,
  evaluatePrice,
  fixedCostsPercentage,
  type MarginHealth,
} from "../../../../../domain/services/pricing";
import {
  moneyCentsToInput,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatPercent } from "../../../../../utils/formatNumber";
import { errorMessage } from "../../../../../utils/errorMessage";
import { EmptyState } from "../../../shared/EmptyState";
import type { OrderFormPrefill } from "../../order/CreateOrderForm";
import styles from "./pricingPage.module.css";

const MARGIN_CHIPS = [20, 30, 50];

const HEALTH_LABELS: Record<MarginHealth, string> = {
  boa: "Margem boa",
  apertada: "Margem apertada",
  "sem-lucro": "Sem lucro",
};

const HEALTH_PILL: Record<MarginHealth, string> = {
  boa: "fm-pill fm-pill-green",
  apertada: "fm-pill fm-pill-amber",
  "sem-lucro": "fm-pill fm-pill-red",
};

interface PricingPageProps {
  onCreateProduct: (costPriceCents: number, salePriceCents: number) => void;
  onCreateOrder: (prefill: OrderFormPrefill) => void;
  onOpenSettings: () => void;
}

type SimulatorMode = "product" | "service";
type MarginFilter = "all" | "attention";

export const PricingPage: React.FC<PricingPageProps> = ({
  onCreateProduct,
  onCreateOrder,
  onOpenSettings,
}) => {
  const { settings } = useSettings();
  const { products, updateProductPricesOnly } = useProduct();

  const fixedPercentage = fixedCostsPercentage(
    settings.monthlyFixedCostsCents,
    settings.averageMonthlyRevenueCents
  );

  // ── Simulador ────────────────────────────────────────────────────────
  const [mode, setMode] = useState<SimulatorMode>("product");
  const [costInput, setCostInput] = useState("");
  const [hoursInput, setHoursInput] = useState("");
  const [minutesInput, setMinutesInput] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");
  const [marginChoice, setMarginChoice] = useState<number | null>(null);
  const [customMargin, setCustomMargin] = useState("");
  const [customOpen, setCustomOpen] = useState(false);

  const desiredMargin = useMemo(() => {
    if (customOpen) {
      const parsed = Number(customMargin.replace(",", "."));
      if (Number.isFinite(parsed) && parsed >= 0) return Math.min(parsed, 95);
    }
    return marginChoice ?? settings.desiredMarginPercentage;
  }, [customOpen, customMargin, marginChoice, settings.desiredMarginPercentage]);

  const directCostCents = tryParseMoneyToCents(costInput) ?? 0;
  const laborMinutes =
    (Number(hoursInput) || 0) * 60 + (Number(minutesInput) || 0);
  const quantity = Math.max(1, Math.floor(Number(quantityInput) || 1));

  const result = useMemo(
    () =>
      calculatePricing({
        directCostCents,
        laborMinutes,
        hourlyRateCents: settings.hourlyRateCents,
        fixedCostsPercentage: fixedPercentage,
        desiredMarginPercentage: desiredMargin,
        cardFeePercentage: settings.cardFeePercentage,
        taxPercentage: settings.taxPercentage,
        creditMarkupPercentage: settings.creditMarkupPercentage,
      }),
    [
      directCostCents,
      laborMinutes,
      settings.hourlyRateCents,
      fixedPercentage,
      desiredMargin,
      settings.cardFeePercentage,
      settings.taxPercentage,
      settings.creditMarkupPercentage,
    ]
  );

  const hasSimulation = result.baseCostCents > 0 && !result.percentagesTooHigh;
  const perUnitCents =
    quantity > 1 ? Math.round(result.pix.priceCents / quantity) : result.pix.priceCents;

  const breakdown = useMemo(() => {
    const price = result.pix.priceCents;
    if (price <= 0) return [];
    const parts = [
      { label: "Custo e tempo", cents: result.baseCostCents, className: styles.segCost },
      { label: "Contas do mês", cents: result.pix.fixedCents, className: styles.segFixed },
      { label: "Imposto", cents: result.pix.taxCents, className: styles.segTax },
      { label: "Seu lucro", cents: Math.max(0, result.pix.profitCents), className: styles.segProfit },
    ].filter((part) => part.cents > 0);
    return parts.map((part) => ({
      ...part,
      percentage: (part.cents / price) * 100,
    }));
  }, [result]);

  const handleCreateOrder = () => {
    const timeLabel =
      laborMinutes > 0
        ? ` + ${Math.floor(laborMinutes / 60)}h${laborMinutes % 60 ? `${laborMinutes % 60}min` : ""} de trabalho`
        : "";
    onCreateOrder({
      title: "",
      items:
        quantity > 1
          ? [{ description: "", quantity, unitPriceCents: perUnitCents }]
          : [],
      totalCents: result.pix.priceCents,
      costCents: directCostCents > 0 ? directCostCents : undefined,
      notes: `Preço calculado no assistente de precificação: material ${formatCurrency(directCostCents)}${timeLabel}, margem de ${formatPercent(desiredMargin)}.`,
    });
  };

  // ── Margens dos produtos ─────────────────────────────────────────────
  const [marginFilter, setMarginFilter] = useState<MarginFilter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newPriceInput, setNewPriceInput] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const assessed = useMemo(
    () =>
      [...products]
        .sort(compareMarginWorstFirst)
        .map((product) => ({
          product,
          assessment: assessMargin(
            product.costPriceCents,
            product.salePriceCents,
            settings.desiredMarginPercentage,
            { fixedPercentage, taxPercentage: settings.taxPercentage }
          ),
        })),
    [products, settings.desiredMarginPercentage, fixedPercentage, settings.taxPercentage]
  );

  const attentionCount = assessed.filter(
    (item) => item.assessment.health !== "boa"
  ).length;
  const visibleAssessed =
    marginFilter === "attention"
      ? assessed.filter((item) => item.assessment.health !== "boa")
      : assessed;

  const startEdit = (productId: string, suggestedCents: number) => {
    setEditingId(productId);
    setNewPriceInput(moneyCentsToInput(suggestedCents));
    setFeedback(null);
  };

  const savePrice = async (productId: string, costCents: number) => {
    const cents = tryParseMoneyToCents(newPriceInput);
    if (cents === null || cents <= 0) {
      setFeedback("Informe um preço de venda válido.");
      return;
    }
    if (cents < costCents) {
      setFeedback("O preço de venda não pode ser menor que o custo.");
      return;
    }
    setSavingId(productId);
    setFeedback(null);
    try {
      await updateProductPricesOnly(productId, costCents, cents);
      setEditingId(null);
      setFeedback("Preço atualizado.");
    } catch (err) {
      setFeedback(errorMessage(err));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className={styles.container}>
      <section className={styles.card} aria-label="Simulador de preço">
        <h2 className={styles.cardTitle}>
          <FaTag aria-hidden /> Quanto cobrar?
        </h2>
        <p className={styles.cardSub}>
          Informe o custo e o tempo de trabalho. O app calcula um preço que
          paga tudo e ainda deixa o lucro que você escolher.
        </p>

        <div className="fm-chips" role="group" aria-label="Tipo de simulação">
          <button
            type="button"
            className={`fm-chip ${mode === "product" ? "fm-chip-active" : ""}`}
            aria-pressed={mode === "product"}
            onClick={() => setMode("product")}
          >
            Produto para revender
          </button>
          <button
            type="button"
            className={`fm-chip ${mode === "service" ? "fm-chip-active" : ""}`}
            aria-pressed={mode === "service"}
            onClick={() => setMode("service")}
          >
            Serviço ou pedido
          </button>
        </div>

        <div className={styles.grid}>
          <div>
            <label className="fm-field-label" htmlFor="pricing-cost">
              {mode === "product"
                ? "Quanto você pagou no produto (R$)"
                : "Custo do material (R$)"}
            </label>
            <input
              id="pricing-cost"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 10,00"
              value={costInput}
              onChange={(e) => setCostInput(e.target.value)}
            />
          </div>
          <div className={styles.timeRow}>
            <div>
              <label className="fm-field-label" htmlFor="pricing-hours">
                Tempo de trabalho (horas)
              </label>
              <input
                id="pricing-hours"
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value)}
              />
            </div>
            <div>
              <label className="fm-field-label" htmlFor="pricing-minutes">
                Minutos
              </label>
              <input
                id="pricing-minutes"
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={minutesInput}
                onChange={(e) => setMinutesInput(e.target.value)}
              />
            </div>
          </div>
          {mode === "service" && (
            <div>
              <label className="fm-field-label" htmlFor="pricing-quantity">
                Quantidade de itens (opcional)
              </label>
              <input
                id="pricing-quantity"
                type="text"
                inputMode="numeric"
                placeholder="Ex.: 20 copos"
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
              />
            </div>
          )}
        </div>

        {laborMinutes > 0 && settings.hourlyRateCents <= 0 && (
          <p className={styles.warn} role="status">
            <FaTriangleExclamation aria-hidden /> O valor da sua hora ainda
            não foi configurado, então o tempo não entrou na conta.{" "}
            <button type="button" className={styles.linkBtn} onClick={onOpenSettings}>
              Configurar agora
            </button>
          </p>
        )}

        <div>
          <span className={styles.marginLabel} id="pricing-page-margin-label">
            Quanto você quer ganhar de cada R$ 100 vendidos?
          </span>
          <div className="fm-chips" role="group" aria-labelledby="pricing-page-margin-label">
            {MARGIN_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className={`fm-chip ${!customOpen && desiredMargin === chip ? "fm-chip-active" : ""}`}
                aria-pressed={!customOpen && desiredMargin === chip}
                onClick={() => {
                  setCustomOpen(false);
                  setMarginChoice(chip);
                }}
              >
                R$ {chip}
              </button>
            ))}
            <button
              type="button"
              className={`fm-chip ${customOpen ? "fm-chip-active" : ""}`}
              aria-pressed={customOpen}
              onClick={() => setCustomOpen(true)}
            >
              Outro valor
            </button>
          </div>
          {customOpen && (
            <div className={styles.customMargin}>
              <label className="fm-field-label" htmlFor="pricing-page-custom-margin">
                Lucro desejado (% do preço)
              </label>
              <input
                id="pricing-page-custom-margin"
                type="text"
                inputMode="decimal"
                placeholder="Ex.: 40"
                value={customMargin}
                onChange={(e) => setCustomMargin(e.target.value)}
              />
            </div>
          )}
        </div>

        {result.percentagesTooHigh && result.baseCostCents > 0 ? (
          <p className="fm-feedback fm-feedback-error" role="alert">
            Lucro, contas do mês, taxa e imposto somados passam de 95% do
            preço — não sobra preço possível. Reduza algum percentual nas
            configurações.
          </p>
        ) : hasSimulation ? (
          <>
            <div className={styles.resultGrid}>
              <div className={`${styles.scenario} ${styles.scenarioMain}`}>
                <span className={styles.scenarioLabel}>Pix ou dinheiro</span>
                <span className={styles.scenarioPrice}>
                  {formatCurrency(result.pix.priceCents)}
                </span>
                <span className={styles.scenarioSub}>
                  sobram {formatCurrency(result.pix.profitCents)} de lucro
                </span>
                {mode === "service" && quantity > 1 && (
                  <span className={styles.scenarioSub}>
                    {formatCurrency(perUnitCents)} por item
                  </span>
                )}
              </div>
              <div className={styles.scenario}>
                <span className={styles.scenarioLabel}>Cartão</span>
                <span className={styles.scenarioPrice}>
                  {formatCurrency(result.card.priceCents)}
                </span>
                <span className={styles.scenarioSub}>
                  sobram {formatCurrency(result.card.profitCents)} de lucro
                  {settings.cardFeePercentage > 0
                    ? ` (taxa de ${formatPercent(settings.cardFeePercentage)} embutida)`
                    : " (sem taxa configurada)"}
                </span>
              </div>
              <div className={styles.scenario}>
                <span className={styles.scenarioLabel}>Fiado</span>
                <span className={styles.scenarioPrice}>
                  {formatCurrency(result.credit.priceCents)}
                </span>
                <span className={styles.scenarioSub}>
                  sobram {formatCurrency(result.credit.profitCents)} se o
                  cliente pagar
                  {settings.creditMarkupPercentage > 0
                    ? ` (+${formatPercent(settings.creditMarkupPercentage)})`
                    : ""}
                </span>
              </div>
            </div>

            <p className={styles.minimum}>
              Preço mínimo: <strong>{formatCurrency(result.minimumPriceCents)}</strong>{" "}
              — abaixo disso você perde dinheiro, mesmo sem lucro.
            </p>

            <div aria-label="Para onde vai o preço">
              <span className={styles.marginLabel}>
                Para onde vai cada R$ 100 do preço (Pix):
              </span>
              <div className={styles.breakdownBar} aria-hidden="true">
                {breakdown.map((part) => (
                  <span
                    key={part.label}
                    className={part.className}
                    style={{ width: `${Math.max(part.percentage, 1)}%` }}
                  />
                ))}
              </div>
              <ul className={styles.breakdownList}>
                {breakdown.map((part) => (
                  <li key={part.label}>
                    <span className={`${styles.dot} ${part.className}`} aria-hidden="true" />
                    {part.label}: <strong>{formatPercent(part.percentage)}</strong>{" "}
                    ({formatCurrency(part.cents)})
                  </li>
                ))}
              </ul>
            </div>

            <div className="fm-actions">
              {mode === "product" ? (
                <button
                  type="button"
                  className="fm-btn fm-btn-primary"
                  onClick={() =>
                    onCreateProduct(directCostCents, result.pix.priceCents)
                  }
                >
                  Cadastrar produto com este preço
                </button>
              ) : (
                <button
                  type="button"
                  className="fm-btn fm-btn-primary"
                  onClick={handleCreateOrder}
                >
                  Criar pedido com este valor
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="fm-hint">
            Preencha o custo para ver o preço sugerido. Exemplo: produto
            comprado a R$ 10,00.
          </p>
        )}

        <p className={styles.settingsNote}>
          Sua hora vale {formatCurrency(settings.hourlyRateCents)}
          {settings.monthlyFixedCostsCents > 0
            ? ` · contas do mês ${formatCurrency(settings.monthlyFixedCostsCents)} (${formatPercent(fixedPercentage)} do preço)`
            : " · contas do mês não configuradas"}
          {settings.cardFeePercentage > 0
            ? ` · maquininha ${formatPercent(settings.cardFeePercentage)}`
            : ""}
          .{" "}
          <button type="button" className={styles.linkBtn} onClick={onOpenSettings}>
            Ajustar nas configurações
          </button>
        </p>
      </section>

      <section className={styles.card} aria-label="Margens dos produtos">
        <h2 className={styles.cardTitle}>Seus produtos hoje</h2>
        <p className={styles.cardSub}>
          Com a margem de {formatPercent(settings.desiredMarginPercentage)} que
          você quer ganhar,{" "}
          {attentionCount === 0
            ? "todos os produtos estão com margem boa."
            : `${attentionCount} ${attentionCount === 1 ? "produto precisa" : "produtos precisam"} de ajuste de preço.`}
        </p>

        {products.length === 0 ? (
          <EmptyState
            variant="first"
            title="Nenhum produto cadastrado"
            text="Cadastre produtos para acompanhar as margens por aqui."
          />
        ) : (
          <>
            <div className="fm-chips" role="group" aria-label="Filtrar produtos por margem">
              <button
                type="button"
                className={`fm-chip ${marginFilter === "all" ? "fm-chip-active" : ""}`}
                aria-pressed={marginFilter === "all"}
                onClick={() => setMarginFilter("all")}
              >
                Todos
              </button>
              <button
                type="button"
                className={`fm-chip ${marginFilter === "attention" ? "fm-chip-active" : ""}`}
                aria-pressed={marginFilter === "attention"}
                onClick={() => setMarginFilter("attention")}
              >
                Precisam de ajuste ({attentionCount})
              </button>
            </div>

            {feedback && (
              <p className="fm-feedback" role="status">
                {feedback}
              </p>
            )}

            {visibleAssessed.length === 0 ? (
              <p className="fm-hint">
                Nenhum produto precisa de ajuste. Bom trabalho!
              </p>
            ) : (
              <div className="fm-list">
                {visibleAssessed.map(({ product, assessment }) => {
                  const editing = editingId === product.id;
                  const draftCents = tryParseMoneyToCents(newPriceInput) ?? 0;
                  const draftEval =
                    editing && draftCents > 0
                      ? evaluatePrice(draftCents, product.costPriceCents, {
                          fixedPercentage,
                          taxPercentage: settings.taxPercentage,
                        })
                      : null;
                  return (
                    <div key={product.id} className="fm-list-item">
                      <div className={styles.marginRow}>
                        <div className={styles.marginMain}>
                          <span className={styles.marginName}>{product.name}</span>
                          <span className={styles.marginMeta}>
                            custo {formatCurrency(product.costPriceCents)} →
                            preço {formatCurrency(product.salePriceCents)} ·
                            sobram {formatCurrency(assessment.profitCents)} (
                            {formatPercent(assessment.marginPercentage)})
                          </span>
                        </div>
                        <span className={HEALTH_PILL[assessment.health]}>
                          {HEALTH_LABELS[assessment.health]}
                        </span>
                        {!editing && assessment.health !== "boa" && (
                          <button
                            type="button"
                            className="fm-btn fm-btn-secondary fm-btn-sm"
                            onClick={() =>
                              startEdit(product.id!, assessment.suggestedPriceCents)
                            }
                          >
                            Ajustar preço
                          </button>
                        )}
                      </div>
                      {editing && (
                        <div className={styles.editBox}>
                          <div>
                            <label
                              className="fm-field-label"
                              htmlFor={`margin-price-${product.id}`}
                            >
                              Novo preço de venda (R$)
                            </label>
                            <input
                              id={`margin-price-${product.id}`}
                              type="text"
                              inputMode="decimal"
                              value={newPriceInput}
                              onChange={(e) => setNewPriceInput(e.target.value)}
                            />
                            <p className="fm-hint">
                              Sugerido para ganhar{" "}
                              {formatPercent(settings.desiredMarginPercentage)}:{" "}
                              {formatCurrency(assessment.suggestedPriceCents)}
                              {draftEval
                                ? ` · com esse preço sobram ${formatCurrency(draftEval.profitCents)} (${formatPercent(draftEval.marginPercentage)})`
                                : ""}
                            </p>
                          </div>
                          <div className="fm-actions">
                            <button
                              type="button"
                              className="fm-btn fm-btn-ghost"
                              onClick={() => setEditingId(null)}
                              disabled={savingId === product.id}
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              className="fm-btn fm-btn-primary"
                              onClick={() =>
                                void savePrice(product.id!, product.costPriceCents)
                              }
                              disabled={savingId === product.id}
                            >
                              {savingId === product.id ? "Salvando…" : "Salvar preço"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
