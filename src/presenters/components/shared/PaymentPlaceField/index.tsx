import React from "react";
import {
  MONEY_PLACE_LABELS,
  MONEY_PLACES,
  type MoneyPlace,
} from "../../../../domain/entities/MoneyTransfer";
import { PAYMENT_METHOD_LABELS } from "../../../../domain/entities/Transaction";
import {
  paymentSelectionError,
  selectedPlace,
  type PaymentSelectionMethod,
  type PaymentSuggestion,
} from "./paymentSelection";
import styles from "./paymentPlaceField.module.css";

interface PaymentPlaceFieldProps {
  id: string;
  label: string;
  method: PaymentSelectionMethod;
  onMethodChange: (method: PaymentSelectionMethod) => void;
  moneyPlace: MoneyPlace | "";
  onMoneyPlaceChange: (place: MoneyPlace | "") => void;
  /** "in": o dinheiro entra (Vai para). "out": o dinheiro sai (Sai de). */
  direction?: "in" | "out";
  suggestion?: PaymentSuggestion | null;
  disabled?: boolean;
}

const PLACE_DETAILS: Record<MoneyPlace, string> = {
  gaveta: "dinheiro vivo",
  conta: "Pix que já caiu",
  maquininha: "cartão a cair",
};

/**
 * Forma de pagamento explícita com o lugar resultante visível antes
 * de salvar. Sem escolha, nada salva como "não informado"; "outro"
 * pede o lugar com botões grandes. A sugestão (descrição/regra) só
 * entra com um toque — nunca em silêncio.
 */
export const PaymentPlaceField: React.FC<PaymentPlaceFieldProps> = ({
  id,
  label,
  method,
  onMethodChange,
  moneyPlace,
  onMoneyPlaceChange,
  direction = "in",
  suggestion,
  disabled = false,
}) => {
  const place = selectedPlace(method, moneyPlace);
  const error = paymentSelectionError(method, moneyPlace);
  const placeVerb = direction === "out" ? "Sai de" : "Vai para";

  const handleMethodChange = (next: PaymentSelectionMethod) => {
    onMethodChange(next);
    if (next === "outro" && suggestion && !moneyPlace) {
      onMoneyPlaceChange(suggestion.place);
    }
    if (next !== "outro") onMoneyPlaceChange("");
  };

  const applySuggestion = () => {
    if (!suggestion) return;
    onMethodChange(suggestion.method);
    onMoneyPlaceChange(suggestion.method === "outro" ? suggestion.place : "");
  };

  return (
    <div className={styles.field}>
      <label className="fm-field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={method}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(e) => handleMethodChange(e.target.value as PaymentSelectionMethod)}
      >
        <option value="" disabled>
          Escolha Pix, dinheiro, cartão ou outro
        </option>
        <option value="pix">{PAYMENT_METHOD_LABELS.pix}</option>
        <option value="dinheiro">{PAYMENT_METHOD_LABELS.dinheiro}</option>
        <option value="cartao">{PAYMENT_METHOD_LABELS.cartao}</option>
        <option value="outro">{PAYMENT_METHOD_LABELS.outro}</option>
      </select>

      {suggestion && !method && (
        <button
          type="button"
          className={`fm-btn fm-btn-secondary ${styles.suggestionBtn}`}
          disabled={disabled}
          onClick={applySuggestion}
        >
          Usar sugestão: {PAYMENT_METHOD_LABELS[suggestion.method]} →{" "}
          {MONEY_PLACE_LABELS[suggestion.place]}
        </button>
      )}
      {suggestion && !method && <p className="fm-hint">{suggestion.reason}</p>}

      {method === "outro" && (
        <div>
          <span className="fm-field-label" id={`${id}-place-label`}>
            Onde esse dinheiro ficou? *
          </span>
          <div
            className={styles.placeButtons}
            role="group"
            aria-labelledby={`${id}-place-label`}
          >
            {MONEY_PLACES.map((option) => (
              <button
                key={option}
                type="button"
                className={`fm-btn ${moneyPlace === option ? "fm-btn-primary" : "fm-btn-secondary"} ${styles.placeBtn}`}
                aria-pressed={moneyPlace === option}
                disabled={disabled}
                onClick={() => onMoneyPlaceChange(option)}
              >
                {MONEY_PLACE_LABELS[option]}
                {suggestion?.place === option && (
                  <span className={styles.suggestedTag}>Sugerido</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {place ? (
        <p className={styles.placeResult} role="status">
          {placeVerb}: <strong>{MONEY_PLACE_LABELS[place]}</strong> ({PLACE_DETAILS[place]})
        </p>
      ) : (
        <p className="fm-hint">
          {method === "outro"
            ? "Escolha o lugar para salvar — assim já nasce certinho."
            : "Escolha a forma para salvar — assim o dinheiro já nasce no lugar certo."}
        </p>
      )}
    </div>
  );
};
