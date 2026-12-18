// src/presenters/components/templates/Sidebar/index.tsx
import React from "react";
import styles from "./sidebar.module.css";
import { IoClose } from "react-icons/io5";
import { useTransaction } from "../../../contexts/TransactionContext";
import { useOrders } from "../../../contexts/OrderContext";
import { useClosing } from "../../../contexts/ClosingContext";
import { unclosedEntryDates } from "../../../../domain/services/cashClosing";
import { todayCivilDate } from "../../../../domain/civilDate";
import { deliveryUrgency } from "../../../../domain/services/orders";
import { useAuth } from "../../../contexts/AuthContext";
import { FiLogOut } from "react-icons/fi";
import { ActiveViewProps } from "../../../pages/Dashboard";
import { formatCount } from "../../../../utils/formatNumber";

interface SidebarItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  group?: string;
  onClick: () => void;
  showBadge?: boolean;
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  items: SidebarItem[];
  activeView: ActiveViewProps;
}

const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  items,
  activeView,
}) => {
  const { transactions, creditPayments } = useTransaction();
  const { orders, orderPayments } = useOrders();
  const { closings } = useClosing();
  const { user, logout } = useAuth();
  const userLabel = user?.email ?? "Conta da loja";
  const initials = (user?.email ?? "FM").slice(0, 2).toUpperCase();
  const pendingCredit = transactions.filter(
    (t) => t.type === "credit_sale" && !t.isPaid
  ).length;
  const urgentOrders = orders.filter((order) => {
    const urgency = deliveryUrgency(order);
    return urgency === "overdue" || urgency === "today";
  }).length;
  const unclosedDays = unclosedEntryDates(
    { transactions, creditPayments, orderPayments },
    closings,
    todayCivilDate()
  ).length;

  const badgeFor = (item: SidebarItem): { count: number; label: string } | null => {
    if (!item.showBadge) return null;
    if (item.id === "orders") {
      return urgentOrders > 0
        ? {
            count: urgentOrders,
            label: `${formatCount(urgentOrders)} ${urgentOrders === 1 ? "pedido urgente" : "pedidos urgentes"} (atrasados ou para hoje)`,
          }
        : null;
    }
    if (item.id === "cash-closing") {
      return unclosedDays > 0
        ? {
            count: unclosedDays,
            label: `${formatCount(unclosedDays)} ${unclosedDays === 1 ? "dia sem fechar" : "dias sem fechar"}`,
          }
        : null;
    }
    return pendingCredit > 0
      ? {
          count: pendingCredit,
          label: `${formatCount(pendingCredit)} ${pendingCredit === 1 ? "fiado em aberto" : "fiados em aberto"}`,
        }
      : null;
  };

  // Group items
  const groups = items.reduce<Record<string, SidebarItem[]>>((acc, item) => {
    const g = item.group || "Menu";
    if (!acc[g]) acc[g] = [];
    acc[g].push(item);
    return acc;
  }, {});

  return (
    <aside className={`${styles.sidebar} ${isOpen ? styles.open : ""}`}>
      {/* Logo */}
      <div className={styles.logo}>
        <div className={styles.logoIcon}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2.5"
          >
            <path d="M12 2L2 7l10 5 10-5-10-5z" />
            <path d="M2 17l10 5 10-5" />
            <path d="M2 12l10 5 10-5" />
          </svg>
        </div>
        <div className={styles.logoTexts}>
          <div className={styles.logoText}>FinManager</div>
          <div className={styles.logoSub}>Lojinha e gráfica</div>
        </div>
        <button
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Fechar menu"
        >
          <IoClose />
        </button>
      </div>

      {/* Navigation */}
      <nav className={styles.nav} aria-label="Navegação principal">
        {Object.entries(groups).map(([groupName, groupItems]) => (
          <div key={groupName} className={styles.navGroup}>
            <div className={styles.navGroupLabel}>{groupName}</div>
            {groupItems.map((item) => {
              const isActive = activeView === item.id;
              const badge = badgeFor(item);

              return (
                <button
                  key={item.id}
                  className={`${styles.navBtn} ${isActive ? styles.active : ""}`}
                  onClick={item.onClick}
                  aria-current={isActive ? "page" : undefined}
                >
                  {item.icon && (
                    <span className={styles.navIcon}>{item.icon}</span>
                  )}
                  <span className={styles.navLabel}>{item.label}</span>
                  {badge !== null && (
                    <span
                      className={styles.badge}
                      title={badge.label}
                      aria-label={badge.label}
                    >
                      {formatCount(badge.count)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className={styles.footer}>
        <div className={styles.userRow}>
          <div className={styles.userAvatar}>{initials}</div>
          <div className={styles.userInfo}>
            <div className={styles.userName} title={userLabel}>
              {userLabel}
            </div>
            <div className={styles.userRole}>Conta da loja</div>
          </div>
          <button
            className={styles.logoutBtn}
            onClick={() => void logout()}
            aria-label="Sair da conta"
            title="Sair da conta"
          >
            <FiLogOut />
            <span>Sair</span>
          </button>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
