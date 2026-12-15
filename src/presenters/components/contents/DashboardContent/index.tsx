// src/presenters/components/contents/DashboardContent/index.tsx
import { useMemo, useState } from "react";
import { useTransaction } from "../../../contexts/TransactionContext";
import { useOrders } from "../../../contexts/OrderContext";
import { useProduct } from "../../../contexts/ProductContext";
import { useClosing } from "../../../contexts/ClosingContext";
import {
  computeDaySummary,
  differenceLabel,
  unclosedEntryDates,
} from "../../../../domain/services/cashClosing";
import { formatCurrency } from "../../../../utils/formatCurrency";
import {
  addDaysCivil,
  formatCivilDate,
  startOfMonthCivil,
  todayCivilDate,
  type CivilPeriod,
} from "../../../../domain/civilDate";
import { summarizeTransactions } from "../../../../domain/services/FinancialSummary";
import {
  deliveryLabel,
  ordersDueThisWeek,
  summarizeOrders,
} from "../../../../domain/services/orders";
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

interface DashboardContentProps {
  handleActiveView: (view: ActiveViewProps) => void;
}

export const DashboardContent: React.FC<DashboardContentProps> = ({
  handleActiveView,
}) => {
  const { transactions, creditPayments } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { products } = useProduct();
  const { closings, closingForDate } = useClosing();
  const [period, setPeriod] = useState<Period>("month");

  // ── Fechamento de caixa ────────────────────────────────────────────────
  const cashToday = useMemo(() => {
    const today = todayCivilDate();
    const entries = { transactions, creditPayments, orderPayments };
    return {
      today,
      summary: computeDaySummary(today, entries),
      closing: closingForDate(today),
      unclosed: unclosedEntryDates(entries, closings, today),
    };
  }, [transactions, creditPayments, orderPayments, closings, closingForDate]);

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
  const allTime = useMemo(
    () =>
      summarizeTransactions(transactions, undefined, creditPayments, orders, orderPayments),
    [transactions, creditPayments, orders, orderPayments]
  );

  // ── KPIs (competência: pela data da venda) ─────────────────────────────
  const kpis = {
    revenue: summary.accrualRevenueCents,
    grossProfit: summary.grossProfitCents,
    avgTicket: summary.productTicketCents,
    saleCount: summary.productSaleCount,
    margin: summary.grossMarginPercent,
    cashInflow: summary.cashInflowCents,
    unknownCosts:
      summary.salesWithoutCostSnapshot +
      summary.servicesWithoutCost +
      summary.ordersWithoutCost,
  };

  // ── Saldo em Caixa (sempre sobre TODAS as transações, sem filtro) ─────────
  const caixa = {
    saldo: allTime.cashBalanceCents,
    entradas: allTime.cashInflowCents,
    saidas: allTime.cashOutflowCents,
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

  // ── Estoque ───────────────────────────────────────────────────────────────
  const stockInfo = useMemo(() => {
    const outOfStock = products.filter((p) => (p.stock ?? 0) === 0);
    const lowStock = products.filter(
      (p) => (p.stock ?? 0) > 0 && (p.stock ?? 0) <= 10
    );
    const totalValue = products.reduce(
      (s, p) => s + p.costPriceCents * (p.stock ?? 0),
      0
    );
    return { outOfStock, lowStock, totalValue };
  }, [products]);

  // ── Fiado ─────────────────────────────────────────────────────────────────
  const creditInfo = useMemo(() => {
    const pending = transactions.filter(
      (t) => t.isCredit && t.remainingCents > 0
    );
    const totalPending = pending.reduce((s, t) => s + t.remainingCents, 0);
    const byCustomer = pending.reduce<Record<string, number>>((acc, t) => {
      const name = t.customerName || "Sem nome";
      acc[name] = (acc[name] ?? 0) + t.remainingCents;
      return acc;
    }, {});
    const topDebtors = Object.entries(byCustomer)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const uniqueCustomers = Object.keys(byCustomer).length;
    return { totalPending, topDebtors, uniqueCustomers, count: pending.length };
  }, [transactions]);

  const hasStockAlerts =
    stockInfo.outOfStock.length > 0 || stockInfo.lowStock.length > 0;

  // ── Pedidos da gráfica ────────────────────────────────────────────────────
  const ordersInfo = useMemo(() => {
    const today = todayCivilDate();
    return {
      summary: summarizeOrders(orders, today),
      dueThisWeek: ordersDueThisWeek(orders, today),
    };
  }, [orders]);

  return (
    <div className={styles.container}>
      {/* ── Cabeçalho ── */}
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Dashboard</h1>
          <p className={styles.pageSubtitle}>Visão geral da sua loja</p>
        </div>
        <div className={styles.periodTabs}>
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
            <button
              key={p}
              className={`${styles.periodBtn} ${
                period === p ? styles.periodActive : ""
              }`}
              onClick={() => setPeriod(p)}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      {/* ── Saldo em Caixa ── */}
      <CaixaCard caixa={caixa} creditPending={creditInfo.totalPending} />

      {/* ── Caixa de hoje / fechamento ── */}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Caixa de hoje</h2>
        <div
          style={{
            border: "1px solid var(--border)",
            background: "var(--surface-1)",
            borderRadius: "var(--r-lg)",
            padding: 16,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {cashToday.closing ? (
            <p style={{ margin: 0, fontSize: 15, color: "var(--text-2)" }}>
              Hoje já está fechado: esperado{" "}
              {formatCurrency(cashToday.closing.totals.expectedCashCents)},
              contado {formatCurrency(cashToday.closing.countedCashCents)} —{" "}
              <strong>{differenceLabel(cashToday.closing.differenceCents)}</strong>.
              {cashToday.closing.corrected ? " (com correções registradas)" : ""}
            </p>
          ) : (
            <p style={{ margin: 0, fontSize: 15, color: "var(--text-2)" }}>
              Entradas de hoje: {formatCurrency(cashToday.summary.totalInflowCents)} ·
              saídas: {formatCurrency(cashToday.summary.totalOutflowCents)} ·
              dinheiro esperado na gaveta:{" "}
              <strong>{formatCurrency(cashToday.summary.expectedCashCents)}</strong>.
            </p>
          )}
          {cashToday.unclosed.length > 0 && (
            <p
              style={{
                margin: 0,
                fontSize: 14,
                color: "var(--amber)",
                background: "var(--amber-subtle)",
                border: "1px solid var(--amber-border)",
                borderRadius: "var(--r-md)",
                padding: "10px 12px",
              }}
            >
              {cashToday.unclosed.length === 1
                ? `O dia ${formatCivilDate(cashToday.unclosed[0])} ainda não foi fechado.`
                : `Há ${cashToday.unclosed.length} dias recentes sem fechamento (o mais antigo é ${formatCivilDate(cashToday.unclosed[0])}).`}
            </p>
          )}
          <div>
            <button
              type="button"
              onClick={() => handleActiveView("cash-closing")}
              style={{
                minHeight: 48,
                padding: "0 20px",
                border: "none",
                borderRadius: "var(--r-md)",
                background: "var(--accent)",
                color: "#fff",
                fontSize: 15,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {cashToday.closing ? "Ver fechamentos" : "Fechar o dia"}
            </button>
          </div>
        </div>
      </section>

      {/* ── KPI Cards ── */}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Financeiro</h2>
        <div className={styles.kpiGrid}>
          <KpiCard
            label="Vendido (competência)"
            value={formatCurrency(kpis.revenue)}
            variant="green"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" />
              </svg>
            }
            subtitle={`${kpis.saleCount} ${kpis.saleCount === 1 ? "venda" : "vendas"} · entrou em caixa ${formatCurrency(kpis.cashInflow)}`}
          />
          <KpiCard
            label="Lucro Bruto"
            value={formatCurrency(kpis.grossProfit)}
            variant={kpis.grossProfit >= 0 ? "green" : "red"}
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                <polyline points="16 7 22 7 22 13" />
              </svg>
            }
            subtitle={
              kpis.unknownCosts > 0
                ? `Margem ${kpis.margin.toFixed(1)}% · ${kpis.unknownCosts} sem custo informado`
                : `Margem ${kpis.margin.toFixed(1)}%`
            }
          />
          <KpiCard
            label="Ticket Médio"
            value={formatCurrency(kpis.avgTicket)}
            variant="accent"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
                <line x1="1" y1="10" x2="23" y2="10" />
              </svg>
            }
            subtitle="por venda de produto"
          />
          <KpiCard
            label="Nº de Vendas"
            value={String(kpis.saleCount)}
            variant="purple"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M6 2 3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 01-8 0" />
              </svg>
            }
            subtitle={PERIOD_LABELS[period].toLowerCase()}
            isCount
          />
        </div>
      </section>

      {/* ── Estoque ── */}
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Estoque</h2>
          <button
            className={styles.sectionLink}
            onClick={() => handleActiveView("products")}
          >
            Ver todos →
          </button>
        </div>

        <div className={styles.stockGrid}>
          {/* Valor total */}
          <div className={`${styles.stockCard} ${styles.stockCardAccent}`}>
            <div className={styles.stockCardLabel}>Valor em estoque</div>
            <div className={styles.stockCardValue}>
              {formatCurrency(stockInfo.totalValue)}
            </div>
            <div className={styles.stockCardSub}>
              {products.length} {products.length === 1 ? "produto" : "produtos"} cadastrados
            </div>
          </div>

          {/* Sem estoque */}
          <div
            className={`${styles.stockCard} ${
              stockInfo.outOfStock.length > 0
                ? styles.stockCardRed
                : styles.stockCardOk
            }`}
          >
            <div className={styles.stockCardLabel}>Sem estoque</div>
            <div className={styles.stockCardBigNum}>
              {stockInfo.outOfStock.length}
            </div>
            <div className={styles.stockCardSub}>
              {stockInfo.outOfStock.length === 0
                ? "Tudo em estoque"
                : `${stockInfo.outOfStock.length === 1 ? "produto" : "produtos"} esgotado${stockInfo.outOfStock.length > 1 ? "s" : ""}`}
            </div>
            {stockInfo.outOfStock.length > 0 && (
              <div className={styles.stockList}>
                {stockInfo.outOfStock.slice(0, 3).map((p) => (
                  <div key={p.id} className={styles.stockItem}>
                    <span className={styles.stockDot} data-variant="red" />
                    <span className={styles.stockName}>{p.name}</span>
                  </div>
                ))}
                {stockInfo.outOfStock.length > 3 && (
                  <div className={styles.stockMore}>
                    +{stockInfo.outOfStock.length - 3} mais
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Estoque baixo */}
          <div
            className={`${styles.stockCard} ${
              stockInfo.lowStock.length > 0
                ? styles.stockCardAmber
                : styles.stockCardOk
            }`}
          >
            <div className={styles.stockCardLabel}>Estoque baixo</div>
            <div className={styles.stockCardBigNum}>
              {stockInfo.lowStock.length}
            </div>
            <div className={styles.stockCardSub}>
              {stockInfo.lowStock.length === 0
                ? "Níveis adequados"
                : `${stockInfo.lowStock.length === 1 ? "produto" : "produtos"} com ≤10 un.`}
            </div>
            {stockInfo.lowStock.length > 0 && (
              <div className={styles.stockList}>
                {stockInfo.lowStock
                  .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0))
                  .slice(0, 3)
                  .map((p) => (
                    <div key={p.id} className={styles.stockItem}>
                      <span className={styles.stockDot} data-variant="amber" />
                      <span className={styles.stockName}>{p.name}</span>
                      <span className={styles.stockQty}>{p.stock} un.</span>
                    </div>
                  ))}
                {stockInfo.lowStock.length > 3 && (
                  <div className={styles.stockMore}>
                    +{stockInfo.lowStock.length - 3} mais
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {!hasStockAlerts && (
          <div className={styles.allGood}>
            <span className={styles.allGoodIcon}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            Nenhum alerta de estoque
          </div>
        )}
      </section>

      {/* ── Fiado ── */}
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Vendas Fiado</h2>
          <button
            className={styles.sectionLink}
            onClick={() => handleActiveView("credit-sales")}
          >
            Ver todos →
          </button>
        </div>

        <div className={styles.creditGrid}>
          <div className={`${styles.creditSummaryCard} ${creditInfo.totalPending > 0 ? styles.creditCardAmber : styles.creditCardOk}`}>
            <div className={styles.creditSummaryTop}>
              <div>
                <div className={styles.creditLabel}>Total pendente</div>
                <div className={styles.creditValue}>
                  {formatCurrency(creditInfo.totalPending)}
                </div>
              </div>
              <div className={styles.creditBadge}>
                {creditInfo.count}
              </div>
            </div>
            <div className={styles.creditMeta}>
              {creditInfo.uniqueCustomers === 0
                ? "Nenhum fiado em aberto"
                : `${creditInfo.uniqueCustomers} ${
                    creditInfo.uniqueCustomers === 1 ? "cliente" : "clientes"
                  } com débito pendente`}
            </div>
          </div>

          {creditInfo.topDebtors.length > 0 && (
            <div className={styles.debtorsCard}>
              <div className={styles.debtorsTitle}>Maiores devedores</div>
              <div className={styles.debtorsList}>
                {creditInfo.topDebtors.map(([name, total], i) => (
                  <div key={name} className={styles.debtorRow}>
                    <div className={styles.debtorRank}>{i + 1}</div>
                    <div className={styles.debtorAvatar}>
                      {name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className={styles.debtorName}>{name}</div>
                    <div className={styles.debtorAmount}>
                      {formatCurrency(total)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {creditInfo.topDebtors.length === 0 && (
            <div className={styles.creditEmpty}>
              <span className={styles.allGoodIcon}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
              Nenhum fiado pendente
            </div>
          )}
        </div>
      </section>

      {/* ── Pedidos da gráfica ── */}
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Pedidos da Gráfica</h2>
          <button
            className={styles.sectionLink}
            onClick={() => handleActiveView("orders")}
          >
            Ver todos →
          </button>
        </div>

        <div className={styles.creditGrid}>
          <div className={`${styles.creditSummaryCard} ${ordersInfo.summary.receivableCents > 0 ? styles.creditCardAmber : styles.creditCardOk}`}>
            <div className={styles.creditSummaryTop}>
              <div>
                <div className={styles.creditLabel}>A receber de pedidos</div>
                <div className={styles.creditValue}>
                  {formatCurrency(ordersInfo.summary.receivableCents)}
                </div>
              </div>
              <div className={styles.creditBadge}>
                {ordersInfo.summary.receivableCount}
              </div>
            </div>
            <div className={styles.creditMeta}>
              {ordersInfo.summary.overdueCount > 0
                ? `${ordersInfo.summary.overdueCount} ${ordersInfo.summary.overdueCount === 1 ? "pedido atrasado" : "pedidos atrasados"} · `
                : ""}
              {ordersInfo.summary.inProductionCount} em produção ·{" "}
              {ordersInfo.summary.readyCount} prontos ·{" "}
              {ordersInfo.summary.waitingDepositCount} aguardando sinal
            </div>
          </div>

          {ordersInfo.dueThisWeek.length > 0 ? (
            <div className={styles.debtorsCard}>
              <div className={styles.debtorsTitle}>Entregas esta semana</div>
              <div className={styles.debtorsList}>
                {ordersInfo.dueThisWeek.slice(0, 4).map((order) => (
                  <div key={order.id} className={styles.debtorRow}>
                    <div className={styles.debtorAvatar}>
                      {order.customerName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className={styles.debtorName}>
                      {order.title} · {order.customerName}
                    </div>
                    <div className={styles.debtorAmount}>
                      {deliveryLabel(order)} · {formatCivilDate(order.deliveryDateCivil)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className={styles.creditEmpty}>
              <span className={styles.allGoodIcon}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
              Nenhuma entrega esta semana
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

// ── Componente CaixaCard ──────────────────────────────────────────────────
interface CaixaCardProps {
  caixa: {
    saldo: number;
    entradas: number;
    saidas: number;
    vendas: number;
    servicos: number;
    aportes: number;
    fiadosRecebidos: number;
    pedidosRecebidos: number;
    compras: number;
    pagamentos: number;
  };
  creditPending: number;
}

function CaixaCard({ caixa, creditPending }: CaixaCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isPositive = caixa.saldo >= 0;

  return (
    <div className={`${styles.caixaCard} ${isPositive ? styles.caixaPositive : styles.caixaNegative}`}>
      <div className={styles.caixaTop}>
        <div className={styles.caixaLeft}>
          <div className={styles.caixaLabel}>Saldo em Caixa</div>
          <div className={`${styles.caixaValue} ${isPositive ? styles.caixaValuePositive : styles.caixaValueNegative}`}>
            {formatCurrency(caixa.saldo)}
          </div>
          <div className={styles.caixaMeta}>Dinheiro que entrou e saiu · acumulado total</div>
        </div>

        <div className={styles.caixaRight}>
          <div className={styles.caixaSummaryRow}>
            <span className={styles.caixaSummaryLabel}>
              <span className={styles.dotGreen} /> Entradas
            </span>
            <span className={styles.caixaSummaryValue}>{formatCurrency(caixa.entradas)}</span>
          </div>
          <div className={styles.caixaDivider} />
          <div className={styles.caixaSummaryRow}>
            <span className={styles.caixaSummaryLabel}>
              <span className={styles.dotRed} /> Saídas
            </span>
            <span className={`${styles.caixaSummaryValue} ${styles.caixaSummaryRed}`}>
              − {formatCurrency(caixa.saidas)}
            </span>
          </div>
          {creditPending > 0 && (
            <>
              <div className={styles.caixaDivider} />
              <div className={styles.caixaSummaryRow}>
                <span className={styles.caixaSummaryLabel}>
                  <span className={styles.dotAmber} /> A receber (fiado)
                </span>
                <span className={styles.caixaSummaryAmber}>{formatCurrency(creditPending)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Detalhamento expandível */}
      <button className={styles.caixaToggle} onClick={() => setExpanded((v) => !v)}>
        {expanded ? "Ocultar detalhes ▲" : "Ver detalhamento ▼"}
      </button>

      {expanded && (
        <div className={styles.caixaDetail}>
          <div className={styles.caixaDetailCol}>
            <div className={styles.caixaDetailTitle}>Entradas</div>
            <DetailRow label="Vendas recebidas"  value={caixa.vendas}           color="green" />
            <DetailRow label="Serviços recebidos" value={caixa.servicos}         color="green" />
            <DetailRow label="Fiados recebidos"  value={caixa.fiadosRecebidos}  color="green" />
            <DetailRow label="Pedidos recebidos" value={caixa.pedidosRecebidos} color="green" />
            <DetailRow label="Aportes (capital)" value={caixa.aportes}          color="green" />
          </div>
          <div className={styles.caixaDetailDivider} />
          <div className={styles.caixaDetailCol}>
            <div className={styles.caixaDetailTitle}>Saídas</div>
            <DetailRow label="Compras"    value={caixa.compras}    color="red" />
            <DetailRow label="Pagamentos" value={caixa.pagamentos} color="red" />
          </div>
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, value, color }: { label: string; value: number; color: "green" | "red" }) {
  if (value === 0) return null;
  return (
    <div className={styles.detailRow}>
      <span className={styles.detailLabel}>{label}</span>
      <span className={`${styles.detailValue} ${color === "red" ? styles.detailRed : styles.detailGreen}`}>
        {color === "red" ? "− " : "+ "}{formatCurrency(value)}
      </span>
    </div>
  );
}

// ── Componente auxiliar KpiCard ────────────────────────────────────────────
interface KpiCardProps {
  label: string;
  value: string;
  subtitle: string;
  variant: "green" | "red" | "amber" | "accent" | "purple";
  icon: React.ReactNode;
  isCount?: boolean;
}

function KpiCard({ label, value, subtitle, variant, icon, isCount }: KpiCardProps) {
  return (
    <div className={`${styles.kpiCard} ${styles[`kpi_${variant}`]}`}>
      <div className={styles.kpiTop}>
        <span className={styles.kpiLabel}>{label}</span>
        <span className={styles.kpiIcon}>{icon}</span>
      </div>
      <div className={`${styles.kpiValue} ${isCount ? styles.kpiValueCount : ""}`}>
        {value}
      </div>
      <div className={styles.kpiSub}>{subtitle}</div>
    </div>
  );
}
