// src/presenters/pages/Dashboard/index.tsx
// FinManager — shell do app: sidebar (desktop), barra inferior (celular),
// painel de registro e sincronização da tela com o hash da URL.
import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import Sidebar from "../../components/templates/Sidebar";
import Header from "../../components/templates/Header";
import { BottomNav } from "../../components/templates/BottomNav";
import TransactionContent from "../../components/contents/TransactionContent";
import ProductContent from "../../components/contents/ProductContent";
import { DashboardContent } from "../../components/contents/DashboardContent";
import { CreateTransactionForm } from "../../components/sections/transaction/CreateTransactionForm";
import { CreateProductForm } from "../../components/sections/product/CreateProductForm";
import { StockAdjustmentForm } from "../../components/sections/product/StockAdjustmentForm";
import { CreditSalesList } from "../../components/sections/transaction/CreditSalesList";
import { OrdersList } from "../../components/sections/order/OrdersList";
import { CashClosingList } from "../../components/sections/closing/CashClosingList";
import { SystemResetSettings } from "../../components/sections/product/SystemResetSettings";
import { PricingPage } from "../../components/sections/pricing/PricingPage";
import { OrganizePlacesPage } from "../../components/sections/places/OrganizePlacesPage";
import type { OrderFormPrefill } from "../../components/sections/order/CreateOrderForm";
import { CustomersList } from "../../components/sections/customer/CustomersList";
import { CustomerMigration } from "../../components/sections/customer/CustomerMigration";
import { useTransaction } from "../../contexts/TransactionContext";
import { useOrders } from "../../contexts/OrderContext";
import { useClosing } from "../../contexts/ClosingContext";
import { unclosedEntryDates } from "../../../domain/services/cashClosing";
import { deliveryUrgency } from "../../../domain/services/orders";
import { todayCivilDate } from "../../../domain/civilDate";
import styles from "./dashboard.module.css";
import { Product } from "../../../domain/entities/Product";
import { Transaction } from "../../../domain/entities/Transaction";

export type EditingData = Product | Transaction | null;

import { MdDashboard, MdSettings } from "react-icons/md";
import { FaBox, FaBoxes, FaClipboardList, FaCashRegister } from "react-icons/fa";
import { GrTransaction } from "react-icons/gr";
import { FaHandshake, FaUserGroup, FaArrowRightArrowLeft, FaTag, FaWallet } from "react-icons/fa6";

export type ActiveViewProps =
  | "dashboard"
  | "transactions"
  | "products"
  | "new-transaction"
  | "new-product"
  | "adjust-stock"
  | "credit-sales"
  | "credit-customers"
  | "orders"
  | "cash-closing"
  | "pricing"
  | "organize-places"
  | "customer-migration"
  | "system-settings";

/** Correção de dia fechado em andamento (motivo + data pré-selecionada). */
export interface CorrectionContext {
  reason: string;
  presetDate?: string;
}

/** Hash da URL por tela (o botão voltar do navegador funciona). */
const VIEW_HASHES: Partial<Record<ActiveViewProps, string>> = {
  dashboard: "#/inicio",
  transactions: "#/transacoes",
  products: "#/produtos",
  "adjust-stock": "#/estoque",
  "credit-sales": "#/fiados",
  "credit-customers": "#/clientes",
  orders: "#/pedidos",
  "cash-closing": "#/fechamento",
  pricing: "#/precificacao",
  "organize-places": "#/organizar-lugares",
  "customer-migration": "#/migrar-fiados",
  "system-settings": "#/configuracoes",
};

const HASH_VIEWS: Record<string, ActiveViewProps> = Object.fromEntries(
  Object.entries(VIEW_HASHES).map(([view, hash]) => [hash, view as ActiveViewProps])
);

function viewFromHash(): ActiveViewProps {
  return HASH_VIEWS[window.location.hash] ?? "dashboard";
}

const Dashboard: React.FC = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActiveViewProps>(() => viewFromHash());
  const [dataEditing, setDataEditing] = useState<EditingData>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelType, setPanelType] = useState<"transaction" | "product" | null>(
    null
  );
  const [correctionContext, setCorrectionContext] =
    useState<CorrectionContext | null>(null);
  const [orderPrefill, setOrderPrefill] = useState<OrderFormPrefill | null>(null);
  const [productPrefill, setProductPrefill] = useState<{
    costPriceCents: number;
    salePriceCents: number;
  } | null>(null);
  const [focusOrderId, setFocusOrderId] = useState<string | null>(null);
  const syncingHash = useRef(false);

  const { transactions, creditPayments } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { closings } = useClosing();

  // "Migrar Fiados" só aparece se houver fiados legados sem cliente vinculado.
  const hasLegacyFiados = useMemo(
    () =>
      transactions.some(
        (t) =>
          (t.type === "credit_sale" || t.type === "credit_service") &&
          !t.customerId
      ),
    [transactions]
  );

  const badges = useMemo(
    () => ({
      fiados: transactions.filter((t) => t.type === "credit_sale" && !t.isPaid)
        .length,
      pedidos: orders.filter((order) => {
        const urgency = deliveryUrgency(order);
        return urgency === "overdue" || urgency === "today";
      }).length,
      fechamento: unclosedEntryDates(
        { transactions, creditPayments, orderPayments },
        closings,
        todayCivilDate()
      ).length,
    }),
    [transactions, creditPayments, orders, orderPayments, closings]
  );

  // View → hash (empurra no histórico, sem duplicar a entrada atual).
  useEffect(() => {
    const hash = VIEW_HASHES[activeView];
    if (!hash) return;
    if (window.location.hash !== hash) {
      syncingHash.current = true;
      window.location.hash = hash;
    }
  }, [activeView]);

  // Hash → view (botão voltar / link direto).
  useEffect(() => {
    const onHashChange = () => {
      if (syncingHash.current) {
        syncingHash.current = false;
        return;
      }
      const next = viewFromHash();
      setActiveView((prev) =>
        prev === "new-transaction" || prev === "new-product" ? prev : next
      );
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const openOrder = useCallback((orderId: string) => {
    setFocusOrderId(orderId);
    setActiveView("orders");
  }, []);

  const handleActiveView = useCallback((view: ActiveViewProps, data?: EditingData) => {
    setDataEditing(data ?? null);

    // Views que abrem como panel lateral: a tela de fundo (e o título do
    // header) continua sendo a view atual.
    if (view === "new-transaction") {
      setPanelType("transaction");
      setPanelOpen(true);
      return;
    }
    if (view === "new-product") {
      setPanelType("product");
      setPanelOpen(true);
      return;
    }
    setActiveView(view);
  }, []);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setPanelType(null);
    setDataEditing(null);
    setProductPrefill(null);
    const wasCorrection = correctionContext !== null;
    setCorrectionContext(null);
    if (wasCorrection) setActiveView("cash-closing");
  }, [correctionContext]);

  const openCorrectionTransaction = useCallback(
    (data: EditingData, correction: CorrectionContext) => {
      setCorrectionContext(correction);
      setDataEditing(data);
      setPanelType("transaction");
      setPanelOpen(true);
    },
    []
  );

  const navigate = useCallback((view: ActiveViewProps) => {
    setActiveView(view);
    setIsSidebarOpen(false);
  }, []);

  const sidebarItems = [
    {
      id: "dashboard",
      label: "Início",
      icon: <MdDashboard />,
      group: "Principal",
      onClick: () => navigate("dashboard"),
    },
    {
      id: "transactions",
      label: "Transações",
      icon: <GrTransaction />,
      group: "Principal",
      onClick: () => navigate("transactions"),
    },
    {
      id: "products",
      label: "Produtos",
      icon: <FaBox />,
      group: "Produtos",
      onClick: () => navigate("products"),
    },
    {
      id: "adjust-stock",
      label: "Estoque",
      icon: <FaBoxes />,
      group: "Produtos",
      onClick: () => navigate("adjust-stock"),
    },
    {
      id: "credit-sales",
      label: "Fiados",
      icon: <FaHandshake />,
      group: "Finanças",
      onClick: () => navigate("credit-sales"),
      showBadge: true,
    },
    {
      id: "credit-customers",
      label: "Clientes",
      icon: <FaUserGroup />,
      group: "Finanças",
      onClick: () => navigate("credit-customers"),
    },
    {
      id: "orders",
      label: "Pedidos da Gráfica",
      icon: <FaClipboardList />,
      group: "Gráfica",
      onClick: () => navigate("orders"),
      showBadge: true,
    },
    {
      id: "cash-closing",
      label: "Fechamento de Caixa",
      icon: <FaCashRegister />,
      group: "Finanças",
      onClick: () => navigate("cash-closing"),
      showBadge: true,
    },
    {
      id: "pricing",
      label: "Precificação",
      icon: <FaTag />,
      group: "Finanças",
      onClick: () => navigate("pricing"),
    },
    {
      id: "organize-places",
      label: "Organizar lugares",
      icon: <FaWallet />,
      group: "Finanças",
      onClick: () => navigate("organize-places"),
    },
    ...(hasLegacyFiados
      ? [
          {
            id: "customer-migration",
            label: "Migrar Fiados",
            icon: <FaArrowRightArrowLeft />,
            group: "Sistema",
            onClick: () => navigate("customer-migration"),
          },
        ]
      : []),
    {
      id: "system-settings",
      label: "Configurações",
      icon: <MdSettings />,
      group: "Sistema",
      onClick: () => navigate("system-settings"),
    },
  ];

  const renderMainContent = () => {
    switch (activeView) {
      case "dashboard":
        return (
          <DashboardContent handleActiveView={handleActiveView} onOpenOrder={openOrder} />
        );
      case "transactions":
        return (
          <TransactionContent
            handleActiveView={handleActiveView}
            onOpenOrder={openOrder}
            showAll
          />
        );
      case "products":
        return <ProductContent handleActiveView={handleActiveView} />;
      case "adjust-stock":
        return (
          <StockAdjustmentForm onClose={() => setActiveView("products")} />
        );
      case "credit-sales":
        return <CreditSalesList />;
      case "credit-customers":
        return <CustomersList />;
      case "orders":
        return (
          <OrdersList
            externalPrefill={orderPrefill}
            onExternalPrefillConsumed={() => setOrderPrefill(null)}
            focusOrderId={focusOrderId}
            onFocusConsumed={() => setFocusOrderId(null)}
          />
        );
      case "pricing":
        return (
          <PricingPage
            onCreateProduct={(costPriceCents, salePriceCents) => {
              setProductPrefill({ costPriceCents, salePriceCents });
              setDataEditing(null);
              setPanelType("product");
              setPanelOpen(true);
            }}
            onCreateOrder={(prefill) => {
              setOrderPrefill(prefill);
              setActiveView("orders");
            }}
            onOpenSettings={() => setActiveView("system-settings")}
          />
        );
      case "organize-places":
        return (
          <OrganizePlacesPage
            handleActiveView={handleActiveView}
            onOpenOrder={openOrder}
          />
        );
      case "cash-closing":
        return (
          <CashClosingList
            onEditTransaction={(transaction, reason) =>
              openCorrectionTransaction(transaction, { reason })
            }
            onNewCorrection={(dateCivil, reason) =>
              openCorrectionTransaction(null, { reason, presetDate: dateCivil })
            }
          />
        );
      case "customer-migration":
        return <CustomerMigration />;
      case "system-settings":
        return <SystemResetSettings />;
      default:
        return <TransactionContent handleActiveView={handleActiveView} />;
    }
  };

  return (
    <div className={styles.app}>
      {/* Sidebar overlay (mobile) */}
      {isSidebarOpen && (
        <div
          className={styles.sidebarOverlay}
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        items={sidebarItems}
        activeView={activeView}
      />

      <div className={styles.main}>
        <Header
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          handleActiveView={handleActiveView}
          activeView={activeView}
        />

        <main className={styles.content}>
          <div className={`${styles.view} fadeUp`} key={activeView}>
            {renderMainContent()}
          </div>
        </main>
      </div>

      {/* Panel overlay (acima da barra inferior) */}
      {panelOpen && (
        <div
          className={styles.panelOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) closePanel();
          }}
        >
          <div className={`${styles.panel} slideIn`}>
            {panelType === "transaction" && (
              <CreateTransactionForm
                transaction={dataEditing instanceof Transaction ? dataEditing : undefined}
                presetDate={correctionContext?.presetDate}
                correctionReason={correctionContext?.reason}
                handleActiveView={(v) => {
                  closePanel();
                  setActiveView(v);
                }}
                onClose={closePanel}
              />
            )}
            {panelType === "product" && (
              <CreateProductForm
                product={dataEditing instanceof Product ? dataEditing : undefined}
                prefill={productPrefill ?? undefined}
                handleActiveView={(v) => {
                  closePanel();
                  setActiveView(v);
                }}
                onClose={closePanel}
              />
            )}
          </div>
        </div>
      )}

      {/* Navegação inferior (celular) */}
      <BottomNav
        activeView={activeView}
        onNavigate={navigate}
        onPlus={() => handleActiveView("new-transaction")}
        showMigration={hasLegacyFiados}
        badges={badges}
      />
    </div>
  );
};

export default Dashboard;
