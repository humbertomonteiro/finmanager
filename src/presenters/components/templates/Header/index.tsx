// src/presenters/components/templates/Header/index.tsx
import React from "react";
import styles from "./header.module.css";
import { RxHamburgerMenu } from "react-icons/rx";
import { ActiveViewProps, type EditingData } from "../../../pages/Dashboard";
import { FaPlus } from "react-icons/fa6";

interface HeaderProps {
  onToggleSidebar: () => void;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  activeView: ActiveViewProps;
}

const VIEW_TITLES: Record<string, string> = {
  dashboard: "Início",
  transactions: "Transações",
  products: "Produtos",
  "adjust-stock": "Ajuste de Estoque",
  "credit-sales": "Fiados",
  "credit-customers": "Clientes",
  orders: "Pedidos da Gráfica",
  "cash-closing": "Fechamento de Caixa",
  pricing: "Precificação",
  "organize-places": "Organizar lugares",
  "customer-migration": "Migrar Fiados",
  "system-settings": "Configurações",
  "new-transaction": "Novo registro",
  "new-product": "Novo produto",
};

const Header: React.FC<HeaderProps> = ({
  onToggleSidebar,
  handleActiveView,
  activeView,
}) => {
  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <button
          className={styles.menuBtn}
          onClick={onToggleSidebar}
          aria-label="Abrir menu"
        >
          <RxHamburgerMenu />
        </button>
        <span className={styles.pageTitle}>
          {VIEW_TITLES[activeView] ?? "FinManager"}
        </span>
      </div>

      <div className={styles.right}>
        <button
          className={styles.primaryBtn}
          onClick={() => handleActiveView("new-transaction")}
        >
          <FaPlus aria-hidden="true" />
          <span>Novo registro</span>
        </button>
      </div>
    </header>
  );
};

export default Header;
