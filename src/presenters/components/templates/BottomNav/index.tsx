// src/presenters/components/templates/BottomNav/index.tsx
// Navegação inferior do celular: Início, Transações, [+] central,
// Produtos e "Mais" (folha com os demais destinos).
import React, { useState } from "react";
import styles from "./bottomNav.module.css";
import type { ActiveViewProps } from "../../../pages/Dashboard";
import { formatCount } from "../../../../utils/formatNumber";
import { MdDashboard, MdSettings } from "react-icons/md";
import { FaBox, FaBoxes, FaClipboardList, FaCashRegister } from "react-icons/fa";
import { FaHandshake, FaPlus, FaUserGroup, FaArrowRightArrowLeft, FaTag, FaWallet } from "react-icons/fa6";
import { GrTransaction } from "react-icons/gr";
import { IoClose } from "react-icons/io5";

interface BottomNavProps {
  activeView: ActiveViewProps;
  onNavigate: (view: ActiveViewProps) => void;
  onPlus: () => void;
  showMigration: boolean;
  badges: {
    fiados: number;
    pedidos: number;
    fechamento: number;
  };
}

const MORE_VIEWS: ActiveViewProps[] = [
  "credit-sales",
  "credit-customers",
  "orders",
  "cash-closing",
  "pricing",
  "organize-places",
  "adjust-stock",
  "system-settings",
  "customer-migration",
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeView,
  onNavigate,
  onPlus,
  showMigration,
  badges,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MORE_VIEWS.includes(activeView);

  const go = (view: ActiveViewProps) => {
    setMoreOpen(false);
    onNavigate(view);
  };

  const moreItems: {
    view: ActiveViewProps;
    label: string;
    icon: React.ReactNode;
    badge?: { count: number; label: string };
  }[] = [
    {
      view: "credit-sales",
      label: "Fiados",
      icon: <FaHandshake />,
      badge:
        badges.fiados > 0
          ? {
              count: badges.fiados,
              label: `${formatCount(badges.fiados)} fiados em aberto`,
            }
          : undefined,
    },
    { view: "credit-customers", label: "Clientes", icon: <FaUserGroup /> },
    {
      view: "orders",
      label: "Pedidos da Gráfica",
      icon: <FaClipboardList />,
      badge:
        badges.pedidos > 0
          ? {
              count: badges.pedidos,
              label: `${formatCount(badges.pedidos)} pedidos urgentes (atrasados ou para hoje)`,
            }
          : undefined,
    },
    {
      view: "cash-closing",
      label: "Fechamento de Caixa",
      icon: <FaCashRegister />,
      badge:
        badges.fechamento > 0
          ? {
              count: badges.fechamento,
              label: `${formatCount(badges.fechamento)} dias sem fechar`,
            }
          : undefined,
    },
    { view: "adjust-stock", label: "Estoque", icon: <FaBoxes /> },
    { view: "pricing", label: "Precificação", icon: <FaTag /> },
    { view: "organize-places", label: "Organizar lugares", icon: <FaWallet /> },
    { view: "system-settings", label: "Configurações", icon: <MdSettings /> },
    ...(showMigration
      ? [
          {
            view: "customer-migration" as ActiveViewProps,
            label: "Migrar Fiados",
            icon: <FaArrowRightArrowLeft />,
          },
        ]
      : []),
  ];

  return (
    <>
      <nav className={styles.bar} aria-label="Navegação principal">
        <button
          type="button"
          className={`${styles.item} ${activeView === "dashboard" ? styles.active : ""}`}
          onClick={() => go("dashboard")}
          aria-current={activeView === "dashboard" ? "page" : undefined}
        >
          <span className={styles.icon}>
            <MdDashboard />
          </span>
          <span className={styles.label}>Início</span>
        </button>

        <button
          type="button"
          className={`${styles.item} ${activeView === "transactions" ? styles.active : ""}`}
          onClick={() => go("transactions")}
          aria-current={activeView === "transactions" ? "page" : undefined}
        >
          <span className={styles.icon}>
            <GrTransaction />
          </span>
          <span className={styles.label}>Transações</span>
        </button>

        <button
          type="button"
          className={styles.plus}
          onClick={onPlus}
          aria-label="Novo registro"
        >
          <FaPlus />
        </button>

        <button
          type="button"
          className={`${styles.item} ${activeView === "products" ? styles.active : ""}`}
          onClick={() => go("products")}
          aria-current={activeView === "products" ? "page" : undefined}
        >
          <span className={styles.icon}>
            <FaBox />
          </span>
          <span className={styles.label}>Produtos</span>
        </button>

        <button
          type="button"
          className={`${styles.item} ${moreActive ? styles.active : ""}`}
          onClick={() => setMoreOpen(true)}
          aria-haspopup="dialog"
          aria-current={moreActive ? "page" : undefined}
        >
          <span className={styles.icon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </span>
          <span className={styles.label}>Mais</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className={styles.sheetOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className={`${styles.sheet} sheetUp`} role="dialog" aria-modal="true" aria-label="Mais destinos">
            <div className={styles.sheetHead}>
              <span className={styles.sheetTitle}>Mais</span>
              <button
                type="button"
                className={styles.sheetClose}
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar"
              >
                <IoClose />
              </button>
            </div>
            <div className={styles.sheetList}>
              {moreItems.map((item) => (
                <button
                  key={item.view}
                  type="button"
                  className={`${styles.sheetItem} ${activeView === item.view ? styles.sheetActive : ""}`}
                  onClick={() => go(item.view)}
                  aria-current={activeView === item.view ? "page" : undefined}
                >
                  <span className={styles.sheetIcon}>{item.icon}</span>
                  <span className={styles.sheetLabel}>{item.label}</span>
                  {item.badge && (
                    <span
                      className={styles.badge}
                      title={item.badge.label}
                      aria-label={item.badge.label}
                    >
                      {formatCount(item.badge.count)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
