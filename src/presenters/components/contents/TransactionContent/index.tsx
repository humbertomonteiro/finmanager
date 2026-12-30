// src/presenters/components/contents/TransactionContent/index.tsx
// Extrato unificado: transações, recebimentos de fiado e pagamentos de
// pedidos na mesma linha do tempo, agrupados por dia (recolhível) com
// totais de caixa que batem com o fechamento.
import { useState, useMemo } from "react";
import { useTransaction } from "../../../contexts/TransactionContext";
import { useOrders } from "../../../contexts/OrderContext";
import { useMoneyPlaces } from "../../../contexts/MoneyPlacesContext";
import { isLockedDayError } from "../../../../domain/services/cashClosing";
import { PLACE_FILTERS, placeLabel, type PlaceFilter } from "../../../../domain/services/moneyPlaces";
import {
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../sections/closing/CorrectionReason";
import { errorMessage } from "../../../../utils/errorMessage";
import { ActiveViewProps, type EditingData } from "../../../pages/Dashboard";
import {
  addDaysCivil,
  civilDateToDate,
  startOfMonthCivil,
  todayCivilDate,
  type CivilPeriod,
} from "../../../../domain/civilDate";
import { normalizeNameKey } from "../../../../domain/services/fiado";
import {
  buildTimeline,
  filterTimeline,
  timelineTotals,
  type TimelineEntry,
} from "../../../../domain/services/timeline";
import { formatCurrency } from "../../../../utils/formatCurrency";
import { formatCount } from "../../../../utils/formatNumber";
import TransactionCard from "../../sections/transaction/TransactionCard";
import { EmptyState } from "../../shared/EmptyState";
import { OrganizePlacesBanner } from "../../sections/places/OrganizePlacesBanner";
import styles from "./transactionContent.module.css";

interface TransactionContentProps {
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onOpenOrder?: (orderId: string) => void;
  showAll?: boolean;
}

const PAGE_SIZE = 200;

function dayLabel(civil: string): string {
  const today = todayCivilDate();
  if (civil === today) return "Hoje";
  if (civil === addDaysCivil(today, -1)) return "Ontem";
  const text = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(civilDateToDate(civil));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const KIND_PILLS: Record<TimelineEntry["kind"], string> = {
  venda: "fm-pill-green",
  servico: "fm-pill-purple",
  fiado: "fm-pill-amber",
  fiado_recebido: "fm-pill-green",
  pedido: "fm-pill-purple",
  compra: "fm-pill-neutral",
  pagamento: "fm-pill-neutral",
  aporte: "fm-pill-accent",
  ajuste: "fm-pill-neutral",
  transferencia: "fm-pill-accent",
};

export default function TransactionContent({
  handleActiveView,
  onOpenOrder,
  showAll = false,
}: TransactionContentProps) {
  const { transactions, creditPayments } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { moneyTransfers, reverseTransfer } = useMoneyPlaces();
  const [placeFilter, setPlaceFilter] = useState<PlaceFilter>("todos");
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const [correctionModal, setCorrectionModal] =
    useState<CorrectionModalRequest | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"tudo" | "entrou" | "saiu" | "fiado">("tudo");
  // Mesmo período inicial do Início ("Este mês"): os totais batem
  // entre as telas sem ela precisar alinhar nada.
  const [periodFilter, setPeriodFilter] = useState("month");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [closedDays, setClosedDays] = useState<Set<string>>(new Set());

  const period = useMemo<CivilPeriod>(() => {
    const today = todayCivilDate();
    if (periodFilter === "today") return { startCivil: today, endCivil: today };
    if (periodFilter === "week")
      return { startCivil: addDaysCivil(today, -6), endCivil: today };
    if (periodFilter === "month")
      return { startCivil: startOfMonthCivil(today), endCivil: today };
    return {};
  }, [periodFilter]);

  const timeline = useMemo(
    () =>
      buildTimeline(transactions, creditPayments, orderPayments, orders, moneyTransfers),
    [transactions, creditPayments, orderPayments, orders, moneyTransfers]
  );

  const displayed = useMemo(() => {
    let list = filterTimeline(timeline, "tudo", period, placeFilter);
    if (filter === "entrou") list = list.filter((e) => e.cashCents > 0);
    if (filter === "saiu") list = list.filter((e) => e.cashCents < 0);
    if (filter === "fiado") list = list.filter((e) => e.kind === "fiado" || e.kind === "fiado_recebido");
    if (search.trim()) {
      const q = normalizeNameKey(search);
      list = list.filter((e) => normalizeNameKey(e.searchText).includes(q));
    }
    return showAll ? list : list.slice(0, 5);
  }, [timeline, filter, period, placeFilter, search, showAll]);

  const totals = useMemo(() => timelineTotals(displayed), [displayed]);

  const grouped = useMemo(() => {
    const visible = showAll ? displayed.slice(0, visibleCount) : displayed;
    const groups: {
      civil: string;
      items: TimelineEntry[];
      cashBalance: number;
      fiadoSold: number;
    }[] = [];
    for (const entry of visible) {
      const last = groups[groups.length - 1];
      const fiadoSold =
        entry.kind === "fiado" ? entry.valueCents : 0;
      if (last && last.civil === entry.dateCivil) {
        last.items.push(entry);
        last.cashBalance += entry.cashCents;
        last.fiadoSold += fiadoSold;
      } else {
        groups.push({
          civil: entry.dateCivil,
          items: [entry],
          cashBalance: entry.cashCents,
          fiadoSold,
        });
      }
    }
    return groups;
  }, [displayed, visibleCount, showAll]);

  const hasActiveFilter =
    search.trim() !== "" ||
    filter !== "tudo" ||
    placeFilter !== "todos" ||
    periodFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setFilter("tudo");
    setPlaceFilter("todos");
    setPeriodFilter("all");
    setVisibleCount(PAGE_SIZE);
  };

  const resetVisible = () => setVisibleCount(PAGE_SIZE);

  const toggleDay = (civil: string) => {
    setClosedDays((prev) => {
      const next = new Set(prev);
      if (next.has(civil)) next.delete(civil);
      else next.add(civil);
      return next;
    });
  };

  const handleReverseTransfer = async (entry: TimelineEntry) => {
    if (!entry.moneyTransfer?.id) return;
    const transferId = entry.moneyTransfer.id;
    try {
      await reverseTransfer(transferId);
      setFeedback({ message: "Movimentação desfeita.", ok: true });
    } catch (error) {
      if (isLockedDayError(error)) {
        setCorrectionModal({
          title: "Desfazer movimentação em dia fechado",
          description: error.message,
          confirmLabel: "Desfazer com correção",
          onConfirm: async (reason) => {
            await reverseTransfer(transferId, { reason });
            setFeedback({ message: "Movimentação desfeita com correção registrada.", ok: true });
          },
        });
        return;
      }
      setFeedback({ message: errorMessage(error), ok: false });
    }
  };

  const openEntry = (entry: TimelineEntry) => {
    if (entry.kind === "pedido" && entry.orderId) {
      if (onOpenOrder) onOpenOrder(entry.orderId);
      else handleActiveView("orders");
      return;
    }
    if (entry.kind === "fiado_recebido" || entry.kind === "fiado") {
      handleActiveView("credit-sales");
    }
  };

  return (
    <div className={styles.container}>

      <OrganizePlacesBanner
        entries={{ transactions, creditPayments, orderPayments, moneyTransfers }}
        onOpen={() => handleActiveView("organize-places")}
      />

      {/* Busca e filtros */}
      <div className={styles.filterBar}>
        <div className={`fm-search ${styles.searchBox}`}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="search"
            placeholder="Buscar por descrição, cliente, produto ou pedido..."
            aria-label="Buscar movimento"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetVisible();
            }}
          />
          {search && (
            <button
              className="fm-search-clear"
              onClick={() => setSearch("")}
              aria-label="Limpar busca"
            >
              ×
            </button>
          )}
        </div>

        <div className="fm-chips" role="group" aria-label="Filtrar extrato">
          {([
            { id: "tudo", label: "Tudo" },
            { id: "entrou", label: "Entrou" },
            { id: "saiu", label: "Saiu" },
            { id: "fiado", label: "Fiado" },
          ] as const).map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`fm-chip ${filter === chip.id ? "fm-chip-active" : ""}`}
              aria-pressed={filter === chip.id}
              onClick={() => { setFilter(chip.id); resetVisible(); }}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="fm-chips" role="group" aria-label="Filtrar por lugar do dinheiro">
          {PLACE_FILTERS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`fm-chip ${placeFilter === chip.id ? "fm-chip-active" : ""}`}
              aria-pressed={placeFilter === chip.id}
              onClick={() => {
                setPlaceFilter(chip.id);
                resetVisible();
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className={styles.selects}>
          <select
            className={styles.select}
            aria-label="Período"
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              resetVisible();
            }}
          >
            <option value="all">Todo período</option>
            <option value="today">Hoje</option>
            <option value="week">Últimos 7 dias</option>
            <option value="month">Este mês</option>
          </select>
        </div>

        {hasActiveFilter && (
          <div className="fm-chips" aria-label="Filtros ativos">
            {search.trim() && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setSearch("")}>
                Busca: “{search.trim()}” ×
              </button>
            )}
            {filter !== "tudo" && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setFilter("tudo")}>
                {{ entrou: "Entrou", saiu: "Saiu", fiado: "Fiado", tudo: "Tudo" }[filter]} ×
              </button>
            )}
            {placeFilter !== "todos" && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setPlaceFilter("todos")}>
                {PLACE_FILTERS.find((c) => c.id === placeFilter)?.label} ×
              </button>
            )}
            {periodFilter !== "all" && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setPeriodFilter("all")}>
                Período ×
              </button>
            )}
            <button type="button" className="fm-chip" onClick={clearFilters}>
              Limpar filtros
            </button>
          </div>
        )}
      </div>

      {/* Totais do filtro (caixa: bate com o fechamento) */}
      <div className="fm-totalsbar" role="status">
        <span>
          <strong>{formatCount(totals.count)}</strong>{" "}
          {totals.count === 1 ? "movimento" : "movimentos"}
        </span>
        <span>
          Entrou <strong>{formatCurrency(totals.receivedCents)}</strong>
        </span>
        <span>
          Saiu <strong>− {formatCurrency(totals.outflowCents)}</strong>
        </span>
        <span>
          Saldo <strong>{formatCurrency(totals.balanceCents)}</strong>
        </span>
      </div>

      {/* Lista agrupada por dia, cada dia recolhível */}
      {displayed.length === 0 ? (
        hasActiveFilter ? (
          <EmptyState
            variant="no-results"
            title="Nenhum movimento encontrado"
            text={
              search.trim()
                ? `Nada para “${search.trim()}” com os filtros atuais.`
                : "Nenhum movimento com os filtros atuais."
            }
            actionLabel="Limpar busca e filtros"
            onAction={clearFilters}
          />
        ) : (
          <EmptyState
            variant="first"
            title="Nenhum movimento ainda"
            text="Registre a primeira venda, compra ou serviço pelo botão Novo registro."
            actionLabel="Novo registro"
            onAction={() => handleActiveView("new-transaction")}
          />
        )
      ) : (
        <div className={styles.groups}>
          {grouped.map((group) => {
            const closed = closedDays.has(group.civil);
            return (
              <section key={group.civil} className={styles.dayBlock} aria-label={dayLabel(group.civil)}>
                <button
                  type="button"
                  className={styles.dayHead}
                  aria-expanded={!closed}
                  onClick={() => toggleDay(group.civil)}
                >
                  <span className={styles.dayLabel}>{dayLabel(group.civil)}</span>
                  <span className={styles.dayHeadSide}>
                    {group.fiadoSold > 0 && (
                      <span className={styles.dayFiado}>
                        vendeu fiado {formatCurrency(group.fiadoSold)}
                      </span>
                    )}
                    <span
                      className={`${styles.dayTotal} ${group.cashBalance < 0 ? styles.dayNegative : styles.dayPositive}`}
                    >
                      {formatCurrency(group.cashBalance)}
                    </span>
                    <span className={`${styles.chevron} ${closed ? "" : styles.chevronOpen}`} aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </span>
                </button>
                {!closed && (
                  <div className="fm-list">
                    {group.items.map((entry) =>
                      entry.transaction && entry.kind !== "fiado_recebido" ? (
                        <div key={entry.key} className="fm-list-item">
                          <TransactionCard
                            transaction={entry.transaction}
                            handleActiveView={handleActiveView}
                          />
                        </div>
                      ) : (
                        <div key={entry.key} className="fm-list-item">
                          <div className="fm-row">
                            <button
                              type="button"
                              className={styles.entryMain}
                              onClick={() => openEntry(entry)}
                              aria-label={`${entry.badgeLabel}: ${entry.title}, ${formatCurrency(entry.valueCents)}`}
                            >
                              <span className="fm-row-main">
                                <span className="fm-row-title">{entry.title}</span>
                                <span className="fm-row-meta">
                                  {entry.subtitle}
                                  {entry.kind !== "transferencia"
                                    ? ` · ${placeLabel(entry.place)}`
                                    : ""}
                                </span>
                              </span>
                              <span className="fm-row-side">
                                <span className={`fm-pill ${KIND_PILLS[entry.kind]}`}>
                                  {entry.badgeLabel}
                                </span>
                                <span className="fm-row-value">
                                  {formatCurrency(entry.valueCents)}
                                </span>
                              </span>
                            </button>
                            {entry.kind === "transferencia" && (
                              <button
                                type="button"
                                className="fm-link-btn"
                                onClick={() => void handleReverseTransfer(entry)}
                              >
                                Desfazer
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </section>
            );
          })}

          {showAll && displayed.length > visibleCount && (
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            >
              Mostrar mais ({formatCount(displayed.length - visibleCount)} restantes)
            </button>
          )}
        </div>
      )}

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      {correctionModal && (
        <CorrectionReasonModal
          request={correctionModal}
          onClose={() => setCorrectionModal(null)}
        />
      )}

      {!showAll && displayed.length === 5 && timeline.length > 5 && (
        <button
          className="fm-btn fm-btn-secondary"
          onClick={() => handleActiveView("transactions")}
        >
          Ver todos os {formatCount(timeline.length)} movimentos
        </button>
      )}
    </div>
  );
}
