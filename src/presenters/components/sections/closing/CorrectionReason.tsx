import React, { useState } from "react";
import { formatCivilDate } from "../../../../domain/civilDate";
import { errorMessage } from "../../../../utils/errorMessage";
import styles from "./cashClosing.module.css";

/**
 * Campo de motivo da correção, mostrado dentro dos formulários quando a
 * data está em dia fechado. Sem motivo, a correção não é aceita.
 */
export const CorrectionReasonField: React.FC<{
  lockedDateCivil: string;
  closingDateCivil?: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
}> = ({ lockedDateCivil, closingDateCivil, value, onChange, id }) => {
  const fieldId = id ?? "correction-reason";
  return (
    <div
      className="fm-feedback fm-feedback-warn"
      style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16 }}
    >
      <div style={{ fontSize: 16, fontWeight: 700 }}>
        Dia fechado — correção com motivo
      </div>
      <p style={{ fontSize: 14, lineHeight: 1.55 }}>
        O dia {formatCivilDate(lockedDateCivil)} já foi fechado
        {closingDateCivil
          ? ` (fechamento de ${formatCivilDate(closingDateCivil)})`
          : ""}
        . Para corrigir, escreva o motivo: ele fica registrado no fechamento
        e os totais são recalculados.
      </p>
      <div>
        <label className="fm-field-label" htmlFor={fieldId}>
          Motivo da correção *
        </label>
        <textarea
          id={fieldId}
          placeholder="Ex.: venda lançada com valor errado"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={2}
        />
      </div>
    </div>
  );
};

export interface CorrectionModalRequest {
  title: string;
  description: string;
  confirmLabel: string;
  /** Executa a correção com o motivo informado. */
  onConfirm: (reason: string) => Promise<void>;
}

/**
 * Modal de correção: pede o motivo e executa a ação. Usado nas ações
 * pontuais (excluir, desfazer pagamento, entregar, cancelar…).
 */
export const CorrectionReasonModal: React.FC<{
  request: CorrectionModalRequest;
  onClose: () => void;
}> = ({ request, onClose }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (reason.trim().length < 3) {
      setError("Escreva o motivo da correção (ex.: \"valor lançado errado\").");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await request.onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className={`${styles.modal} sheetUp`}>
        <h2 className={styles.modalTitle}>{request.title}</h2>
        <p className={styles.modalDescription}>{request.description}</p>
        <div>
          <label className="fm-field-label" htmlFor="correction-modal-reason">
            Motivo da correção *
          </label>
          <textarea
            id="correction-modal-reason"
            placeholder="Ex.: esqueci de lançar a venda da manhã"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            autoFocus
          />
        </div>
        {error && <p className="fm-feedback fm-feedback-error">{error}</p>}
        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            onClick={handleConfirm}
            disabled={busy}
          >
            {busy ? "Corrigindo…" : request.confirmLabel}
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-ghost"
            onClick={onClose}
            disabled={busy}
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
};
