import { BrowserRouter } from "react-router-dom";
import RoutesApp from "./infrastructure/routes/RoutesApp";
import { AuthProvider } from "./presenters/contexts/AuthContext";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <RoutesApp />
      </AuthProvider>
    </BrowserRouter>
  );
}
