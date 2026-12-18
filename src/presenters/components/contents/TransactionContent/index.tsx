// src/presenters/components/contents/TransactionContent/index.tsx
// Lista de transações agrupada por dia, rolagem contínua e totais do filtro.
import { useState, useMemo } from "react";
import { useTransaction } from "../../../contexts/TransactionContext";
import { ActiveViewProps, type EditingData } from "../../../pages/Dashboard";
import {
  addDaysCivil,
  civilDateToDate,
  startOfMonthCivil,
  todayCivilDate,
  type CivilPeriod,
} from "../../../../domain/civilDate";
import { normalizeNameKey } from "../../../../domain/services/fiado";
import { formatCurrency } from "../../../../utils/formatCurrency";
import { formatCount } from "../../../../utils/formatNumber";
import type { Transaction } from "../../../../domain/entities/Transaction";
import TransactionCard from "../../sections/transaction/TransactionCard";
import Metrics from "../../sections/transaction/Metrics";
import { EmptyState } from "../../shared/EmptyState";
import styles from "./transactionContent.module.css";

interface TransactionContentProps {
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  showAll?: boolean;
}

type GroupFilter = "all" | "in" | "out" | "credit";

const GROUP_CHIPS: { id: GroupFilter; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "in", label: "Entradas" },
  { id: "out", label: "Saídas" },
  { id: "credit", label: "Fiado" },
];

const PAGE_SIZE = 200;

function matchesGroup(t: Transaction, group: GroupFilter): boolean {
  switch (group) {
    case "in":
      return t.type === "sale" || t.type === "service" || t.type === "aporte";
    case "out":
      return t.type === "purchase" || t.type === "payment";
    case "credit":
      return t.type === "credit_sale" || t.type === "credit_service";
    default:
      return true;
  }
}

function signedCents(t: Transaction): number {
  return t.type === "purchase" || t.type === "payment"
    ? -t.valueCents
    : t.valueCents;
}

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

export default function TransactionContent({
  handleActiveView,
  showAll = false,
}: TransactionContentProps) {
  const { transactions } = useTransaction();

  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");
  const [typeFilter, setTypeFilter] = useState("");
  const [periodFilter, setPeriodFilter] = useState(showAll ? "all" : "month");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const period = useMemo<CivilPeriod>(() => {
    const today = todayCivilDate();
    if (periodFilter === "today") return { startCivil: today, endCivil: today };
    if (periodFilter === "week")
      return { startCivil: addDaysCivil(today, -6), endCivil: today };
    if (periodFilter === "month")
      return { startCivil: startOfMonthCivil(today), endCivil: today };
    return {};
  }, [periodFilter]);

  const displayed = useMemo(() => {
    let list = [...transactions].sort((a, b) =>
      b.dateCivil.localeCompare(a.dateCivil)
    );

    if (search.trim()) {
      const q = normalizeNameKey(search);
      list = list.filter(
        (t) =>
          normalizeNameKey(t.description || "").includes(q) ||
          normalizeNameKey(t.customerName || "").includes(q) ||
          (t.items || []).some((i) => normalizeNameKey(i.name).includes(q))
      );
    }

    if (typeFilter) {
      list = list.filter((t) => t.type === typeFilter);
    } else {
      list = list.filter((t) => matchesGroup(t, groupFilter));
    }

    if (period.startCivil || period.endCivil) {
      list = list.filter(
        (t) =>
          (!period.startCivil || t.dateCivil >= period.startCivil) &&
          (!period.endCivil || t.dateCivil <= period.endCivil)
      );
    }

    return showAll ? list : list.slice(0, 5);
  }, [transactions, search, groupFilter, typeFilter, period, showAll]);

  const totals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const t of displayed) {
      const signed = signedCents(t);
      if (signed >= 0) inflow += signed;
      else outflow += -signed;
    }
    return { inflow, outflow };
  }, [displayed]);

  const grouped = useMemo(() => {
    const visible = showAll ? displayed.slice(0, visibleCount) : displayed;
    const groups: { civil: string; items: Transaction[]; subtotal: number }[] = [];
    for (const t of visible) {
      const last = groups[groups.length - 1];
      if (last && last.civil === t.dateCivil) {
        last.items.push(t);
        last.subtotal += signedCents(t);
      } else {
        groups.push({ civil: t.dateCivil, items: [t], subtotal: signedCents(t) });
      }
    }
    return groups;
  }, [displayed, visibleCount, showAll]);

  const hasActiveFilter =
    search.trim() !== "" || groupFilter !== "all" || typeFilter !== "" || periodFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setGroupFilter("all");
    setTypeFilter("");
    setPeriodFilter("all");
    setVisibleCount(PAGE_SIZE);
  };

  const resetVisible = () => setVisibleCount(PAGE_SIZE);

  return (
    <div className={styles.container}>
      <Metrics
        transactions={transactions}
        period={period}
        onCreditClick={() => handleActiveView("credit-sales")}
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
            placeholder="Buscar por descrição, cliente ou produto..."
            aria-label="Buscar transação"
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

        <div className="fm-chips" role="group" aria-label="Filtrar por grupo">
          {GROUP_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`fm-chip ${groupFilter === chip.id && !typeFilter ? "fm-chip-active" : ""}`}
              aria-pressed={groupFilter === chip.id && !typeFilter}
              onClick={() => {
                setGroupFilter(chip.id);
                setTypeFilter("");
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
            aria-label="Tipo específico"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              resetVisible();
            }}
          >
            <option value="">Tipo específico: todos</option>
            <option value="sale">Venda</option>
            <option value="credit_sale">Fiado</option>
            <option value="purchase">Compra</option>
            <option value="aporte">Aporte</option>
            <option value="service">Serviço</option>
            <option value="credit_service">Serviço Fiado</option>
            <option value="payment">Pagamento</option>
          </select>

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
            {typeFilter && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setTypeFilter("")}>
                Tipo específico ×
              </button>
            )}
            {!typeFilter && groupFilter !== "all" && (
              <button type="button" className="fm-chip fm-chip-removable" onClick={() => setGroupFilter("all")}>
                {GROUP_CHIPS.find((c) => c.id === groupFilter)?.label} ×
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

      {/* Totais do filtro */}
      <div className="fm-totalsbar" role="status">
        <span>
          <strong>{formatCount(displayed.length)}</strong>{" "}
          {displayed.length === 1 ? "transação" : "transações"}
        </span>
        <span>
          Entradas lançadas <strong>{formatCurrency(totals.inflow)}</strong>
        </span>
        <span>
          Saídas lançadas <strong>− {formatCurrency(totals.outflow)}</strong>
        </span>
      </div>

      {/* Lista agrupada por dia */}
      {displayed.length === 0 ? (
        hasActiveFilter ? (
          <EmptyState
            variant="no-results"
            title="Nenhuma transação encontrada"
            text={
              search.trim()
                ? `Nada para “${search.trim()}” com os filtros atuais.`
                : "Nenhuma transação com os filtros atuais."
            }
            actionLabel="Limpar busca e filtros"
            onAction={clearFilters}
          />
        ) : (
          <EmptyState
            variant="first"
            title="Nenhuma transação ainda"
            text="Registre a primeira venda, compra ou serviço pelo botão Novo registro."
            actionLabel="Novo registro"
            onAction={() => handleActiveView("new-transaction")}
          />
        )
      ) : (
        <div className={styles.groups}>
          {grouped.map((group) => (
            <section key={group.civil} aria-label={dayLabel(group.civil)}>
              <div className={styles.dayHead}>
                <span className={styles.dayLabel}>{dayLabel(group.civil)}</span>
                <span
                  className={`${styles.dayTotal} ${group.subtotal < 0 ? styles.dayNegative : styles.dayPositive}`}
                >
                  {formatCurrency(group.subtotal)}
                </span>
              </div>
              <div className="fm-list">
                {group.items.map((t) => (
                  <div key={t.id} className="fm-list-item">
                    <TransactionCard
                      transaction={t}
                      handleActiveView={handleActiveView}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}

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

      {!showAll && displayed.length === 5 && transactions.length > 5 && (
        <button
          className="fm-btn fm-btn-secondary"
          onClick={() => handleActiveView("transactions")}
        >
          Ver todas as {formatCount(transactions.length)} transações
        </button>
      )}
    </div>
  );
}
