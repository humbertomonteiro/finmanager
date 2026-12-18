import React, { useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import styles from "./auth.module.css";
import { FaEye, FaEyeSlash } from "react-icons/fa6";

type Mode = "login" | "reset";

const AuthPage: React.FC = () => {
  const { signIn, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError("Informe o e-mail.");
      return;
    }
    if (mode !== "reset" && password.length < 6) {
      setError("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(email, password);
      } else {
        await resetPassword(email);
        setNotice(
          "Se existir uma conta com esse e-mail, enviamos um link para redefinir a senha. Confira sua caixa de entrada."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Algo deu errado. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.brand}>
          <div className={styles.logoIcon} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
              <path d="M12 2L2 7l10 5 10-5-10-5z" />
              <path d="M2 17l10 5 10-5" />
              <path d="M2 12l10 5 10-5" />
            </svg>
          </div>
          <div>
            <h1 id="auth-title" className={styles.title}>FinManager</h1>
            <p className={styles.subtitle}>Lojinha e serviços gráficos</p>
          </div>
        </div>

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="auth-email">E-mail</label>
            <input
              id="auth-email"
              className={styles.input}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@exemplo.com"
              required
            />
          </div>

          {mode !== "reset" && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="auth-password">Senha</label>
              <div className={styles.passwordBox}>
                <input
                  id="auth-password"
                  className={styles.input}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Sua senha"
                  required
                />
                <button
                  type="button"
                  className={styles.togglePassword}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <FaEyeSlash /> : <FaEye />}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className={styles.error} role="alert">{error}</p>
          )}
          {notice && (
            <p className={styles.notice} role="status">{notice}</p>
          )}

          <button className={styles.submit} type="submit" disabled={busy}>
            {busy
              ? "Aguarde…"
              : mode === "login"
                ? "Entrar"
                : "Enviar link de recuperação"}
          </button>
        </form>

        {mode === "login" && (
          <button type="button" className={styles.linkBtn} onClick={() => switchMode("reset")}>
            Esqueci minha senha
          </button>
        )}
        {mode === "reset" && (
          <button type="button" className={styles.linkBtn} onClick={() => switchMode("login")}>
            Voltar para o login
          </button>
        )}
      </section>
    </main>
  );
};

export default AuthPage;
