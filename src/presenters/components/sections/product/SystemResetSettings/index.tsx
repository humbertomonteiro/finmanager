import React, { useRef, useState } from "react";
import { FaTriangleExclamation } from "react-icons/fa6";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useProduct } from "../../../../contexts/ProductContext";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  backupCounts,
  backupFileName,
  parseBackup,
  type BackupFile,
} from "../../../../../infrastructure/backup/backupFormat";
import {
  downloadBackup,
  exportAccountData,
  importAccountData,
} from "../../../../../infrastructure/backup/firestoreBackup";
import type { ResetType } from "../../../../../domain/usecases/ResetSystemUsecase";
import { formatCount } from "../../../../../utils/formatNumber";
import { FiadoSettings } from "../../settings/FiadoSettings";
import { PricingSettings } from "../../settings/PricingSettings";
import { PlaceRulesSettings } from "../../settings/PlaceRulesSettings";
import styles from "./systemResetSettings.module.css";

type ResetMode = "transactions" | "products" | "all";

const RESET_MAP: Record<ResetMode, ResetType> = {
  transactions: "transactions_keep_stock",
  products: "products",
  all: "full",
};

const RESET_LABELS: Record<ResetMode, string> = {
  transactions: "Apagar todas as transações",
  products: "Apagar todos os produtos",
  all: "Resetar todo o sistema",
};

const SECTIONS = [
  { id: "config-fiado", label: "Fiado e WhatsApp" },
  { id: "config-precificacao", label: "Precificação" },
  { id: "config-backup", label: "Backup" },
  { id: "config-perigo", label: "Zona de perigo" },
];

export const SystemResetSettings: React.FC = () => {
  const { transactions, fetchTransactions } = useTransaction();
  const { products, fetchProducts, resetSystem } = useProduct();
  const { customers, fetchCustomers } = useCustomer();
  const { user, reauthenticate } = useAuth();

  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const [activeSection, setActiveSection] = useState("config-fiado");

  const [pendingImport, setPendingImport] = useState<BackupFile | null>(null);
  const [resetMode, setResetMode] = useState<ResetMode | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showResult = (message: string, type: "success" | "error") => {
    setResult({ message, type });
    setTimeout(() => setResult(null), 6000);
  };

  const refreshAll = async () => {
    await Promise.all([fetchTransactions(), fetchProducts(), fetchCustomers()]);
  };

  const goToSection = (id: string) => {
    setActiveSection(id);
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleExport = async () => {
    if (!user) return;
    setBusy("export");
    try {
      const backup = await exportAccountData(user.uid);
      downloadBackup(backup, backupFileName());
      const counts = backupCounts(backup);
      showResult(
        `Backup baixado: ${formatCount(counts.products)} produtos, ${formatCount(counts.customers)} clientes, ${formatCount(counts.transactions)} transações. Guarde o arquivo em local seguro.`,
        "success"
      );
    } catch (err) {
      showResult(
        err instanceof Error ? err.message : "Erro ao exportar o backup.",
        "error"
      );
    } finally {
      setBusy(null);
    }
  };

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseBackup(text);
      setPendingImport(backup);
    } catch (err) {
      showResult(
        err instanceof Error ? err.message : "Arquivo de backup inválido.",
        "error"
      );
    }
  };

  const handleImport = async () => {
    if (!user || !pendingImport) return;
    setBusy("import");
    try {
      const { imported } = await importAccountData(user.uid, pendingImport);
      await refreshAll();
      setPendingImport(null);
      showResult(
        `Importação concluída: ${formatCount(imported.products)} produtos, ${formatCount(imported.customers)} clientes, ${formatCount(imported.transactions)} transações, ${formatCount(imported.creditPayments)} pagamentos de fiado.`,
        "success"
      );
    } catch (err) {
      showResult(
        err instanceof Error ? err.message : "Erro ao importar o backup.",
        "error"
      );
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    if (!user || !resetMode) return;
    if (confirmText.trim().toUpperCase() !== "APAGAR") {
      showResult("Digite APAGAR para confirmar a exclusão.", "error");
      return;
    }
    setBusy("reset");
    try {
      await reauthenticate(confirmPassword);
      // Rede de segurança: baixa um backup completo antes de apagar.
      const backup = await exportAccountData(user.uid);
      downloadBackup(backup, backupFileName());
      await resetSystem(RESET_MAP[resetMode]);
      await refreshAll();
      showResult(
        `${RESET_LABELS[resetMode]} concluído. Um backup foi baixado antes da exclusão.`,
        "success"
      );
      setResetMode(null);
      setConfirmText("");
      setConfirmPassword("");
    } catch (err) {
      showResult(
        err instanceof Error ? err.message : "Erro ao executar a exclusão.",
        "error"
      );
    } finally {
      setBusy(null);
    }
  };

  const importCounts = pendingImport ? backupCounts(pendingImport) : null;

  return (
    <div className={styles.container}>
      <p className={styles.pageSub}>
        Conta: {user?.email ?? "—"} · backup e gerenciamento do sistema
      </p>

      <nav className={styles.sectionNav} aria-label="Seções das configurações">
        <div className="fm-chips">
          {SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className={`fm-chip ${activeSection === section.id ? "fm-chip-active" : ""}`}
              aria-current={activeSection === section.id ? "true" : undefined}
              onClick={() => goToSection(section.id)}
            >
              {section.label}
            </button>
          ))}
        </div>
      </nav>

      {result && (
        <p
          className={`fm-feedback ${result.type === "success" ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {result.message}
        </p>
      )}

      <div className={styles.statsGrid}>
        <div className={styles.statItem}>
          <div className={styles.statValue}>{formatCount(transactions.length)}</div>
          <div className={styles.statLabel}>Transações</div>
        </div>
        <div className={styles.statItem}>
          <div className={styles.statValue}>{formatCount(products.length)}</div>
          <div className={styles.statLabel}>Produtos</div>
        </div>
        <div className={styles.statItem}>
          <div className={styles.statValue}>{formatCount(customers.length)}</div>
          <div className={styles.statLabel}>Clientes</div>
        </div>
        <div className={styles.statItem}>
          <div className={styles.statValue}>
            {formatCount(
              transactions.filter((t) => t.isCredit && t.remainingCents > 0).length
            )}
          </div>
          <div className={styles.statLabel}>Fiados pendentes</div>
        </div>
      </div>

      <FiadoSettings />

      {/* Precificação */}
      <section
        id="config-precificacao"
        className={styles.card}
        aria-label="Precificação"
      >
        <PricingSettings />
      </section>

      {/* Lugares do dinheiro */}
      <section
        id="config-lugares"
        className={styles.card}
        aria-label="Lugares do dinheiro"
      >
        <PlaceRulesSettings />
      </section>

      {/* Backup */}
      <section
        id="config-backup"
        className={styles.card}
        aria-labelledby="backup-title"
      >
        <h2 id="backup-title" className={styles.cardTitle}>
          Backup dos dados
        </h2>
        <p className={styles.desc}>
          Baixe uma cópia completa dos dados da conta (produtos, clientes,
          transações, pagamentos e cobranças de fiado e configurações) em
          arquivo JSON. Guarde em local seguro — é a sua rede de segurança.
          Para restaurar, importe o arquivo aqui.
        </p>
        <div className="fm-actions">
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            onClick={handleExport}
            disabled={busy !== null}
          >
            {busy === "export" ? "Gerando backup…" : "Baixar backup"}
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
          >
            Importar backup…
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={handleFileSelected}
            aria-label="Selecionar arquivo de backup"
          />
        </div>

        {pendingImport && importCounts && (
          <div
            className={styles.confirmBox}
            role="alertdialog"
            aria-labelledby="import-title"
          >
            <p id="import-title" className={styles.confirmTitle}>
              Confirmar importação?
            </p>
            <p className={styles.desc}>
              O arquivo contém {formatCount(importCounts.products)} produtos,{" "}
              {formatCount(importCounts.customers)} clientes,{" "}
              {formatCount(importCounts.transactions)} transações,{" "}
              {formatCount(importCounts.creditPayments)} pagamentos de fiado e{" "}
              {formatCount(importCounts.fiadoCharges)} cobranças registradas.
              Registros com o mesmo código serão sobrescritos. Recomendamos
              baixar um backup atual antes de importar.
            </p>
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                onClick={handleImport}
                disabled={busy !== null}
              >
                {busy === "import" ? "Importando…" : "Importar agora"}
              </button>
              <button
                type="button"
                className="fm-btn fm-btn-secondary"
                onClick={() => setPendingImport(null)}
                disabled={busy !== null}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Zona de perigo */}
      <section
        id="config-perigo"
        className={`${styles.card} ${styles.dangerCard}`}
        aria-labelledby="danger-title"
      >
        <h2 id="danger-title" className={styles.dangerTitle}>
          <FaTriangleExclamation aria-hidden /> Zona de perigo
        </h2>
        <p className={styles.desc}>
          Estas ações são <strong>permanentes</strong>. Antes de apagar, o
          sistema baixa um backup completo e pede sua senha novamente.
        </p>

        <div className={styles.dangerAction}>
          <div className={styles.dangerText}>
            <div className={styles.actionTitle}>Apagar transações</div>
            <div className={styles.desc}>
              Remove todo o histórico de transações, pagamentos e cobranças
              de fiado. Produtos e estoque são mantidos.
            </div>
          </div>
          <button
            type="button"
            className="fm-btn fm-btn-danger"
            onClick={() => setResetMode("transactions")}
            disabled={busy !== null}
          >
            Apagar transações
          </button>
        </div>
        <div className={styles.dangerAction}>
          <div className={styles.dangerText}>
            <div className={styles.actionTitle}>Apagar produtos</div>
            <div className={styles.desc}>
              Remove todo o catálogo de produtos. As transações são mantidas.
            </div>
          </div>
          <button
            type="button"
            className="fm-btn fm-btn-danger"
            onClick={() => setResetMode("products")}
            disabled={busy !== null}
          >
            Apagar produtos
          </button>
        </div>
        <div className={styles.dangerAction}>
          <div className={styles.dangerText}>
            <div className={styles.actionTitle}>Resetar sistema completo</div>
            <div className={styles.desc}>
              Apaga TODOS os dados da conta: transações, produtos, clientes,
              categorias, fiado e configurações.
            </div>
          </div>
          <button
            type="button"
            className="fm-btn fm-btn-danger"
            onClick={() => setResetMode("all")}
            disabled={busy !== null}
          >
            Resetar tudo
          </button>
        </div>

        {resetMode && (
          <div
            className={styles.confirmBox}
            role="alertdialog"
            aria-labelledby="reset-title"
          >
            <p id="reset-title" className={styles.confirmTitle}>
              {RESET_LABELS[resetMode]}?
            </p>
            <p className={styles.desc}>
              Um backup completo será baixado antes. Para confirmar, digite{" "}
              <strong>APAGAR</strong> e informe sua senha.
            </p>
            <div className={styles.confirmFields}>
              <div>
                <label className="fm-field-label" htmlFor="reset-confirm-text">
                  Digite APAGAR
                </label>
                <input
                  id="reset-confirm-text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div>
                <label className="fm-field-label" htmlFor="reset-confirm-password">
                  Sua senha
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
            </div>
            <div className="fm-actions">
              <button
                type="button"
                className="fm-btn fm-btn-danger"
                onClick={handleReset}
                disabled={
                  busy !== null ||
                  confirmText.trim().toUpperCase() !== "APAGAR" ||
                  !confirmPassword
                }
              >
                {busy === "reset" ? "Apagando…" : "Confirmar exclusão"}
              </button>
              <button
                type="button"
                className="fm-btn fm-btn-secondary"
                onClick={() => {
                  setResetMode(null);
                  setConfirmText("");
                  setConfirmPassword("");
                }}
                disabled={busy !== null}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
