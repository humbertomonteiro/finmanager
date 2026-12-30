// src/presenters/components/contents/DashboardContent/index.tsx
// Início em 3 andares: saldo + KPIs comparados, caixa de hoje e
// "Precisa de atenção", gráfico de 7 dias e listas curtas.
import { useMemo, useState } from "react";
import { useTransaction } from "../../../contexts/TransactionContext";
import { useOrders } from "../../../contexts/OrderContext";
import { useProduct } from "../../../contexts/ProductContext";
import { useClosing } from "../../../contexts/ClosingContext";
import { useSettings } from "../../../contexts/SettingsContext";
import { useMoneyPlaces } from "../../../contexts/MoneyPlacesContext";
import {
  cardSettlements,
  computePlaceBalances,
  type CardSettlementSource,
} from "../../../../domain/services/moneyPlaces";
import { isLockedDayError } from "../../../../domain/services/cashClosing";
import {
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../sections/closing/CorrectionReason";
import { DateField } from "../../shared/DateField";
import { parseMoneyToCents } from "../../../../domain/money";
import { errorMessage } from "../../../../utils/errorMessage";
import { MONEY_PLACE_LABELS, type MoneyPlace } from "../../../../domain/entities/MoneyTransfer";
import {
  assessMargin,
  fixedCostsPercentage,
} from "../../../../domain/services/pricing";
import {
  computeDaySummary,
  differenceLabel,
  unclosedEntryDates,
} from "../../../../domain/services/cashClosing";
import { formatCurrency } from "../../../../utils/formatCurrency";
import {
  formatCount,
  formatCurrencyShort,
  formatPercent,
} from "../../../../utils/formatNumber";
import {
  addDaysCivil,
  civilDateToDate,
  civilInPeriod,
  diffDaysCivil,
  formatCivilDate,
  startOfMonthCivil,
  todayCivilDate,
  type CivilPeriod,
} from "../../../../domain/civilDate";
import {
  periodNetCents,
  summarizeTransactions,
} from "../../../../domain/services/FinancialSummary";
import { PeriodDetailsBreakdown } from "./PeriodDetailsBreakdown";
import {
  deliveryLabel,
  deliveryUrgency,
  ordersDueThisWeek,
  summarizeOrders,
} from "../../../../domain/services/orders";
import {
  buildFiadoGroups,
  dueLabel,
  groupKeyForSale,
  isOverdueSale,
  summarizeFiado,
} from "../../../../domain/services/fiado";
import { useCustomer } from "../../../contexts/CustomerContext";
import { CollapsibleSection } from "../../shared/CollapsibleSection";
import { OrganizePlacesBanner } from "../../sections/places/OrganizePlacesBanner";
import { PlaceReconciliationPanel } from "../../sections/places/PlaceReconciliationPanel";
import { organizeProgress } from "../../../../domain/services/organizePlaces";
import {
  buildTimeline,
  type TimelineEntry,
} from "../../../../domain/services/timeline";
import { ActiveViewProps } from "../../../pages/Dashboard";
import styles from "./dashboardContent.module.css";

type Period = "today" | "week" | "month" | "all";

const PERIOD_LABELS: Record<Period, string> = {
  today: "Hoje",
  week: "7 dias",
  month: "Este mês",
  all: "Tudo",
};

function periodBounds(period: Period): CivilPeriod {
  const today = todayCivilDate();
  if (period === "today") return { startCivil: today, endCivil: today };
  if (period === "week") return { startCivil: addDaysCivil(today, -6), endCivil: today };
  if (period === "month") return { startCivil: startOfMonthCivil(today), endCivil: today };
  return {};
}

/** Período anterior equivalente (mesma duração, imediatamente antes). */
function previousPeriodBounds(period: Period): CivilPeriod | null {
  const bounds = periodBounds(period);
  if (!bounds.startCivil || !bounds.endCivil) return null;
  const length = diffDaysCivil(bounds.startCivil, bounds.endCivil);
  const prevEnd = addDaysCivil(bounds.startCivil, -1);
  const prevStart = addDaysCivil(prevEnd, -length);
  return { startCivil: prevStart, endCivil: prevEnd };
}

function deltaLabel(current: number, previous: number | null): string | null {
  if (previous === null) return null;
  if (previous === 0 && current === 0) return "igual ao período anterior";
  if (previous === 0) return "novo neste período";
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(pct) < 0.05) return "igual ao período anterior";
  const arrow = pct > 0 ? "▲" : "▼";
  return `${arrow} ${formatPercent(Math.abs(pct))} vs. período anterior`;
}

interface DashboardContentProps {
  handleActiveView: (view: ActiveViewProps) => void;
  onOpenOrder?: (orderId: string) => void;
}

export const DashboardContent: React.FC<DashboardContentProps> = ({
  handleActiveView,
  onOpenOrder,
}) => {
  const { transactions, creditPayments, fiadoCharges } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { products } = useProduct();
  const { settings } = useSettings();
  const { moneyTransfers, createTransfer, settleCardPayment } = useMoneyPlaces();
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferFrom, setTransferFrom] = useState<MoneyPlace>("gaveta");
  const [transferTo, setTransferTo] = useState<MoneyPlace>("conta");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferDate, setTransferDate] = useState(todayCivilDate());
  const [placesFeedback, setPlacesFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const [placesCorrection, setPlacesCorrection] =
    useState<CorrectionModalRequest | null>(null);
  const { customers } = useCustomer();
  const { closings, closingForDate } = useClosing();
  const [period, setPeriod] = useState<Period>("month");
  const [balanceExpanded, setBalanceExpanded] = useState(false);

  const today = todayCivilDate();

  // ── Fechamento de caixa ────────────────────────────────────────────────
  const cashToday = useMemo(() => {
    const entries = { transactions, creditPayments, orderPayments, moneyTransfers };
    return {
      today,
      summary: computeDaySummary(today, entries),
      closing: closingForDate(today),
      unclosed: unclosedEntryDates(entries, closings, today),
    };
  }, [transactions, creditPayments, orderPayments, moneyTransfers, closings, closingForDate, today]);

  const summary = useMemo(
    () =>
      summarizeTransactions(
        transactions,
        periodBounds(period),
        creditPayments,
        orders,
        orderPayments
      ),
    [transactions, period, creditPayments, orders, orderPayments]
  );
  // Taxas da maquininha já descontadas nas liquidações do período —
  // mesmo cálculo das Métricas de Transações, para as telas fecharem.
  const periodFeesCents = useMemo(
    () =>
      moneyTransfers
        .filter(
          (t) =>
            t.isActive &&
            t.feeCents > 0 &&
            civilInPeriod(t.dateCivil, periodBounds(period))
        )
        .reduce((sum, t) => sum + t.feeCents, 0),
    [moneyTransfers, period]
  );
  const previousSummary = useMemo(() => {
    const bounds = previousPeriodBounds(period);
    if (!bounds) return null;
    return summarizeTransactions(
      transactions,
      bounds,
      creditPayments,
      orders,
      orderPayments
    );
  }, [transactions, period, creditPayments, orders, orderPayments]);

  const allTime = useMemo(
    () =>
      summarizeTransactions(transactions, undefined, creditPayments, orders, orderPayments),
    [transactions, creditPayments, orders, orderPayments]
  );

  // ── Onde está o dinheiro (Gaveta × Conta × Maquininha) ────────────────
  const moneyEntries = useMemo(
    () => ({ transactions, creditPayments, orderPayments, moneyTransfers }),
    [transactions, creditPayments, orderPayments, moneyTransfers]
  );
  const placeBalances = useMemo(
    () => computePlaceBalances(moneyEntries),
    [moneyEntries]
  );
  const unorganizedCount = useMemo(
    () => organizeProgress(moneyEntries).unorganizedCount,
    [moneyEntries]
  );
  const settlements = useMemo(
    () =>
      cardSettlements(moneyEntries, {
        cardFeePercentage: settings.cardFeePercentage,
        cardSettlementDays: settings.cardSettlementDays,
      }),
    [moneyEntries, settings.cardFeePercentage, settings.cardSettlementDays]
  );
  const pendingSettlements = settlements.filter((x) => !x.settled);
  const nextSettlement = pendingSettlements[0];

  const handleSettle = async (source: CardSettlementSource) => {
    try {
      await settleCardPayment(source);
      setPlacesFeedback({
        message: `${formatCurrency(source.netCents)} caiu na conta (${source.title}).`,
        ok: true,
      });
    } catch (error) {
      if (isLockedDayError(error)) {
        setPlacesCorrection({
          title: "Confirmar queda em dia fechado",
          description: error.message,
          confirmLabel: "Confirmar com correção",
          onConfirm: async (reason) => {
            await settleCardPayment(source, todayCivilDate(), { reason });
            setPlacesFeedback({ message: "Queda confirmada com correção registrada.", ok: true });
          },
        });
        return;
      }
      setPlacesFeedback({ message: errorMessage(error), ok: false });
    }
  };

  const handleTransfer = async () => {
    const cents = parseMoneyToCents(transferAmount);
    if (cents === null || cents <= 0) {
      setPlacesFeedback({ message: "Informe um valor maior que zero.", ok: false });
      return;
    }
    if (transferFrom === transferTo) {
      setPlacesFeedback({ message: "Escolha lugares diferentes.", ok: false });
      return;
    }
    const kind =
      transferFrom === "gaveta" && transferTo === "conta"
        ? ("deposito" as const)
        : ("transferencia" as const);
    try {
      await createTransfer({
        kind,
        fromPlace: transferFrom,
        toPlace: transferTo,
        amountCents: cents,
        dateCivil: transferDate,
      });
      setPlacesFeedback({
        message: `${formatCurrency(cents)}: ${MONEY_PLACE_LABELS[transferFrom]} → ${MONEY_PLACE_LABELS[transferTo]}.`,
        ok: true,
      });
      setTransferAmount("");
      setTransferOpen(false);
    } catch (error) {
      if (isLockedDayError(error)) {
        setPlacesCorrection({
          title: "Movimentar dinheiro em dia fechado",
          description: error.message,
          confirmLabel: "Movimentar com correção",
          onConfirm: async (reason) => {
            await createTransfer({
              kind,
              fromPlace: transferFrom,
              toPlace: transferTo,
              amountCents: cents,
              dateCivil: transferDate,
              correction: { reason },
            });
            setPlacesFeedback({ message: "Movimentação registrada com correção.", ok: true });
            setTransferAmount("");
            setTransferOpen(false);
          },
        });
        return;
      }
      setPlacesFeedback({ message: errorMessage(error), ok: false });
    }
  };

  // ── Saldo em caixa (acumulado total) ───────────────────────────────────
  const caixa = {
    saldo: placeBalances.totalCents,
    entradas: allTime.cashInflowCents,
    // Saídas incluem as taxas da maquininha já descontadas, para
    // Entradas − Saídas fechar com o Saldo em caixa.
    saidas: allTime.cashOutflowCents + placeBalances.settledFeesCents,
    vendas: allTime.cashSalesCents,
    servicos: allTime.cashServicesCents,
    aportes: allTime.capitalContributionsCents,
    fiadosRecebidos: allTime.cashCreditReceivedCents,
    pedidosRecebidos: allTime.cashOrderReceivedCents,
    compras: transactions
      .filter((t) => t.type === "purchase")
      .reduce((s, t) => s + t.valueCents, 0),
    pagamentos: transactions
      .filter((t) => t.type === "payment")
      .reduce((s, t) => s + t.valueCents, 0),
  };

  // ── Fiado ───────────────────────────────────────────────────────────────
  const fiadoSummary = useMemo(
    () => summarizeFiado(transactions, today),
    [transactions, today]
  );
  const fiadoGroups = useMemo(
    () => buildFiadoGroups(transactions, customers, fiadoCharges, today),
    [transactions, customers, fiadoCharges, today]
  );
  const overdueCustomers = useMemo(() => {
    const keys = new Set<string>();
    for (const t of transactions) {
      if (isOverdueSale(t, today)) keys.add(groupKeyForSale(t));
    }
    return keys.size;
  }, [transactions, today]);

  // ── Estoque ─────────────────────────────────────────────────────────────
  const stockInfo = useMemo(() => {
    const outOfStock = products.filter((p) => (p.stock ?? 0) === 0);
    const lowStock = products
      .filter((p) => (p.stock ?? 0) >= 1 && (p.stock ?? 0) <= 5)
      .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
    const totalValue = products.reduce(
      (s, p) => s + p.costPriceCents * (p.stock ?? 0),
      0
    );
    return { outOfStock, lowStock, totalValue };
  }, [products]);

  // ── Pedidos ─────────────────────────────────────────────────────────────
  const ordersInfo = useMemo(
    () => ({
      summary: summarizeOrders(orders, today),
      dueThisWeek: ordersDueThisWeek(orders, today),
    }),
    [orders, today]
  );

  // ── Precisa de atenção ──────────────────────────────────────────────────
  const attention = useMemo(() => {
    type Item = {
      key: string;
      title: string;
      meta: string;
      value?: string;
      tone: "red" | "amber" | "neutral";
      view: ActiveViewProps;
    };
    const items: Item[] = [];

    for (const group of fiadoGroups) {
      if (group.openSales.length === 0) continue;
      if (group.hasOverdue) {
        items.push({
          key: `fiado-${group.key}`,
          title: group.customerName,
          meta: `Fiado vencido há ${formatCount(group.maxOverdueDays)} ${group.maxOverdueDays === 1 ? "dia" : "dias"}`,
          value: formatCurrency(group.totalRemainingCents),
          tone: "red",
          view: "credit-sales",
        });
      } else if (group.earliestDue === today) {
        items.push({
          key: `fiado-${group.key}`,
          title: group.customerName,
          meta: "Fiado vence hoje",
          value: formatCurrency(group.totalRemainingCents),
          tone: "amber",
          view: "credit-sales",
        });
      }
    }

    for (const order of orders) {
      const urgency = deliveryUrgency(order, today);
      if (urgency === "overdue" || urgency === "today") {
        items.push({
          key: `pedido-${order.id}`,
          title: `${order.title} · ${order.customerName}`,
          meta: deliveryLabel(order, today),
          value:
            order.remainingCents > 0
              ? formatCurrency(order.remainingCents)
              : formatCurrency(order.totalCents),
          tone: urgency === "overdue" ? "red" : "amber",
          view: "orders",
        });
      }
    }

    for (const p of stockInfo.outOfStock) {
      items.push({
        key: `estoque-${p.id}`,
        title: p.name,
        meta: "Acabou o estoque",
        tone: "red",
        view: "adjust-stock",
      });
    }
    for (const p of stockInfo.lowStock) {
      items.push({
        key: `estoque-${p.id}`,
        title: p.name,
        meta: `Restam ${formatCount(p.stock ?? 0)} un.`,
        tone: "amber",
        view: "adjust-stock",
      });
    }

    if (cashToday.unclosed.length > 0) {
      items.push({
        key: "fechamento",
        title:
          cashToday.unclosed.length === 1
            ? `Dia ${formatCivilDate(cashToday.unclosed[0])} sem fechar`
            : `${formatCount(cashToday.unclosed.length)} dias sem fechar`,
        meta: "Feche para travar o caixa do dia",
        tone: "amber",
        view: "cash-closing",
      });
    }

    const lowMargin = products.filter(
      (p) =>
        assessMargin(p.costPriceCents, p.salePriceCents, settings.desiredMarginPercentage, {
          fixedPercentage: fixedCostsPercentage(
            settings.monthlyFixedCostsCents,
            settings.averageMonthlyRevenueCents
          ),
          taxPercentage: settings.taxPercentage,
        }).health !== "boa"
    );
    if (lowMargin.length > 0) {
      items.push({
        key: "margens",
        title:
          lowMargin.length === 1
            ? "1 produto com margem apertada"
            : `${formatCount(lowMargin.length)} produtos com margem apertada`,
        meta: "Ajuste os preços na Precificação",
        tone: "amber",
        view: "pricing",
      });
    }

    const toneRank = { red: 0, amber: 1, neutral: 2 } as const;
    return items
      .sort((a, b) => toneRank[a.tone] - toneRank[b.tone])
      .slice(0, 8);
  }, [fiadoGroups, orders, stockInfo, cashToday.unclosed, today, products, settings]);

  // ── Gráfico: vendas dos últimos 7 dias ──────────────────────────────────
  const weekChart = useMemo(() => {
    const days: { civil: string; cents: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const civil = addDaysCivil(today, -i);
      let cents = 0;
      for (const t of transactions) {
        if (t.dateCivil !== civil) continue;
        if (
          t.type === "sale" ||
          t.type === "credit_sale" ||
          t.type === "service" ||
          t.type === "credit_service"
        ) {
          cents += t.valueCents;
        }
      }
      for (const order of orders) {
        if (order.status === "entregue" && order.deliveredAtCivil === civil) {
          cents += order.totalCents;
        }
      }
      days.push({ civil, cents });
    }
    const max = Math.max(...days.map((d) => d.cents), 0);
    return { days, max };
  }, [transactions, orders, today]);

  // ── Movimentos recentes (vendas, serviços, fiados e pedidos) ───────────
  const recentMovements = useMemo<TimelineEntry[]>(() => {
    const timeline = buildTimeline(transactions, creditPayments, orderPayments, orders, moneyTransfers);
    return timeline
      .filter(
        (e) =>
          e.kind === "venda" ||
          e.kind === "servico" ||
          e.kind === "fiado" ||
          e.kind === "fiado_recebido" ||
          e.kind === "pedido"
      )
      .slice(0, 5);
  }, [transactions, creditPayments, orderPayments, orders, moneyTransfers]);

  const openMovement = (entry: TimelineEntry) => {
    if (entry.kind === "pedido" && entry.orderId) {
      if (onOpenOrder) onOpenOrder(entry.orderId);
      else handleActiveView("orders");
      return;
    }
    if (entry.kind === "fiado" || entry.kind === "fiado_recebido") {
      handleActiveView("credit-sales");
      return;
    }
    handleActiveView("transactions");
  };

  const topProducts = useMemo(() => {
    const monthStart = startOfMonthCivil(today);
    const byProduct = new Map<string, { name: string; qty: number; cents: number }>();
    for (const t of transactions) {
      if (t.dateCivil < monthStart || t.dateCivil > today) continue;
      if (t.type !== "sale" && t.type !== "credit_sale") continue;
      for (const item of t.items) {
        const current = byProduct.get(item.productId) ?? {
          name: item.name,
          qty: 0,
          cents: 0,
        };
        current.qty += item.quantity;
        current.cents += item.quantity * item.unitPriceCents;
        byProduct.set(item.productId, current);
      }
    }
    return [...byProduct.values()]
      .sort((a, b) => b.qty - a.qty || b.cents - a.cents)
      .slice(0, 5);
  }, [transactions, today]);

  const topDebtors = useMemo(
    () =>
      fiadoGroups
        .filter((g) => g.totalRemainingCents > 0)
        .sort((a, b) => b.totalRemainingCents - a.totalRemainingCents)
        .slice(0, 4),
    [fiadoGroups]
  );

  const saleCount = summary.productSaleCount + summary.serviceCount;
  const soldCount = saleCount + summary.orderCount;
  const unknownCosts =
    summary.salesWithoutCostSnapshot +
    summary.servicesWithoutCost +
    summary.ordersWithoutCost;

  const weekdayShort = (civil: string) =>
    new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" })
      .format(civilDateToDate(civil))
      .replace(".", "");

  return (
    <div className={styles.container}>
      {/* ── Hero: saldo em caixa ── */}
      <section className={styles.hero} aria-label="Saldo em caixa">
        <div className={styles.heroTop}>
          <div className={styles.heroMain}>
            <div className={styles.heroLabel}>Quanto você tem</div>
            <div
              className={`${styles.heroValue} ${caixa.saldo < 0 ? styles.heroNegative : ""}`}
            >
              {formatCurrency(caixa.saldo)}
            </div>
            <div className={styles.heroMeta}>
              Saldo total da loja · gaveta + conta + maquininha
            </div>
          </div>
          <div className={styles.heroSide}>
            <div className="fm-kv">
              <span className="fm-kv-label">
                <span className={styles.dotGreen} /> Entrou hoje
              </span>
              <span className={`fm-kv-value ${styles.valueGreen}`}>
                {formatCurrency(cashToday.summary.totalInflowCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">
                <span className={styles.dotRed} /> Saiu hoje
              </span>
              <span className={`fm-kv-value ${styles.valueRed}`}>
                − {formatCurrency(cashToday.summary.totalOutflowCents)}
              </span>
            </div>
            {fiadoSummary.totalReceivableCents > 0 && (
              <div className="fm-kv">
                <span className="fm-kv-label">
                  <span className={styles.dotAmber} /> A receber (fiado)
                </span>
                <span className={`fm-kv-value ${styles.valueAmber}`}>
                  {formatCurrency(fiadoSummary.totalReceivableCents)}
                </span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className={styles.heroToggle}
          aria-expanded={balanceExpanded}
          onClick={() => setBalanceExpanded((v) => !v)}
        >
          {balanceExpanded ? "Ocultar detalhamento" : "Ver detalhamento"}
          <span aria-hidden="true">{balanceExpanded ? "▲" : "▼"}</span>
        </button>

        {balanceExpanded && (
          <div className={styles.heroDetail}>
            <div className={styles.heroDetailCol}>
              <div className={styles.heroDetailTitle}>Entradas</div>
              <DetailRow label="Vendas recebidas" value={caixa.vendas} tone="green" />
              <DetailRow label="Serviços recebidos" value={caixa.servicos} tone="green" />
              <DetailRow label="Fiados recebidos" value={caixa.fiadosRecebidos} tone="green" />
              <DetailRow label="Pedidos recebidos" value={caixa.pedidosRecebidos} tone="green" />
              <DetailRow label="Aportes (capital)" value={caixa.aportes} tone="green" />
            </div>
            <div className={styles.heroDetailCol}>
              <div className={styles.heroDetailTitle}>Saídas</div>
              <DetailRow label="Compras" value={caixa.compras} tone="red" />
              <DetailRow label="Pagamentos" value={caixa.pagamentos} tone="red" />
              {placeBalances.settledFeesCents > 0 && (
                <DetailRow
                  label="Taxas da maquininha"
                  value={placeBalances.settledFeesCents}
                  tone="red"
                />
              )}
            </div>
          </div>
        )}
      </section>

      {/* ── Ações frequentes ── */}
      <nav className={styles.quickActions} aria-label="Ações frequentes">
        <button type="button" className={styles.quickPrimary} onClick={() => handleActiveView("new-transaction")}>Vender</button>
        <button type="button" className={styles.quickAction} onClick={() => handleActiveView("credit-sales")}>Receber fiado</button>
        <button type="button" className={styles.quickAction} onClick={() => handleActiveView("orders")}>Novo pedido</button>
        <button type="button" className={styles.quickAction} onClick={() => handleActiveView("new-transaction")}>Despesa</button>
      </nav>

      {/* ── Precisa de atenção ── */}
      <CollapsibleSection
        title="Precisa de atenção"
        summary={
          attention.length === 0
            ? "tudo em dia"
            : `${formatCount(attention.length)} ${attention.length === 1 ? "item" : "itens"}`
        }
        defaultOpen
      >
        {attention.length === 0 ? (
          <div className={`fm-card ${styles.allGood}`}>
            <span className={styles.allGoodIcon} aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <div>
              <div className={styles.allGoodTitle}>Tudo em dia</div>
              <div className="fm-hint">
                Nenhum fiado vencido, pedido atrasado ou produto acabando.
              </div>
            </div>
          </div>
        ) : (
          <div className="fm-list">
            {attention.map((item) => (
              <div key={item.key} className="fm-list-item">
                <button
                  type="button"
                  className="fm-row"
                  onClick={() => handleActiveView(item.view)}
                >
                  <span className="fm-row-main">
                    <span className="fm-row-title">{item.title}</span>
                    <span className="fm-row-meta">{item.meta}</span>
                  </span>
                  <span className="fm-row-side">
                    {item.value && <span className="fm-row-value">{item.value}</span>}
                    <span
                      className={`fm-pill ${item.tone === "red" ? "fm-pill-red" : item.tone === "amber" ? "fm-pill-amber" : "fm-pill-neutral"}`}
                    >
                      {item.tone === "red" ? "Urgente" : "Atenção"}
                    </span>
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>

      {/* ── Onde está o dinheiro ── */}
      <CollapsibleSection
        title="Onde está o dinheiro"
        summary={formatCurrency(placeBalances.totalCents)}
        defaultOpen
      >
        <div className={styles.placeGrid}>
          <div className={styles.placeCard}>
            <span className={styles.placeLabel}>Gaveta</span>
            <strong className={styles.placeValue}>{formatCurrency(placeBalances.gavetaCents)}</strong>
            <span className={styles.placeSub}>dinheiro vivo</span>
          </div>
          <div className={styles.placeCard}>
            <span className={styles.placeLabel}>Conta</span>
            <strong className={styles.placeValue}>{formatCurrency(placeBalances.contaCents)}</strong>
            <span className={styles.placeSub}>Pix que já caiu</span>
          </div>
          <div className={styles.placeCard}>
            <span className={styles.placeLabel}>Maquininha</span>
            <strong className={styles.placeValue}>{formatCurrency(placeBalances.maquininhaCents)}</strong>
            <span className={styles.placeSub}>{nextSettlement ? `próxima queda ${formatCivilDate(nextSettlement.expectedDateCivil)}` : "cartão a cair"}</span>
          </div>
          {placeBalances.naoInformadoCents !== 0 && (
            <div className={styles.placeCard}>
              <span className={styles.placeLabel}>Não informado</span>
              <strong className={styles.placeValue}>{formatCurrency(placeBalances.naoInformadoCents)}</strong>
              <span className={styles.placeSub}>forma antiga</span>
            </div>
          )}
        </div>
        {placeBalances.settledFeesCents > 0 && (
          <p className="fm-hint">
            Taxas da maquininha já descontadas nas quedas:{" "}
            {formatCurrency(placeBalances.settledFeesCents)}.
          </p>
        )}

        <OrganizePlacesBanner
          entries={moneyEntries}
          onOpen={() => handleActiveView("organize-places")}
        />

        <PlaceReconciliationPanel
          balances={placeBalances}
          unorganizedCount={unorganizedCount}
          onOrganize={() => handleActiveView("organize-places")}
        />

        {pendingSettlements.length > 0 && (
          <>
            <div className="fm-subhead">Cartão esperando cair</div>
            <div className="fm-list">
              {pendingSettlements.slice(0, 5).map((source) => (
                <div key={`${source.sourceKind}-${source.sourceId}`} className="fm-list-item">
                  <div className="fm-row">
                    <span className="fm-row-main">
                      <span className="fm-row-title">{source.title}</span>
                      <span className="fm-row-meta">
                        {formatCurrency(source.grossCents)} no cartão
                        {source.feeCents > 0
                          ? ` · taxa ${formatCurrency(source.feeCents)}`
                          : ""}{" "}
                        · cai {formatCivilDate(source.expectedDateCivil)}
                      </span>
                    </span>
                    <span className="fm-row-side">
                      <span className="fm-row-value">{formatCurrency(source.netCents)}</span>
                      <button
                        type="button"
                        className="fm-link-btn"
                        onClick={() => void handleSettle(source)}
                      >
                        Caiu na conta
                      </button>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-secondary"
            aria-expanded={transferOpen}
            onClick={() => setTransferOpen((v) => !v)}
          >
            {transferOpen ? "Fechar movimentação" : "Movimentar dinheiro"}
          </button>
        </div>

        {transferOpen && (
          <div className={styles.transferForm}>
            <div className={styles.transferRow}>
              <div>
                <label className="fm-field-label" htmlFor="transfer-from">
                  De onde sai
                </label>
                <select
                  id="transfer-from"
                  className="fm-input"
                  value={transferFrom}
                  onChange={(e) => setTransferFrom(e.target.value as MoneyPlace)}
                >
                  <option value="gaveta">Gaveta</option>
                  <option value="conta">Conta</option>
                  <option value="maquininha">Maquininha</option>
                </select>
              </div>
              <div>
                <label className="fm-field-label" htmlFor="transfer-to">
                  Para onde vai
                </label>
                <select
                  id="transfer-to"
                  className="fm-input"
                  value={transferTo}
                  onChange={(e) => setTransferTo(e.target.value as MoneyPlace)}
                >
                  <option value="conta">Conta</option>
                  <option value="gaveta">Gaveta</option>
                  <option value="maquininha">Maquininha</option>
                </select>
              </div>
            </div>
            <div className={styles.transferRow}>
              <div>
                <label className="fm-field-label" htmlFor="transfer-amount">
                  Valor
                </label>
                <input
                  id="transfer-amount"
                  className="fm-input"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                />
              </div>
              <div>
                <label className="fm-field-label" htmlFor="transfer-date">
                  Data
                </label>
                <DateField
                  id="transfer-date"
                  value={transferDate}
                  onChange={setTransferDate}
                  max={today}
                  ariaLabel="Data da movimentação"
                />
              </div>
            </div>
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                onClick={() => void handleTransfer()}
              >
                Registrar movimentação
              </button>
            </div>
          </div>
        )}

        {placesFeedback && (
          <p
            className={`fm-feedback ${placesFeedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
            role="status"
          >
            {placesFeedback.message}
          </p>
        )}
      </CollapsibleSection>

      {placesCorrection && (
        <CorrectionReasonModal
          request={placesCorrection}
          onClose={() => setPlacesCorrection(null)}
        />
      )}

      {/* ── Período ── */}
      <div className={styles.periodRow}>
        <div className="fm-chips" role="group" aria-label="Período">
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
            <button
              key={p}
              type="button"
              className={`fm-chip ${period === p ? "fm-chip-active" : ""}`}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
        <p className={styles.periodNote}>
          Os números abaixo seguem o período. O saldo em caixa é o acumulado
          total.
        </p>
      </div>

      {/* ── KPIs ── */}
      <section aria-label="Números do período">
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Vendido no período"
            value={formatCurrency(summary.accrualRevenueCents)}
            delta={deltaLabel(
              summary.accrualRevenueCents,
              previousSummary?.accrualRevenueCents ?? null
            )}
            subtitle={`vendas, serviços e pedidos entregues · ${formatCount(soldCount)} ${soldCount === 1 ? "venda" : "vendas"}`}
          />
          <KpiCard
            label="Recebido no período"
            value={formatCurrency(summary.cashInflowCents)}
            delta={deltaLabel(
              summary.cashInflowCents,
              previousSummary?.cashInflowCents ?? null
            )}
            subtitle="dinheiro que entrou em caixa"
            tone="green"
          />
          <KpiCard
            label="Fiado em aberto"
            value={formatCurrency(fiadoSummary.totalReceivableCents)}
            subtitle={`${formatCount(fiadoSummary.openSaleCount)} ${fiadoSummary.openSaleCount === 1 ? "venda" : "vendas"} · ${formatCount(fiadoSummary.customerCount)} ${fiadoSummary.customerCount === 1 ? "cliente" : "clientes"}`}
            tone={fiadoSummary.totalReceivableCents > 0 ? "amber" : undefined}
            onClick={() => handleActiveView("credit-sales")}
          />
          <KpiCard
            label="Fiado vencido"
            value={formatCurrency(fiadoSummary.overdueCents)}
            subtitle={
              fiadoSummary.overdueCents > 0
                ? `${formatCount(overdueCustomers)} ${overdueCustomers === 1 ? "cliente" : "clientes"} em atraso`
                : "nenhum cliente em atraso"
            }
            tone={fiadoSummary.overdueCents > 0 ? "red" : undefined}
            onClick={() => handleActiveView("credit-sales")}
          />
        </div>

        {/* Demais números do período, agrupados e recolhíveis */}
        <CollapsibleSection
          title="Detalhes do período"
          summary={`Líquido ${formatCurrency(periodNetCents(summary, periodFeesCents))}`}
        >
          <PeriodDetailsBreakdown
            summary={summary}
            periodFeesCents={periodFeesCents}
          />
          <div className="fm-subhead">Resultado</div>
          <div className="fm-zebra">
            <div className="fm-kv">
              <span className="fm-kv-label">Lucro bruto</span>
              <span className="fm-kv-value">{formatCurrency(summary.grossProfitCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Margem</span>
              <span className="fm-kv-value">
                {formatPercent(summary.grossMarginPercent)}
                {unknownCosts > 0
                  ? ` · ${formatCount(unknownCosts)} sem custo informado`
                  : ""}
              </span>
            </div>
          </div>
          <div className="fm-subhead">Pedidos da gráfica</div>
          <div className="fm-zebra">
            <div className="fm-kv">
              <span className="fm-kv-label">Pedidos entregues no período</span>
              <span className="fm-kv-value">{formatCount(summary.orderCount)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Recebido de pedidos</span>
              <span className="fm-kv-value">{formatCurrency(summary.cashOrderReceivedCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">A receber de pedidos</span>
              <span className="fm-kv-value">{formatCurrency(summary.orderReceivableCents)}</span>
            </div>
          </div>
          <div className="fm-subhead">Vendas e serviços</div>
          <div className="fm-zebra">
            <div className="fm-kv">
              <span className="fm-kv-label">Ticket médio (produto)</span>
              <span className="fm-kv-value">{formatCurrency(summary.productTicketCents)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Vendas de produto</span>
              <span className="fm-kv-value">{formatCount(summary.productSaleCount)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Serviços</span>
              <span className="fm-kv-value">{formatCount(summary.serviceCount)}</span>
            </div>
          </div>
        </CollapsibleSection>
      </section>

      {/* ── Caixa de hoje ── */}
      <CollapsibleSection
        title="Caixa de hoje"
        summary={formatCurrency(
          cashToday.closing
            ? cashToday.closing.totals.expectedCashCents
            : cashToday.summary.expectedCashCents
        )}
        defaultOpen
      >
          {cashToday.closing ? (
            <>
              <div className={styles.todayLabel}>Hoje já está fechado</div>
              <div className="fm-kv">
                <span className="fm-kv-label">Esperado na gaveta</span>
                <span className="fm-kv-value">
                  {formatCurrency(cashToday.closing.totals.expectedCashCents)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Contado na gaveta</span>
                <span className="fm-kv-value">
                  {formatCurrency(cashToday.closing.countedCashCents)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Diferença</span>
                <span className="fm-kv-value">
                  {differenceLabel(cashToday.closing.differenceCents)}
                  {cashToday.closing.corrected ? " (com correções)" : ""}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className={styles.todayLabel}>Dinheiro esperado na gaveta</div>
              <div className={styles.todayValue}>
                {formatCurrency(cashToday.summary.expectedCashCents)}
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Entradas de hoje</span>
                <span className={`fm-kv-value ${styles.valueGreen}`}>
                  {formatCurrency(cashToday.summary.totalInflowCents)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Saídas de hoje</span>
                <span className={`fm-kv-value ${styles.valueRed}`}>
                  − {formatCurrency(cashToday.summary.totalOutflowCents)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Dinheiro recebido</span>
                <span className="fm-kv-value">
                  {formatCurrency(cashToday.summary.inflowByMethod.dinheiro)}
                </span>
              </div>
              <div className="fm-kv">
                <span className="fm-kv-label">Saídas em dinheiro</span>
                <span className="fm-kv-value">
                  − {formatCurrency(cashToday.summary.outflowByMethod.dinheiro)}
                </span>
              </div>
            </>
          )}

          {cashToday.unclosed.length > 0 && (
            <p className="fm-feedback fm-feedback-warn" role="status">
              {cashToday.unclosed.length === 1
                ? `O dia ${formatCivilDate(cashToday.unclosed[0])} ainda não foi fechado.`
                : `Há ${formatCount(cashToday.unclosed.length)} dias sem fechamento (o mais antigo é ${formatCivilDate(cashToday.unclosed[0])}).`}
            </p>
          )}

          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              onClick={() => handleActiveView("cash-closing")}
            >
              {cashToday.closing ? "Ver fechamentos" : "Fechar o dia"}
            </button>
          </div>
      </CollapsibleSection>

      {/* ── Gráfico 7 dias ── */}
      <CollapsibleSection
        title="Vendas dos últimos 7 dias"
        summary={formatCurrency(weekChart.days.reduce((s, d) => s + d.cents, 0))}
      >
          <p className="fm-hint">
            Vendas, serviços e pedidos entregues em cada dia.
          </p>
          <div className={styles.chart}>
            {weekChart.days.map((day) => {
              const heightPct =
                weekChart.max > 0 ? Math.max((day.cents / weekChart.max) * 100, day.cents > 0 ? 4 : 0) : 0;
              return (
                <div
                  key={day.civil}
                  className={styles.chartCol}
                  title={`${formatCurrency(day.cents)} em ${formatCivilDate(day.civil)}`}
                >
                  <div className={styles.chartValue}>
                    {day.cents > 0 ? formatCurrencyShort(day.cents) : ""}
                  </div>
                  <div className={styles.chartBarWrap}>
                    <div
                      className={`${styles.chartBar} ${day.civil === today ? styles.chartBarToday : ""}`}
                      style={{ height: `${heightPct}%` }}
                      role="img"
                      aria-label={`${formatCurrency(day.cents)} em ${formatCivilDate(day.civil)}`}
                    />
                  </div>
                  <div className={styles.chartLabel}>
                    {weekdayShort(day.civil)}
                    <span>{day.civil.slice(8, 10)}/{day.civil.slice(5, 7)}</span>
                  </div>
                </div>
              );
            })}
          </div>
      </CollapsibleSection>

      {/* ── Base: movimentos recentes + mais vendidos ── */}
      <div className={styles.baseGrid}>
        <CollapsibleSection
          title="Movimentos recentes"
          summary={
            recentMovements.length > 0
              ? `${formatCount(recentMovements.length)} recentes`
              : undefined
          }
          defaultOpen
        >
          {recentMovements.length === 0 ? (
            <p className="fm-hint">Nenhum movimento registrado ainda.</p>
          ) : (
            <div className="fm-list">
              {recentMovements.map((entry) => (
                <div key={entry.key} className="fm-list-item">
                  <button
                    type="button"
                    className="fm-row"
                    onClick={() => openMovement(entry)}
                  >
                    <span className="fm-row-main">
                      <span className="fm-row-title">{entry.title}</span>
                      <span className="fm-row-meta">
                        {formatCivilDate(entry.dateCivil)} · {entry.badgeLabel}
                        {entry.kind === "fiado" && entry.remainingCents !== undefined
                          ? entry.remainingCents > 0
                            ? ` · faltam ${formatCurrency(entry.remainingCents)}`
                            : " · quitado"
                          : ""}
                      </span>
                    </span>
                    <span className="fm-row-side">
                      <span className="fm-row-value">{formatCurrency(entry.valueCents)}</span>
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="fm-actions">
            <button
              type="button"
              className="fm-link-btn"
              onClick={() => handleActiveView("transactions")}
            >
              Ver transações
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Mais vendidos do mês"
          summary={
            topProducts.length > 0
              ? `${topProducts[0].name} · ${formatCount(topProducts[0].qty)} un.`
              : undefined
          }
        >
          {topProducts.length === 0 ? (
            <p className="fm-hint">Nenhum produto vendido este mês ainda.</p>
          ) : (
            <div className="fm-list">
              {topProducts.map((p) => (
                <div key={p.name} className="fm-list-item">
                  <button
                    type="button"
                    className="fm-row"
                    onClick={() => handleActiveView("products")}
                  >
                    <span className="fm-row-main">
                      <span className="fm-row-title">{p.name}</span>
                      <span className="fm-row-meta">{formatCount(p.qty)} un. vendidas</span>
                    </span>
                    <span className="fm-row-side">
                      <span className="fm-row-value">{formatCurrency(p.cents)}</span>
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="fm-actions">
            <button
              type="button"
              className="fm-link-btn"
              onClick={() => handleActiveView("products")}
            >
              Ver produtos
            </button>
          </div>
        </CollapsibleSection>
      </div>

      {/* ── Estoque / Fiado / Pedidos ── */}
      <div className={styles.baseGrid}>
        <CollapsibleSection
          title="Estoque"
          summary={formatCurrency(stockInfo.totalValue)}
        >
            <div className="fm-kv">
              <span className="fm-kv-label">Valor em estoque</span>
              <span className="fm-kv-value">{formatCurrency(stockInfo.totalValue)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Produtos cadastrados</span>
              <span className="fm-kv-value">{formatCount(products.length)}</span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Sem estoque</span>
              <span className={`fm-kv-value ${stockInfo.outOfStock.length > 0 ? styles.valueRed : ""}`}>
                {formatCount(stockInfo.outOfStock.length)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Acabando (1–5 un.)</span>
              <span className={`fm-kv-value ${stockInfo.lowStock.length > 0 ? styles.valueAmber : ""}`}>
                {formatCount(stockInfo.lowStock.length)}
              </span>
            </div>
            {stockInfo.outOfStock.slice(0, 3).map((p) => (
              <div key={p.id} className="fm-kv">
                <span className="fm-kv-label">{p.name}</span>
                <span className="fm-pill fm-pill-red">Acabou</span>
              </div>
            ))}
            {stockInfo.lowStock.slice(0, 3).map((p) => (
              <div key={p.id} className="fm-kv">
                <span className="fm-kv-label">{p.name}</span>
                <span className="fm-pill fm-pill-amber">Restam {formatCount(p.stock ?? 0)}</span>
              </div>
            ))}
          <div className="fm-actions">
            <button type="button" className="fm-link-btn" onClick={() => handleActiveView("products")}>
              Ver produtos
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Fiado"
          summary={`${formatCurrency(fiadoSummary.totalReceivableCents)} em aberto`}
        >
            <div className="fm-kv">
              <span className="fm-kv-label">Total em aberto</span>
              <span className="fm-kv-value">
                {formatCurrency(fiadoSummary.totalReceivableCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Vencido</span>
              <span className={`fm-kv-value ${fiadoSummary.overdueCents > 0 ? styles.valueRed : ""}`}>
                {formatCurrency(fiadoSummary.overdueCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Vence este mês</span>
              <span className="fm-kv-value">
                {formatCurrency(fiadoSummary.dueThisMonthCents)}
              </span>
            </div>
            {topDebtors.length > 0 && (
              <>
                <div className={styles.subTitle}>Maiores devedores</div>
                {topDebtors.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    className={styles.debtorRow}
                    onClick={() => handleActiveView("credit-sales")}
                  >
                    <span className="fm-row-main">
                      <span className="fm-row-title">{group.customerName}</span>
                      <span className="fm-row-meta">
                        {group.openSales[0]
                          ? dueLabel(group.openSales[0], today)
                          : ""}
                      </span>
                    </span>
                    <span className="fm-row-value">
                      {formatCurrency(group.totalRemainingCents)}
                    </span>
                  </button>
                ))}
              </>
            )}
          <div className="fm-actions">
            <button type="button" className="fm-link-btn" onClick={() => handleActiveView("credit-sales")}>
              Ver fiados
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Pedidos da Gráfica"
          summary={`${formatCurrency(ordersInfo.summary.receivableCents)} a receber`}
        >
            <div className="fm-kv">
              <span className="fm-kv-label">A receber de pedidos</span>
              <span className="fm-kv-value">
                {formatCurrency(ordersInfo.summary.receivableCents)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Em andamento</span>
              <span className="fm-kv-value">
                {formatCount(ordersInfo.summary.inProgressCount)}
              </span>
            </div>
            <div className="fm-kv">
              <span className="fm-kv-label">Entregas esta semana</span>
              <span className="fm-kv-value">
                {formatCount(ordersInfo.summary.dueThisWeekCount)}
              </span>
            </div>
            {ordersInfo.dueThisWeek.slice(0, 4).map((order) => (
              <button
                key={order.id}
                type="button"
                className={styles.debtorRow}
                onClick={() => handleActiveView("orders")}
              >
                <span className="fm-row-main">
                  <span className="fm-row-title">{order.title}</span>
                  <span className="fm-row-meta">
                    {order.customerName} · {deliveryLabel(order, today)} ·{" "}
                    {formatCivilDate(order.deliveryDateCivil)}
                  </span>
                </span>
                <span className="fm-row-value">
                  {formatCurrency(order.remainingCents > 0 ? order.remainingCents : order.totalCents)}
                </span>
              </button>
            ))}
          <div className="fm-actions">
            <button type="button" className="fm-link-btn" onClick={() => handleActiveView("orders")}>
              Ver pedidos
            </button>
          </div>
        </CollapsibleSection>
      </div>
    </div>
  );
};

function DetailRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "green" | "red";
}) {
  if (value === 0) return null;
  return (
    <div className="fm-kv">
      <span className="fm-kv-label">{label}</span>
      <span className={`fm-kv-value ${tone === "red" ? styles.valueRed : styles.valueGreen}`}>
        {tone === "red" ? `− ${formatCurrency(value)}` : formatCurrency(value)}
      </span>
    </div>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  subtitle: string;
  delta?: string | null;
  tone?: "green" | "amber" | "red";
  onClick?: () => void;
}

function KpiCard({ label, value, subtitle, delta, tone, onClick }: KpiCardProps) {
  const content = (
    <>
      <span className={styles.kpiLabel}>{label}</span>
      <span
        className={`${styles.kpiValue} ${
          tone === "red"
            ? styles.valueRed
            : tone === "amber"
              ? styles.valueAmber
              : tone === "green"
                ? styles.valueGreen
                : ""
        }`}
      >
        {value}
      </span>
      {delta && <span className={styles.kpiDelta}>{delta}</span>}
      <span className={styles.kpiSub}>{subtitle}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`${styles.kpiCard} ${styles.kpiClickable}`} onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className={styles.kpiCard}>{content}</div>;
}
