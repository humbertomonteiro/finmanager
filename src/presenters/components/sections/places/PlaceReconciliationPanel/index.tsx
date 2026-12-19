import React, { useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  MONEY_PLACE_LABELS,
  type MoneyTransfer,
} from "../../../../../domain/entities/MoneyTransfer";
import { todayCivilDate } from "../../../../../domain/civilDate";
import { tryParseMoneyToCents } from "../../../../../domain/money";
import type { PlaceBalances } from "../../../../../domain/services/moneyPlaces";
import { planPlaceReconciliation } from "../../../../../domain/services/placeReconciliation";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import {
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../closing/CorrectionReason";
import { useClosing } from "../../../../contexts/ClosingContext";
import { useMoneyPlaces } from "../../../../contexts/MoneyPlacesContext";
import styles from "./placeReconciliationPanel.module.css";

interface PlaceReconciliationPanelProps {
  balances: PlaceBalances;
  unorganizedCount: number;
  /** Vai para Organizar lugares (baseline) quando ainda falta classificar. */
  onOrganize?: () => void;
  onApplied?: () => void;
}

function inputValue(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function signedCurrency(cents: number): string {
  if (cents === 0) return formatCurrency(0);
  return `${cents > 0 ? "+" : "−"} ${formatCurrency(Math.abs(cents))}`;
}

/**
 * Ajuste inicial dos lugares: ela conta quanto tem hoje em cada
 * lugar e o app cria as movimentações de hoje para os saldos
 * baterem. Se o total contado não bater com o Saldo em caixa, a
 * diferença fica visível e só a distribuição é ajustada — nenhum
 * lançamento de venda/despesa é inventado.
 */
export const PlaceReconciliationPanel: React.FC<PlaceReconciliationPanelProps> = ({
  balances,
  unorganizedCount,
  onOrganize,
  onApplied,
}) => {
  const { createTransfers, reverseTransfers } = useMoneyPlaces();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();
  const today = todayCivilDate();

  const [gavetaInput, setGavetaInput] = useState(() => inputValue(balances.gavetaCents));
  const [contaInput, setContaInput] = useState(() => inputValue(balances.contaCents));
  const [maquininhaInput, setMaquininhaInput] = useState(() =>
    inputValue(balances.maquininhaCents)
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [lastAdjustmentIds, setLastAdjustmentIds] = useState<string[]>([]);
  const [correctionRequest, setCorrectionRequest] = useState<CorrectionModalRequest | null>(
    null
  );

  const gavetaCents = tryParseMoneyToCents(gavetaInput);
  const contaCents = tryParseMoneyToCents(contaInput);
  const maquininhaCents = tryParseMoneyToCents(maquininhaInput);
  const inputsValid =
    gavetaCents !== null && contaCents !== null && maquininhaCents !== null;

  const plan = useMemo(() => {
    if (!inputsValid) return null;
    return planPlaceReconciliation(
      balances,
      {
        gavetaCents: gavetaCents!,
        contaCents: contaCents!,
        maquininhaCents: maquininhaCents!,
      },
      today,
      { unorganizedCount }
    );
  }, [balances, gavetaCents, contaCents, maquininhaCents, inputsValid, today, unorganizedCount]);

  const lockedToday = isLocked(today);

  const applyPlan = async (correction?: { reason: string }) => {
    if (!plan || !plan.canApply || plan.transfers.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const created = await createTransfers(plan.transfers, correction);
      if (lockedToday) await fetchClosings();
      setLastAdjustmentIds(
        created.map((t: MoneyTransfer) => t.id).filter((id): id is string => Boolean(id))
      );
      setConfirming(false);
      setFeedback({
        ok: true,
        text: plan.distributionOnly
          ? `Pronto: Gaveta e Maquininha batem com o contado. A diferença de ${formatCurrency(Math.abs(plan.differenceCents))} ficou na Conta para você conferir depois — nenhum lançamento foi inventado.`
          : "Pronto: os saldos agora batem com o que você contou hoje.",
      });
      onApplied?.();
    } catch (err) {
      setFeedback({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyClick = () => {
    if (!plan) return;
    if (lockedToday) {
      setCorrectionRequest({
        title: "Ajuste inicial em dia fechado",
        description: `Hoje já foi fechado (fechamento de ${lockingClosing(today)?.dateCivil ?? today}). O ajuste de hoje entra como correção registrada, com o motivo guardado.`,
        confirmLabel: "Criar ajuste como correção",
        onConfirm: async (reason) => {
          setCorrectionRequest(null);
          await applyPlan({ reason });
        },
      });
      return;
    }
    void applyPlan();
  };

  const undoAdjustment = async (correction?: { reason: string }) => {
    if (lastAdjustmentIds.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      await reverseTransfers(lastAdjustmentIds, correction);
      if (lockedToday) await fetchClosings();
      setLastAdjustmentIds([]);
      setFeedback({ ok: true, text: "Ajuste inicial desfeito. Os saldos voltaram ao que eram." });
      onApplied?.();
    } catch (err) {
      setFeedback({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUndoClick = () => {
    if (lockedToday) {
      setCorrectionRequest({
        title: "Desfazer ajuste em dia fechado",
        description: `Hoje já foi fechado (fechamento de ${lockingClosing(today)?.dateCivil ?? today}). Desfazer o ajuste entra como correção registrada, com o motivo guardado.`,
        confirmLabel: "Desfazer como correção",
        onConfirm: async (reason) => {
          setCorrectionRequest(null);
          await undoAdjustment({ reason });
        },
      });
      return;
    }
    void undoAdjustment();
  };

  const rows = plan
    ? [
        {
          label: "Gaveta",
          before: plan.current.gavetaCents,
          counted: plan.declared.gavetaCents,
          after: plan.finalBalances.gavetaCents,
        },
        {
          label: "Conta",
          before: plan.current.contaCents,
          counted: plan.declared.contaCents,
          after: plan.finalBalances.contaCents,
        },
        {
          label: "Maquininha",
          before: plan.current.maquininhaCents,
          counted: plan.declared.maquininhaCents,
          after: plan.finalBalances.maquininhaCents,
        },
      ]
    : [];

  return (
    <div className={styles.panel}>
      <h3 className={styles.title}>Ajustar para o dinheiro de hoje</h3>
      <p className={styles.lead}>
        Conte quanto tem hoje em cada lugar. O app cria as movimentações de hoje
        para os saldos baterem com o contado — sem mudar nenhum lançamento antigo.
      </p>

      {unorganizedCount > 0 && (
        <div className="fm-feedback fm-feedback-error" role="status">
          <p>
            Primeiro coloque tudo na Conta (Pix) — ainda há{" "}
            {unorganizedCount === 1
              ? "1 movimentação sem lugar"
              : `${unorganizedCount} movimentações sem lugar`}
            . Depois este ajuste acerta a Gaveta e a Maquininha.
          </p>
          {onOrganize && (
            <button type="button" className="fm-btn fm-btn-primary" onClick={onOrganize}>
              Ir para Organizar lugares
            </button>
          )}
        </div>
      )}

      <div className={styles.inputs}>
        <div>
          <label className="fm-field-label" htmlFor="reconcile-gaveta">
            Quanto tem hoje na Gaveta? (R$)
          </label>
          <input
            id="reconcile-gaveta"
            inputMode="decimal"
            value={gavetaInput}
            onChange={(e) => {
              setGavetaInput(e.target.value);
              setConfirming(false);
            }}
          />
          <p className="fm-hint">Conte o dinheiro vivo da gaveta.</p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="reconcile-conta">
            Quanto tem hoje na Conta? (R$)
          </label>
          <input
            id="reconcile-conta"
            inputMode="decimal"
            value={contaInput}
            onChange={(e) => {
              setContaInput(e.target.value);
              setConfirming(false);
            }}
          />
          <p className="fm-hint">Veja no extrato do banco.</p>
        </div>
        <div>
          <label className="fm-field-label" htmlFor="reconcile-maquininha">
            Quanto a Maquininha ainda vai pagar? (R$)
          </label>
          <input
            id="reconcile-maquininha"
            inputMode="decimal"
            value={maquininhaInput}
            onChange={(e) => {
              setMaquininhaInput(e.target.value);
              setConfirming(false);
            }}
          />
          <p className="fm-hint">Vendas no cartão que ainda não caíram.</p>
        </div>
      </div>

      {!inputsValid && (
        <p className="fm-feedback fm-feedback-error">
          Confira os três valores contados para ver o ajuste.
        </p>
      )}

      {plan && plan.blockedReason && unorganizedCount === 0 && (
        <p className="fm-feedback fm-feedback-error" role="status">
          {plan.blockedReason}
        </p>
      )}

      {plan && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Lugar</th>
                <th>Hoje no app</th>
                <th>Você contou</th>
                <th>Depois do ajuste</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{formatCurrency(row.before)}</td>
                  <td>{formatCurrency(row.counted)}</td>
                  <td>
                    <strong>{formatCurrency(row.after)}</strong>
                  </td>
                </tr>
              ))}
              <tr className={styles.totalRow}>
                <th scope="row">Total</th>
                <td>{formatCurrency(plan.currentTotalCents)}</td>
                <td>{formatCurrency(plan.declaredTotalCents)}</td>
                <td>
                  <strong>{formatCurrency(plan.currentTotalCents)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {plan && plan.distributionOnly && plan.canApply && (
        <div className={styles.differenceBox} role="status">
          <strong>
            O total contado não bate com o app: diferença de{" "}
            {formatCurrency(Math.abs(plan.differenceCents))}{" "}
            {plan.differenceCents > 0 ? "a mais" : "a menos"}.
          </strong>
          <p>
            O ajuste acerta a Gaveta e a Maquininha com o contado e deixa essa
            diferença na Conta (fica {signedCurrency(plan.contaDifferenceCents)} em
            relação ao extrato) para você conferir depois. Nenhum lançamento de
            venda ou despesa é inventado para fechar a conta.
          </p>
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              disabled={busy || plan.transfers.length === 0}
              onClick={() => setConfirming(true)}
            >
              Ajustar só a distribuição
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-ghost"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setFeedback({
                  ok: true,
                  text: "Tudo bem: nada foi ajustado. Confira os lançamentos e volte aqui quando quiser.",
                });
              }}
            >
              Corrigir depois
            </button>
          </div>
        </div>
      )}

      {plan && plan.canApply && plan.transfers.length > 0 && (
        <div className={styles.transfers}>
          <h4>Movimentações de hoje que serão criadas</h4>
          <ul>
            {plan.transfers.map((transfer, index) => (
              <li key={`${transfer.fromPlace}-${transfer.toPlace}-${index}`}>
                {MONEY_PLACE_LABELS[transfer.fromPlace]} →{" "}
                {MONEY_PLACE_LABELS[transfer.toPlace]}:{" "}
                <strong>{formatCurrency(transfer.amountCents)}</strong>{" "}
                <span className="fm-pill fm-pill-neutral">Ajuste inicial</span>
              </li>
            ))}
          </ul>
          <p className="fm-hint">
            São movimentações de hoje, desfazíveis em Transações. Valores e datas
            dos lançamentos antigos não mudam.
          </p>
        </div>
      )}

      {plan && plan.canApply && plan.transfers.length === 0 && unorganizedCount === 0 && (
        <p className="fm-feedback fm-feedback-ok" role="status">
          Os saldos já batem com o contado. Nada a ajustar.
        </p>
      )}

      {plan && plan.canApply && plan.transfers.length > 0 && !confirming && !plan.distributionOnly && (
        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Conferir e ajustar
          </button>
        </div>
      )}

      {plan && confirming && plan.transfers.length > 0 && (
        <div className={styles.confirmBox} role="alertdialog" aria-label="Confirmar ajuste inicial">
          <p>
            Criar {plan.transfers.length === 1 ? "a movimentação" : `as ${plan.transfers.length} movimentações`}{" "}
            de hoje para os saldos baterem com o contado?
            {plan.distributionOnly
              ? " A diferença de total fica na Conta para conferir depois."
              : ""}{" "}
            Dá para desfazer depois.
          </p>
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              disabled={busy}
              onClick={handleApplyClick}
            >
              {busy ? "Ajustando…" : "Sim, ajustar agora"}
            </button>
            <button
              type="button"
              className="fm-btn fm-btn-ghost"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Voltar
            </button>
          </div>
        </div>
      )}

      {lastAdjustmentIds.length > 0 && (
        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-secondary"
            disabled={busy}
            onClick={handleUndoClick}
          >
            Desfazer ajuste inicial
          </button>
        </div>
      )}

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.text}
        </p>
      )}

      {correctionRequest && (
        <CorrectionReasonModal
          request={correctionRequest}
          onClose={() => setCorrectionRequest(null)}
        />
      )}
    </div>
  );
};
