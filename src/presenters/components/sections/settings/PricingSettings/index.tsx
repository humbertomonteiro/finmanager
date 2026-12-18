// src/presenters/components/sections/settings/PricingSettings/index.tsx
// Configurações do assistente de precificação: margem desejada, valor
// da hora, contas do mês, faturamento médio, taxa da maquininha e
// imposto estimado. Preenchido uma vez; o assistente usa em todo lugar.
import React, { useEffect, useMemo, useState } from "react";
import { FaTag } from "react-icons/fa6";
import { useSettings } from "../../../../contexts/SettingsContext";
import { normalizeShopSettings } from "../../../../../domain/entities/ShopSettings";
import { fixedCostsPercentage } from "../../../../../domain/services/pricing";
import {
  moneyCentsToInput,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatPercent } from "../../../../../utils/formatNumber";
import { errorMessage } from "../../../../../utils/errorMessage";
import styles from "./pricingSettings.module.css";

function percentToInput(value: number): string {
  return String(value).replace(".", ",");
}

function parsePercent(input: string): number | null {
  const parsed = Number(input.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export const PricingSettings: React.FC = () => {
  const { settings, settingsLoaded, saveSettings } = useSettings();
  const [margin, setMargin] = useState("30");
  const [hourlyRate, setHourlyRate] = useState("");
  const [fixedCosts, setFixedCosts] = useState("");
  const [revenue, setRevenue] = useState("");
  const [cardFee, setCardFee] = useState("0");
  const [settlementDays, setSettlementDays] = useState("1");
  const [tax, setTax] = useState("0");
  const [monthlyIncomeGoal, setMonthlyIncomeGoal] = useState("");
  const [monthlyHours, setMonthlyHours] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(
    null
  );

  useEffect(() => {
    if (!settingsLoaded) return;
    setMargin(percentToInput(settings.desiredMarginPercentage));
    setHourlyRate(
      settings.hourlyRateCents > 0 ? moneyCentsToInput(settings.hourlyRateCents) : ""
    );
    setFixedCosts(
      settings.monthlyFixedCostsCents > 0
        ? moneyCentsToInput(settings.monthlyFixedCostsCents)
        : ""
    );
    setRevenue(
      settings.averageMonthlyRevenueCents > 0
        ? moneyCentsToInput(settings.averageMonthlyRevenueCents)
        : ""
    );
    setCardFee(percentToInput(settings.cardFeePercentage));
    setSettlementDays(String(settings.cardSettlementDays));
    setTax(percentToInput(settings.taxPercentage));
  }, [settings, settingsLoaded]);

  const fixedCents = tryParseMoneyToCents(fixedCosts) ?? 0;
  const revenueCents = tryParseMoneyToCents(revenue) ?? 0;
  const fixedPct = fixedCostsPercentage(fixedCents, revenueCents);

  const suggestedHourly = useMemo(() => {
    const goal = tryParseMoneyToCents(monthlyIncomeGoal);
    const hours = Number(monthlyHours.replace(",", "."));
    if (goal === null || goal <= 0 || !Number.isFinite(hours) || hours <= 0) return null;
    return Math.round(goal / hours);
  }, [monthlyIncomeGoal, monthlyHours]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const marginValue = parsePercent(margin);
    const cardFeeValue = parsePercent(cardFee);
    const taxValue = parsePercent(tax);
    if (marginValue === null || cardFeeValue === null || taxValue === null) {
      setFeedback({ message: "Confira os percentuais informados.", ok: false });
      return;
    }
    const settlementDaysValue = Number(settlementDays.replace(",", "."));
    if (
      !Number.isInteger(settlementDaysValue) ||
      settlementDaysValue < 0 ||
      settlementDaysValue > 60
    ) {
      setFeedback({
        message: "O prazo da maquininha precisa ser um número de dias entre 0 e 60.",
        ok: false,
      });
      return;
    }
    setSaving(true);
    try {
      await saveSettings(
        normalizeShopSettings({
          ...settings,
          desiredMarginPercentage: marginValue,
          hourlyRateCents: tryParseMoneyToCents(hourlyRate) ?? 0,
          monthlyFixedCostsCents: fixedCents,
          averageMonthlyRevenueCents: revenueCents,
          cardFeePercentage: cardFeeValue,
          cardSettlementDays: settlementDaysValue,
          taxPercentage: taxValue,
        })
      );
      setFeedback({ message: "Configurações de precificação salvas.", ok: true });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} aria-label="Configurações de precificação">
      <h2 className={styles.title}>
        <FaTag aria-hidden /> Precificação
      </h2>
      <p className={styles.sub}>
        Estes valores alimentam o assistente de preço no cadastro de
        produtos, nos serviços, nos pedidos e na página de Precificação.
        Preencha uma vez e ajuste quando algo mudar.
      </p>

      <div className={styles.grid}>
        <div>
          <label className="fm-field-label" htmlFor="pricing-margin">
            Lucro que você quer ganhar (% do preço)
          </label>
          <input
            id="pricing-margin"
            type="text"
            inputMode="decimal"
            placeholder="Ex.: 30"
            value={margin}
            onChange={(e) => setMargin(e.target.value)}
          />
          <p className="fm-hint">
            30% quer dizer: de cada R$ 100 vendidos, R$ 30 sobram para você
            depois de pagar custo, tempo, contas, taxa e imposto.
          </p>
        </div>

        <div>
          <label className="fm-field-label" htmlFor="pricing-hourly">
            Valor da sua hora de trabalho (R$)
          </label>
          <input
            id="pricing-hourly"
            type="text"
            inputMode="decimal"
            placeholder="Ex.: 25,00"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
          />
          <p className="fm-hint">
            Usado nos serviços e pedidos: o tempo de trabalho entra no preço.
          </p>
        </div>
      </div>

      <div className={styles.helperBox}>
        <span className={styles.helperTitle}>Não sabe o valor da sua hora?</span>
        <div className={styles.grid}>
          <div>
            <label className="fm-field-label" htmlFor="pricing-income-goal">
              Quanto você quer tirar por mês (R$)
            </label>
            <input
              id="pricing-income-goal"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 2.000,00"
              value={monthlyIncomeGoal}
              onChange={(e) => setMonthlyIncomeGoal(e.target.value)}
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="pricing-monthly-hours">
              Horas de trabalho pago no mês
            </label>
            <input
              id="pricing-monthly-hours"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 100"
              value={monthlyHours}
              onChange={(e) => setMonthlyHours(e.target.value)}
            />
          </div>
        </div>
        {suggestedHourly !== null && (
          <div className={styles.helperResult}>
            <span>
              Sua hora vale <strong>{formatCurrency(suggestedHourly)}</strong>
            </span>
            <button
              type="button"
              className="fm-btn fm-btn-secondary fm-btn-sm"
              onClick={() => setHourlyRate(moneyCentsToInput(suggestedHourly))}
            >
              Usar este valor
            </button>
          </div>
        )}
      </div>

      <div className={styles.grid}>
        <div>
          <label className="fm-field-label" htmlFor="pricing-fixed">
            Contas fixas do mês (R$, opcional)
          </label>
          <input
            id="pricing-fixed"
            type="text"
            inputMode="decimal"
            placeholder="Aluguel, luz, internet, DAS…"
            value={fixedCosts}
            onChange={(e) => setFixedCosts(e.target.value)}
          />
          <p className="fm-hint">
            Some as contas que existem todo mês, incluindo o DAS do MEI
            (ele é valor fixo, por isso entra aqui e não como imposto sobre
            a venda).
          </p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="pricing-revenue">
            Faturamento médio do mês (R$, opcional)
          </label>
          <input
            id="pricing-revenue"
            type="text"
            inputMode="decimal"
            placeholder="Quanto a loja vende num mês comum"
            value={revenue}
            onChange={(e) => setRevenue(e.target.value)}
          />
          <p className="fm-hint">
            {fixedCents > 0 && revenueCents > 0
              ? `As contas do mês representam ${formatPercent(fixedPct)} de cada preço — essa fatia entra no cálculo.`
              : "Com o faturamento, o app descobre que fatia de cada preço paga as contas do mês."}
          </p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="pricing-card-fee">
            Taxa da maquininha (%)
          </label>
          <input
            id="pricing-card-fee"
            type="text"
            inputMode="decimal"
            placeholder="Ex.: 4"
            value={cardFee}
            onChange={(e) => setCardFee(e.target.value)}
          />
          <p className="fm-hint">
            No cenário cartão, o preço já vem com a taxa embutida.
          </p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="pricing-settlement-days">
            Prazo da maquininha (dias)
          </label>
          <input
            id="pricing-settlement-days"
            type="text"
            inputMode="numeric"
            placeholder="1"
            value={settlementDays}
            onChange={(e) => setSettlementDays(e.target.value)}
          />
          <p className="fm-hint">
            Em quantos dias o cartão cai na conta (1 = dia seguinte). Usado
            na previsão do fechamento.
          </p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="pricing-tax">
            Imposto sobre a venda (%, opcional)
          </label>
          <input
            id="pricing-tax"
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={tax}
            onChange={(e) => setTax(e.target.value)}
          />
          <p className="fm-hint">
            Para MEI, deixe 0: o DAS já está nas contas do mês.
          </p>
        </div>
      </div>

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      <div className="fm-actions">
        <button type="submit" className="fm-btn fm-btn-primary" disabled={saving}>
          {saving ? "Salvando…" : "Salvar precificação"}
        </button>
      </div>
    </form>
  );
};
