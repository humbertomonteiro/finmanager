// src/presenters/components/sections/pricing/PricingAssistant/index.tsx
// Assistente de precificação embutido nos cadastros: a partir do custo
// (material + tempo), sugere o preço para atingir a margem desejada e
// mostra quanto sobra de lucro no preço digitado. Linguagem simples:
// "de cada R$ 100 vendidos, R$ X ficam para você".
import React, { useContext, useMemo, useState } from "react";
import { FaTag } from "react-icons/fa6";
import { SettingsContext } from "../../../../contexts/SettingsContext";
import { DEFAULT_SHOP_SETTINGS } from "../../../../../domain/entities/ShopSettings";
import {
  calculatePricing,
  evaluatePrice,
  fixedCostsPercentage,
} from "../../../../../domain/services/pricing";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatPercent } from "../../../../../utils/formatNumber";
import styles from "./pricingAssistant.module.css";

const MARGIN_CHIPS = [20, 30, 50];

interface PricingAssistantProps {
  /** Custo que o preço precisa cobrir (material + tempo), em centavos. */
  baseCostCents: number;
  /** Preço atualmente digitado no formulário (0 = vazio). */
  currentPriceCents: number;
  /** Aplica o preço sugerido no campo do formulário. */
  onApplyPrice: (priceCents: number) => void;
  /** Rótulo do preço no contexto (ex.: "preço de venda"). */
  priceLabel?: string;
  /** Versão compacta (cadastro rápido inline). */
  compact?: boolean;
}

export const PricingAssistant: React.FC<PricingAssistantProps> = ({
  baseCostCents,
  currentPriceCents,
  onApplyPrice,
  priceLabel = "preço de venda",
  compact = false,
}) => {
  // Sem o provedor (testes isolados), usa os padrões das configurações.
  const settings = useContext(SettingsContext)?.settings ?? DEFAULT_SHOP_SETTINGS;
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

  const fixedPercentage = fixedCostsPercentage(
    settings.monthlyFixedCostsCents,
    settings.averageMonthlyRevenueCents
  );

  const result = useMemo(
    () =>
      calculatePricing({
        directCostCents: baseCostCents,
        fixedCostsPercentage: fixedPercentage,
        desiredMarginPercentage: desiredMargin,
        cardFeePercentage: settings.cardFeePercentage,
        taxPercentage: settings.taxPercentage,
        creditMarkupPercentage: settings.creditMarkupPercentage,
      }),
    [
      baseCostCents,
      fixedPercentage,
      desiredMargin,
      settings.cardFeePercentage,
      settings.taxPercentage,
      settings.creditMarkupPercentage,
    ]
  );

  const evaluation = useMemo(
    () =>
      currentPriceCents > 0
        ? evaluatePrice(currentPriceCents, baseCostCents, {
            fixedPercentage,
            taxPercentage: settings.taxPercentage,
          })
        : null,
    [currentPriceCents, baseCostCents, fixedPercentage, settings.taxPercentage]
  );

  if (baseCostCents <= 0) return null;

  const suggested = result.pix.priceCents;
  const belowCost = evaluation !== null && currentPriceCents < baseCostCents;
  const belowMargin =
    evaluation !== null &&
    !belowCost &&
    evaluation.marginPercentage < desiredMargin - 0.05;
  const goodMargin = evaluation !== null && !belowCost && !belowMargin;

  return (
    <div className={`${styles.box} ${compact ? styles.compact : ""}`}>
      <div className={styles.head}>
        <FaTag aria-hidden />
        <span>Ajuda para precificar</span>
      </div>

      <div className={styles.marginRow}>
        <span className={styles.marginLabel} id="pricing-margin-label">
          Quanto você quer ganhar de cada R$ 100 vendidos?
        </span>
        <div
          className="fm-chips"
          role="group"
          aria-labelledby="pricing-margin-label"
        >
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
            <label className="fm-field-label" htmlFor="pricing-custom-margin">
              Lucro desejado (% do preço)
            </label>
            <input
              id="pricing-custom-margin"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 40"
              value={customMargin}
              onChange={(e) => setCustomMargin(e.target.value)}
            />
          </div>
        )}
      </div>

      {result.percentagesTooHigh ? (
        <p className="fm-feedback fm-feedback-error" role="alert">
          Lucro, contas do mês, taxa e imposto somados passam de 95% do
          preço — não sobra preço possível. Reduza algum percentual nas
          configurações.
        </p>
      ) : (
        <>
          <div className={styles.suggestion}>
            <div>
              <span className={styles.suggestionLabel}>
                {priceLabel} sugerido (Pix/dinheiro)
              </span>
              <span className={styles.suggestionPrice}>
                {formatCurrency(suggested)}
              </span>
              <span className={styles.suggestionSub}>
                sobram {formatCurrency(result.pix.profitCents)} de lucro (
                {formatPercent(result.pix.marginPercentage)} do preço)
              </span>
            </div>
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              onClick={() => onApplyPrice(suggested)}
              disabled={currentPriceCents === suggested}
            >
              Usar este preço
            </button>
          </div>

          {!compact && (
            <div className={styles.scenarios} aria-label="Outros cenários">
              <span>
                No cartão: <strong>{formatCurrency(result.card.priceCents)}</strong>
                {settings.cardFeePercentage > 0
                  ? ` (taxa de ${formatPercent(settings.cardFeePercentage)} embutida)`
                  : " (sem taxa configurada)"}
              </span>
              <span>
                No fiado: <strong>{formatCurrency(result.credit.priceCents)}</strong>
                {settings.creditMarkupPercentage > 0
                  ? ` (+${formatPercent(settings.creditMarkupPercentage)} do fiado)`
                  : ""}
              </span>
              <span>
                Preço mínimo:{" "}
                <strong>{formatCurrency(result.minimumPriceCents)}</strong>{" "}
                (abaixo disso, prejuízo)
              </span>
            </div>
          )}

          {evaluation && (
            <div
              className={`${styles.evaluation} ${
                belowCost
                  ? styles.evalBad
                  : belowMargin
                    ? styles.evalWarn
                    : styles.evalGood
              }`}
              role="status"
            >
              {belowCost ? (
                <span>
                  Atenção: {formatCurrency(currentPriceCents)} está{" "}
                  <strong>abaixo do custo</strong> de{" "}
                  {formatCurrency(baseCostCents)} — você perde{" "}
                  {formatCurrency(Math.abs(evaluation.profitCents))} por
                  unidade.
                </span>
              ) : (
                <span>
                  Com {formatCurrency(currentPriceCents)}, sobram{" "}
                  <strong>{formatCurrency(evaluation.profitCents)}</strong> por
                  unidade ({formatPercent(evaluation.marginPercentage)} do
                  preço)
                  {goodMargin
                    ? " — margem boa."
                    : belowMargin
                      ? ` — abaixo dos ${formatPercent(desiredMargin)} que você quer ganhar.`
                      : "."}
                </span>
              )}
            </div>
          )}

          {settings.monthlyFixedCostsCents > 0 &&
            settings.averageMonthlyRevenueCents <= 0 && (
              <p className="fm-hint">
                As contas do mês ainda não entraram na conta: informe o
                faturamento médio em Configurações → Precificação.
              </p>
            )}
        </>
      )}
    </div>
  );
};
