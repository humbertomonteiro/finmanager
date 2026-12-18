// Configurações dos lugares do dinheiro: regras de palavra-chave que
// classificam lançamentos futuros sem forma conhecida.
import React, { useState } from "react";
import { useSettings } from "../../../../contexts/SettingsContext";
import {
  MONEY_PLACE_LABELS,
  MONEY_PLACES,
  type MoneyPlace,
} from "../../../../../domain/entities/MoneyTransfer";
import { MAX_PLACE_RULE_KEYWORD_LENGTH } from "../../../../../domain/entities/ShopSettings";
import { errorMessage } from "../../../../../utils/errorMessage";
import styles from "./placeRulesSettings.module.css";

export const PlaceRulesSettings: React.FC = () => {
  const { settings, saveSettings } = useSettings();
  const [keyword, setKeyword] = useState("");
  const [place, setPlace] = useState<MoneyPlace>("conta");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  const rules = settings.placeRules;

  const persist = async (nextRules: typeof rules, successMessage: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      await saveSettings({ ...settings, placeRules: nextRules });
      setFeedback({ message: successMessage, ok: true });
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      setFeedback({
        message:
          code === "permission-denied"
            ? "Não consegui salvar agora. Pode ser que a atualização do app ainda precise ser ativada — tente de novo daqui a pouco."
            : errorMessage(error),
        ok: false,
      });
    } finally {
      setSaving(false);
    }
  };

  const addRule = async () => {
    const trimmed = keyword.trim();
    if (!trimmed) {
      setFeedback({ message: "Escreva uma palavra para a regra (ex.: pix).", ok: false });
      return;
    }
    const withoutSame = rules.filter(
      (rule) => rule.keyword.toLowerCase() !== trimmed.toLowerCase()
    );
    await persist(
      [...withoutSame, { keyword: trimmed, place }],
      `Regra guardada: “${trimmed}” vai para ${MONEY_PLACE_LABELS[place]}.`
    );
    setKeyword("");
  };

  const removeRule = async (ruleKeyword: string) => {
    await persist(
      rules.filter((rule) => rule.keyword !== ruleKeyword),
      "Regra excluída."
    );
  };

  return (
    <div className={styles.container}>
      <h2 className={styles.title}>Lugares do dinheiro</h2>
      <p className={styles.desc}>
        Regras para lançamentos novos: quando um lançamento sem forma
        conhecida traz a palavra na descrição, ele já nasce no lugar
        escolhido. Sem regras, nada muda.
      </p>

      {rules.length === 0 ? (
        <p className="fm-hint">Nenhuma regra ainda.</p>
      ) : (
        <div className="fm-list">
          {rules.map((rule) => (
            <div key={rule.keyword} className="fm-list-item">
              <div className="fm-row">
                <span className="fm-row-main">
                  <span className="fm-row-title">“{rule.keyword}”</span>
                  <span className="fm-row-meta">
                    vai para {MONEY_PLACE_LABELS[rule.place]}
                  </span>
                </span>
                <span className="fm-row-side">
                  <button
                    type="button"
                    className="fm-btn fm-btn-ghost fm-btn-sm"
                    aria-label={`Excluir regra ${rule.keyword}`}
                    disabled={saving}
                    onClick={() => void removeRule(rule.keyword)}
                  >
                    Excluir
                  </button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className={styles.addRow}>
        <div>
          <label className="fm-field-label" htmlFor="place-rule-keyword">
            Palavra na descrição
          </label>
          <input
            id="place-rule-keyword"
            className="fm-input"
            type="text"
            placeholder="Ex.: pix"
            maxLength={MAX_PLACE_RULE_KEYWORD_LENGTH}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <div>
          <label className="fm-field-label" htmlFor="place-rule-place">
            Lugar
          </label>
          <select
            id="place-rule-place"
            className="fm-input"
            value={place}
            onChange={(event) => setPlace(event.target.value as MoneyPlace)}
          >
            {MONEY_PLACES.map((option) => (
              <option key={option} value={option}>
                {MONEY_PLACE_LABELS[option]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="fm-actions">
        <button
          type="button"
          className="fm-btn fm-btn-primary"
          disabled={saving}
          onClick={() => void addRule()}
        >
          {saving ? "Salvando…" : "Adicionar regra"}
        </button>
      </div>

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}
    </div>
  );
};
