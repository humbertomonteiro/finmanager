// src/presenters/components/sections/places/OrganizePlacesPage/index.tsx
// Tela "Organizar lugares": classifica em lote os lançamentos antigos
// sem lugar do dinheiro (Gaveta × Conta × Maquininha), com sugestões
// pela descrição, revisão um por um e desfazer. Celular primeiro.
import React, { useMemo, useState } from "react";
import { FaWallet } from "react-icons/fa6";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { useMoneyPlaces } from "../../../../contexts/MoneyPlacesContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import {
  MONEY_PLACE_LABELS,
  MONEY_PLACES,
  type MoneyPlace,
} from "../../../../../domain/entities/MoneyTransfer";
import type { Transaction } from "../../../../../domain/entities/Transaction";
import { formatCivilDate } from "../../../../../domain/civilDate";
import { computePlaceBalances } from "../../../../../domain/services/moneyPlaces";
import {
  collectUnorganized,
  groupUnorganized,
  organizeProgress,
  pixBaselinePreview,
  planAssignments,
  type OrganizableEntry,
  type OrganizeGroup,
  type PlaceAssignment,
} from "../../../../../domain/services/organizePlaces";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { errorMessage } from "../../../../../utils/errorMessage";
import { CollapsibleSection } from "../../../shared/CollapsibleSection";
import { PlaceReconciliationPanel } from "../PlaceReconciliationPanel";
import { EmptyState } from "../../../shared/EmptyState";
import { TransactionDetails } from "../../transaction/TransactionDetails";
import type { ActiveViewProps, EditingData } from "../../../../pages/Dashboard";
import styles from "./organizePlacesPage.module.css";

interface OrganizePlacesPageProps {
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onOpenOrder?: (orderId: string) => void;
}

interface LastAction {
  assignments: PlaceAssignment[];
  label: string;
}

const ONE_BY_ONE_PAGE = 50;

function isPermissionError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (code === "permission-denied") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /permission|PERMISSION_DENIED/i.test(message);
}

export const OrganizePlacesPage: React.FC<OrganizePlacesPageProps> = ({
  handleActiveView,
  onOpenOrder,
}) => {
  const { transactions, creditPayments } = useTransaction();
  const { orderPayments } = useOrders();
  const { moneyTransfers, assignPlaces, restorePlaces } = useMoneyPlaces();
  const { settings, saveSettings } = useSettings();

  const [skippedGroups, setSkippedGroups] = useState<Set<string>>(new Set());
  const [rememberByGroup, setRememberByGroup] = useState<Record<string, boolean>>({});
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [visibleOneByOne, setVisibleOneByOne] = useState(ONE_BY_ONE_PAGE);
  const [baselineConfirming, setBaselineConfirming] = useState(false);

  const entries = useMemo(
    () => ({ transactions, creditPayments, orderPayments, moneyTransfers }),
    [transactions, creditPayments, orderPayments, moneyTransfers]
  );
  const progress = useMemo(() => organizeProgress(entries), [entries]);
  const unorganized = useMemo(() => collectUnorganized(entries), [entries]);
  const groups = useMemo(() => groupUnorganized(unorganized), [unorganized]);
  const balances = useMemo(() => computePlaceBalances(entries), [entries]);
  const baseline = useMemo(() => pixBaselinePreview(entries), [entries]);

  const visibleGroups = groups.filter((group) => !skippedGroups.has(group.id));

  // "Um por um": o que não está num grupo com sugestão ativa — os
  // grupos sem pista e os grupos pulados.
  const oneByOne = useMemo(() => {
    const inActiveSuggestedGroup = new Set<string>();
    for (const group of groups) {
      if (group.keyword && !skippedGroups.has(group.id)) {
        for (const entry of group.entries) inActiveSuggestedGroup.add(entry.key);
      }
    }
    return unorganized.filter((entry) => !inActiveSuggestedGroup.has(entry.key));
  }, [groups, skippedGroups, unorganized]);

  const percent =
    progress.totalMovements > 0
      ? Math.round((progress.organizedCount / progress.totalMovements) * 100)
      : 100;

  const handleError = (error: unknown) => {
    if (isPermissionError(error)) {
      setFeedback({
        message:
          "Não consegui salvar agora. Pode ser que a atualização do app ainda precise ser ativada — tente de novo daqui a pouco.",
        ok: false,
      });
      return;
    }
    setFeedback({ message: errorMessage(error), ok: false });
  };

  const rememberRule = async (keyword: string, place: MoneyPlace) => {
    const withoutSame = settings.placeRules.filter(
      (rule) => rule.keyword.toLowerCase() !== keyword.toLowerCase()
    );
    await saveSettings({
      ...settings,
      placeRules: [...withoutSame, { keyword, place }],
    });
  };

  const applyTo = async (
    targets: OrganizableEntry[],
    place: MoneyPlace,
    label: string,
    group?: OrganizeGroup
  ) => {
    if (targets.length === 0 || applyingKey) return;
    const assignments = planAssignments(targets, place);
    setApplyingKey(group ? `group-${group.id}` : `entry-${targets[0].key}`);
    setFeedback(null);
    try {
      await assignPlaces(assignments);
      setLastAction({ assignments, label });
      let message = label;
      if (group?.keyword && (rememberByGroup[group.id] ?? true)) {
        try {
          await rememberRule(group.keyword, place);
          message += " Guardei a regra para lançamentos parecidos.";
        } catch {
          message += " (Não consegui guardar a regra para os próximos.)";
        }
      }
      setFeedback({ message, ok: true });
    } catch (error) {
      handleError(error);
    } finally {
      setApplyingKey(null);
    }
  };

  const applyGroup = (group: OrganizeGroup, place: MoneyPlace) =>
    applyTo(
      group.entries,
      place,
      `${formatCount(group.count)} ${group.count === 1 ? "lançamento foi" : "lançamentos foram"} para ${MONEY_PLACE_LABELS[place]}.`,
      group
    );

  const applyEntry = (entry: OrganizableEntry, place: MoneyPlace) =>
    applyTo([entry], place, `“${entry.title}” foi para ${MONEY_PLACE_LABELS[place]}.`);

  /** "Começar do zero por Pix": todo o histórico sem lugar vai para a Conta. */
  const applyBaseline = async () => {
    if (baseline.assignments.length === 0 || applyingKey) return;
    setApplyingKey("baseline");
    setFeedback(null);
    try {
      await assignPlaces(baseline.assignments);
      setLastAction({
        assignments: baseline.assignments,
        label: `${formatCount(baseline.movementCount)} ${baseline.movementCount === 1 ? "movimentação colocada" : "movimentações colocadas"} na Conta (Pix).`,
      });
      setBaselineConfirming(false);
      setFeedback({
        message:
          "Pronto: tudo está na Conta. Agora ajuste para o dinheiro de hoje aqui embaixo — conte a Gaveta, a Conta e a Maquininha.",
        ok: true,
      });
    } catch (error) {
      handleError(error);
    } finally {
      setApplyingKey(null);
    }
  };

  const undoLast = async () => {
    if (!lastAction || applyingKey) return;
    setApplyingKey("undo");
    setFeedback(null);
    try {
      await restorePlaces(lastAction.assignments);
      setLastAction(null);
      setFeedback({ message: "Pronto, voltei como estava.", ok: true });
    } catch (error) {
      handleError(error);
    } finally {
      setApplyingKey(null);
    }
  };

  const skipGroup = (group: OrganizeGroup) => {
    setSkippedGroups((prev) => new Set(prev).add(group.id));
    setFeedback({
      message: "Grupo pulado. Os lançamentos dele estão em “Um por um”, aqui embaixo.",
      ok: true,
    });
  };

  const openEntry = (entry: OrganizableEntry) => {
    if (entry.transaction) {
      setSelectedTransaction(entry.transaction);
      return;
    }
    if (entry.orderPayment) {
      if (onOpenOrder) onOpenOrder(entry.orderPayment.orderId);
      else handleActiveView("orders");
      return;
    }
    handleActiveView("credit-sales");
  };

  const placeButtons = (
    onPick: (place: MoneyPlace) => void,
    suggested: MoneyPlace | null,
    ariaContext: string,
    disabled: boolean
  ) => (
    <div className={styles.placeButtons} role="group" aria-label={`Escolher lugar: ${ariaContext}`}>
      {MONEY_PLACES.map((place) => (
        <button
          key={place}
          type="button"
          className={`fm-btn ${suggested === place ? "fm-btn-primary" : "fm-btn-secondary"} ${styles.placeBtn}`}
          aria-label={`Colocar em ${MONEY_PLACE_LABELS[place]}: ${ariaContext}`}
          disabled={disabled}
          onClick={() => onPick(place)}
        >
          {MONEY_PLACE_LABELS[place]}
          {suggested === place && <span className={styles.suggestedTag}>Sugerido</span>}
        </button>
      ))}
    </div>
  );

  const allDone = progress.totalMovements > 0 && progress.unorganizedCount === 0;

  return (
    <div className={styles.container}>
      <section className={styles.card} aria-label="Organizar lugares">
        <h2 className={styles.cardTitle}>
          <FaWallet aria-hidden /> Organizar lugares
        </h2>
        <p className={styles.cardSub}>
          Alguns lançamentos antigos não dizem onde o dinheiro ficou: na
          gaveta, na conta ou na maquininha. Organize em grupos, de uma
          vez — os valores não mudam, só o lugar.
        </p>

        <div className={styles.progressBox}>
          <div className={styles.progressMeta}>
            <span>
              <strong>
                {formatCount(progress.organizedCount)} de{" "}
                {formatCount(progress.totalMovements)}
              </strong>{" "}
              organizados
            </span>
            {!allDone && progress.totalMovements > 0 && (
              <span>
                Faltam {formatCount(progress.unorganizedCount)} ·{" "}
                {formatCurrency(progress.unorganizedNetCents)} sem lugar
              </span>
            )}
          </div>
          <div
            className={styles.track}
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da organização"
          >
            <div className={styles.fill} style={{ width: `${percent}%` }} />
          </div>
        </div>

        {feedback && (
          <p
            className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
            role="status"
          >
            {feedback.message}
          </p>
        )}

        {lastAction && (
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              disabled={applyingKey !== null}
              onClick={() => void undoLast()}
            >
              {applyingKey === "undo" ? "Desfazendo…" : "Desfazer"}
            </button>
          </div>
        )}
      </section>

      {baseline.movementCount > 0 && (
        <section className={styles.card} aria-label="Começar do zero por Pix">
          <h3 className={styles.doneTitle}>Jeito mais fácil: começar do zero por Pix</h3>
          <p className={styles.cardSub}>
            Em vez de classificar lançamento por lançamento, coloque todo o
            histórico sem lugar na Conta de uma vez. Depois você acerta a
            Gaveta e a Maquininha com movimentações de hoje, até bater com o
            dinheiro que tem agora.
          </p>
          <div className={styles.baselinePreview}>
            <div className="fm-kv">
              <span className="fm-kv-label">Movimentações sem lugar</span>
              <span className="fm-kv-value">
                {formatCount(baseline.movementCount)} em{" "}
                {formatCount(baseline.documentCount)}{" "}
                {baseline.documentCount === 1 ? "lançamento" : "lançamentos"}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Entradas sem lugar</span>
              <span className="fm-kv-value">{formatCurrency(baseline.inflowCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Saídas sem lugar</span>
              <span className="fm-kv-value">{formatCurrency(baseline.outflowCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Resultado sem lugar</span>
              <span className="fm-kv-value">{formatCurrency(baseline.netCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Já têm lugar certo (não mudam)</span>
              <span className="fm-kv-value">
                {formatCount(baseline.alreadyPlacedCount)}{" "}
                {baseline.alreadyPlacedCount === 1 ? "movimentação" : "movimentações"}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Conta: hoje → depois</span>
              <span className="fm-kv-value">
                {formatCurrency(baseline.balancesBefore.contaCents)} →{" "}
                {formatCurrency(baseline.balancesAfter.contaCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Não informado: hoje → depois</span>
              <span className="fm-kv-value">
                {formatCurrency(baseline.balancesBefore.naoInformadoCents)} →{" "}
                {formatCurrency(baseline.balancesAfter.naoInformadoCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Saldo em caixa (total)</span>
              <span className="fm-kv-value">
                {formatCurrency(baseline.balancesAfter.totalCents)} — continua o mesmo
              </span>
            </div>
          </div>
          <p className="fm-hint">
            {formatCount(baseline.alreadyPlacedCount)}{" "}
            {baseline.alreadyPlacedCount === 1
              ? "lançamento já tem lugar certo e não será alterado"
              : "lançamentos já têm lugar certo e não serão alterados"}
            {baseline.explicitMethodCount > 0
              ? ` (${formatCount(baseline.explicitMethodCount)} com Pix, dinheiro ou cartão registrados)`
              : ""}
            .
          </p>
          {!baselineConfirming ? (
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                disabled={applyingKey !== null}
                onClick={() => setBaselineConfirming(true)}
              >
                Colocar tudo na Conta (Pix)
              </button>
            </div>
          ) : (
            <div className={styles.baselineConfirm} role="alertdialog" aria-label="Confirmar colocar tudo na Conta">
              <p>
                Colocar {formatCount(baseline.movementCount)}{" "}
                {baseline.movementCount === 1 ? "movimentação" : "movimentações"} na
                Conta? Isso não muda valores nem datas — só diz que esse dinheiro
                está na conta. Depois você ajusta com movimentações. Dá para
                desfazer.
              </p>
              <div className="fm-actions">
                <button
                  type="button"
                  className="fm-btn fm-btn-primary"
                  disabled={applyingKey !== null}
                  onClick={() => void applyBaseline()}
                >
                  {applyingKey === "baseline" ? "Colocando…" : "Sim, colocar tudo na Conta"}
                </button>
                <button
                  type="button"
                  className="fm-btn fm-btn-ghost"
                  disabled={applyingKey !== null}
                  onClick={() => setBaselineConfirming(false)}
                >
                  Voltar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {progress.totalMovements === 0 ? (
        <section className={styles.card} aria-label="Nada para organizar">
          <EmptyState
            variant="first"
            title="Nenhum lançamento ainda"
            text="Quando houver lançamentos, os lugares do dinheiro aparecem aqui para organizar."
          />
        </section>
      ) : allDone ? (
        <section className={styles.card} aria-label="Tudo organizado">
          <h3 className={styles.doneTitle}>Tudo organizado</h3>
          <p className={styles.cardSub}>
            Todos os lançamentos têm lugar. É assim que o dinheiro está
            dividido agora:
          </p>
          <div className="fm-kv">
            <span className="fm-kv-label">Gaveta (dinheiro vivo)</span>
            <span className="fm-kv-value">{formatCurrency(balances.gavetaCents)}</span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Conta (Pix que já caiu)</span>
            <span className="fm-kv-value">{formatCurrency(balances.contaCents)}</span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Maquininha (cartão a cair)</span>
            <span className="fm-kv-value">{formatCurrency(balances.maquininhaCents)}</span>
          </div>
          <div className="fm-kv">
            <span className="fm-kv-label">Saldo em caixa (total)</span>
            <span className="fm-kv-value">{formatCurrency(balances.totalCents)}</span>
          </div>
          <div className={styles.reconciliation}>
            <PlaceReconciliationPanel
              balances={balances}
              unorganizedCount={progress.unorganizedCount}
            />
          </div>
        </section>
      ) : (
        <>
          <section aria-label="Grupos sugeridos" className={styles.groups}>
            <h3 className={styles.sectionTitle}>Grupos sugeridos</h3>
            <p className="fm-hint">
              Toque num lugar para organizar o grupo inteiro de uma vez.
              Colocar na Maquininha aqui só organiza o saldo: não cria
              taxa nem previsão de queda.
            </p>
            {visibleGroups.length === 0 ? (
              <p className="fm-hint">
                Nenhum grupo esperando. O restante está em “Um por um”.
              </p>
            ) : (
              visibleGroups.map((group) => (
                <CollapsibleSection
                  key={group.id}
                  title={group.title}
                  summary={`${formatCount(group.count)} · ${formatCurrency(group.totalCents)}`}
                  defaultOpen={group.suggestedPlace !== null}
                >
                  <p className={styles.groupReason}>{group.reason}</p>
                  <p className="fm-hint">
                    {formatCount(group.count)}{" "}
                    {group.count === 1 ? "lançamento" : "lançamentos"} ·{" "}
                    {formatCurrency(group.totalCents)} · de{" "}
                    {formatCivilDate(group.fromCivil)} a{" "}
                    {formatCivilDate(group.toCivil)}
                  </p>
                  {group.examples.length > 0 && (
                    <ul className={styles.examples}>
                      {group.examples.map((example) => (
                        <li key={example} className={styles.example}>
                          {example}
                        </li>
                      ))}
                    </ul>
                  )}
                  {group.keyword && (
                    <label className={styles.rememberRow}>
                      <input
                        type="checkbox"
                        checked={rememberByGroup[group.id] ?? true}
                        onChange={(event) =>
                          setRememberByGroup((prev) => ({
                            ...prev,
                            [group.id]: event.target.checked,
                          }))
                        }
                      />
                      <span>
                        Lembrar para lançamentos parecidos (palavra “
                        {group.keyword}”)
                      </span>
                    </label>
                  )}
                  {placeButtons(
                    (place) => void applyGroup(group, place),
                    group.suggestedPlace,
                    group.title,
                    applyingKey !== null
                  )}
                  <div className="fm-actions">
                    <button
                      type="button"
                      className="fm-btn fm-btn-ghost"
                      aria-label={`Pular grupo: ${group.title}`}
                      disabled={applyingKey !== null}
                      onClick={() => skipGroup(group)}
                    >
                      Pular
                    </button>
                  </div>
                </CollapsibleSection>
              ))
            )}
          </section>

          <section aria-label="Um por um" className={styles.groups}>
            <h3 className={styles.sectionTitle}>Um por um</h3>
            <p className="fm-hint">
              Os lançamentos sem pista clara, um de cada vez. Toque no
              lançamento para ver os detalhes.
            </p>
            {oneByOne.length === 0 ? (
              <p className="fm-hint">
                Nada aqui: organize os grupos acima ou pule um grupo para
                ver os lançamentos dele um por um.
              </p>
            ) : (
              <>
                <div className="fm-list">
                  {oneByOne.slice(0, visibleOneByOne).map((entry) => (
                    <div key={entry.key} className={`fm-list-item ${styles.entryItem}`}>
                      <button
                        type="button"
                        className={styles.entryMain}
                        onClick={() => openEntry(entry)}
                        aria-label={`Ver detalhes: ${entry.title}, ${formatCurrency(entry.signedCents)}`}
                      >
                        <span className="fm-row-main">
                          <span className={`${styles.entryTitle}`}>{entry.title}</span>
                          <span className="fm-row-meta">
                            {formatCivilDate(entry.dateCivil)} · {entry.typeLabel}
                            {entry.legacyFiado ? " · fiado antigo" : ""}
                          </span>
                        </span>
                        <span className="fm-row-side">
                          <span
                            className={`fm-row-value ${entry.signedCents < 0 ? styles.valueNegative : ""}`}
                          >
                            {formatCurrency(entry.signedCents)}
                          </span>
                        </span>
                      </button>
                      {placeButtons(
                        (place) => void applyEntry(entry, place),
                        null,
                        entry.title,
                        applyingKey !== null
                      )}
                    </div>
                  ))}
                </div>
                {oneByOne.length > visibleOneByOne && (
                  <button
                    type="button"
                    className="fm-btn fm-btn-secondary"
                    onClick={() => setVisibleOneByOne((count) => count + ONE_BY_ONE_PAGE)}
                  >
                    Mostrar mais ({formatCount(oneByOne.length - visibleOneByOne)} restantes)
                  </button>
                )}
              </>
            )}
          </section>
        </>
      )}

      {selectedTransaction && (
        <TransactionDetails
          transaction={selectedTransaction}
          handleActiveView={(view, data) => {
            setSelectedTransaction(null);
            handleActiveView(view, data);
          }}
          onClose={() => setSelectedTransaction(null)}
        />
      )}
    </div>
  );
};
