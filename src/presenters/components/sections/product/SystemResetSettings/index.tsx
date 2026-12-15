import React, { useRef, useState } from "react";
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
import { FiadoSettings } from "../../settings/FiadoSettings";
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

  const handleExport = async () => {
    if (!user) return;
    setBusy("export");
    try {
      const backup = await exportAccountData(user.uid);
      downloadBackup(backup, backupFileName());
      const counts = backupCounts(backup);
      showResult(
        `Backup baixado: ${counts.products} produtos, ${counts.customers} clientes, ${counts.transactions} transações. Guarde o arquivo em local seguro.`,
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
        `Importação concluída: ${imported.products} produtos, ${imported.customers} clientes, ${imported.transactions} transações, ${imported.creditPayments} pagamentos de fiado.`,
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
      showResult('Digite APAGAR para confirmar a exclusão.', "error");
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
      <div className={styles.pageHeader}>
        <div className={styles.headerLeft}>
          <div className={styles.headerIcon}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
            </svg>
          </div>
          <div>
            <div className={styles.pageTitle}>Configurações</div>
            <div className={styles.pageSub}>
              Conta: {user?.email ?? "—"} · backup e gerenciamento do sistema
            </div>
          </div>
        </div>
      </div>

      {result && (
        <div className={`${styles.feedback} ${styles["feedback_" + result.type]}`} role="status">
          {result.type === "success" ? "✓" : "✕"} {result.message}
        </div>
      )}

      <div className={styles.statsCard}>
        <div className={styles.statsTitle}>Resumo do sistema</div>
        <div className={styles.statsGrid}>
          <div className={styles.statItem}>
            <div className={styles.statValue}>{transactions.length}</div>
            <div className={styles.statLabel}>Transações</div>
          </div>
          <div className={styles.statItem}>
            <div className={styles.statValue}>{products.length}</div>
            <div className={styles.statLabel}>Produtos</div>
          </div>
          <div className={styles.statItem}>
            <div className={styles.statValue}>{customers.length}</div>
            <div className={styles.statLabel}>Clientes</div>
          </div>
          <div className={styles.statItem}>
            <div className={styles.statValue}>
              {transactions.filter((t) => t.isCredit && t.remainingCents > 0).length}
            </div>
            <div className={styles.statLabel}>Fiados pendentes</div>
          </div>
        </div>
      </div>

      <FiadoSettings />

      {/* Backup */}
      <div className={styles.backupCard}>
        <div className={styles.statsTitle}>Backup dos dados</div>
        <p className={styles.backupDesc}>
          Baixe uma cópia completa dos dados da conta (produtos, clientes,
          transações, pagamentos e cobranças de fiado e configurações) em
          arquivo JSON. Guarde em local seguro — é a sua rede
          de segurança. Para restaurar, importe o arquivo aqui.
        </p>
        <div className={styles.backupActions}>
          <button className={styles.btnPrimary} onClick={handleExport} disabled={busy !== null}>
            {busy === "export" ? "Gerando backup…" : "Baixar backup"}
          </button>
          <button
            className={styles.btnSecondary}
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
          <div className={styles.importConfirm} role="alertdialog" aria-labelledby="import-title">
            <p id="import-title" className={styles.importTitle}>
              Confirmar importação?
            </p>
            <p className={styles.backupDesc}>
              O arquivo contém {importCounts.products} produtos,{" "}
              {importCounts.customers} clientes, {importCounts.transactions}{" "}
              transações, {importCounts.creditPayments} pagamentos de fiado e{" "}
              {importCounts.fiadoCharges} cobranças registradas. Registros com
              o mesmo código serão sobrescritos.
              Recomendamos baixar um backup atual antes de importar.
            </p>
            <div className={styles.backupActions}>
              <button className={styles.btnPrimary} onClick={handleImport} disabled={busy !== null}>
                {busy === "import" ? "Importando…" : "Importar agora"}
              </button>
              <button
                className={styles.btnSecondary}
                onClick={() => setPendingImport(null)}
                disabled={busy !== null}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Danger zone */}
      <div className={styles.dangerCard}>
        <div className={styles.dangerHeader}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: "var(--red)", flexShrink: 0 }}>
            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span className={styles.dangerTitle}>Zona de Perigo</span>
        </div>
        <p className={styles.dangerDesc}>
          Estas ações são <strong>permanentes</strong>. Antes de apagar, o
          sistema baixa um backup completo e pede sua senha novamente.
        </p>

        <div className={styles.dangerActions}>
          <div className={styles.dangerAction}>
            <div>
              <div className={styles.actionTitle}>Apagar transações</div>
              <div className={styles.actionDesc}>
                Remove todo o histórico de transações, pagamentos e cobranças de fiado. Produtos e estoque são mantidos.
              </div>
            </div>
            <button className={styles.btnDanger} onClick={() => setResetMode("transactions")} disabled={busy !== null}>
              Apagar transações
            </button>
          </div>
          <div className={styles.dangerDivider} />
          <div className={styles.dangerAction}>
            <div>
              <div className={styles.actionTitle}>Apagar produtos</div>
              <div className={styles.actionDesc}>
                Remove todo o catálogo de produtos. As transações são mantidas.
              </div>
            </div>
            <button className={styles.btnDanger} onClick={() => setResetMode("products")} disabled={busy !== null}>
              Apagar produtos
            </button>
          </div>
          <div className={styles.dangerDivider} />
          <div className={styles.dangerAction}>
            <div>
              <div className={styles.actionTitle}>Resetar sistema completo</div>
              <div className={styles.actionDesc}>
                Apaga TODOS os dados da conta: transações, produtos, clientes, categorias, fiado e configurações.
              </div>
            </div>
            <button className={`${styles.btnDanger} ${styles.btnDangerFull}`} onClick={() => setResetMode("all")} disabled={busy !== null}>
              Resetar tudo
            </button>
          </div>
        </div>

        {resetMode && (
          <div className={styles.importConfirm} role="alertdialog" aria-labelledby="reset-title">
            <p id="reset-title" className={styles.importTitle}>
              {RESET_LABELS[resetMode]}?
            </p>
            <p className={styles.backupDesc}>
              Um backup completo será baixado antes. Para confirmar, digite{" "}
              <strong>APAGAR</strong> e informe sua senha.
            </p>
            <div className={styles.confirmFields}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="reset-confirm-text">Digite APAGAR</label>
                <input
                  id="reset-confirm-text"
                  className={styles.input}
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="reset-confirm-password">Sua senha</label>
                <input
                  id="reset-confirm-password"
                  className={styles.input}
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
            </div>
            <div className={styles.backupActions}>
              <button
                className={styles.btnDanger}
                onClick={handleReset}
                disabled={busy !== null || confirmText.trim().toUpperCase() !== "APAGAR" || !confirmPassword}
              >
                {busy === "reset" ? "Apagando…" : "Confirmar exclusão"}
              </button>
              <button
                className={styles.btnSecondary}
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
      </div>
    </div>
  );
};
