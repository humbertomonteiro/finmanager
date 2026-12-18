import { Routes, Route } from "react-router-dom";
import Dashboard from "../../presenters/pages/Dashboard";
import AuthPage from "../../presenters/pages/Auth";
import { useAuth } from "../../presenters/contexts/AuthContext";
import { ProductProvider } from "../../presenters/contexts/ProductContext";
import { TransactionProvider } from "../../presenters/contexts/TransactionContext";
import { CustomerProvider } from "../../presenters/contexts/CustomerContext";
import { SettingsProvider } from "../../presenters/contexts/SettingsContext";
import { OrderProvider } from "../../presenters/contexts/OrderContext";
import { MoneyPlacesProvider } from "../../presenters/contexts/MoneyPlacesContext";
import { ClosingProvider } from "../../presenters/contexts/ClosingContext";

const Splash = () => (
  <main
    style={{
      minHeight: "100dvh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: "var(--text-2)",
      fontFamily: "var(--font)",
    }}
    aria-busy="true"
  >
    Carregando…
  </main>
);

/**
 * O app só abre com sessão ativa. Sem login, mostra a tela de acesso;
 * com login, monta os provedores de dados escopados ao usuário
 * (key = uid garante estado limpo ao trocar de conta).
 */
export default function RoutesApp() {
  const { user, loading } = useAuth();

  if (loading) return <Splash />;
  if (!user) return <AuthPage />;

  return (
    <SettingsProvider key={`st-${user.uid}`}>
    <ClosingProvider key={`cc-${user.uid}`}>
    <TransactionProvider key={`tx-${user.uid}`}>
      <ProductProvider key={`pr-${user.uid}`}>
        <CustomerProvider key={`cu-${user.uid}`}>
        <OrderProvider key={`or-${user.uid}`}>
        <MoneyPlacesProvider key={`mp-${user.uid}`}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </MoneyPlacesProvider>
        </OrderProvider>
        </CustomerProvider>
      </ProductProvider>
    </TransactionProvider>
    </ClosingProvider>
    </SettingsProvider>
  );
}
