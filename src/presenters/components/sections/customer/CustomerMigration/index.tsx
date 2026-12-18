import React, { useState, useMemo } from "react";
import { FaCheck, FaHourglassHalf } from "react-icons/fa6";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { Customer } from "../../../../../domain/entities/Customer";
import { Transaction } from "../../../../../domain/entities/Transaction";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { formatCivilDate } from "../../../../../domain/civilDate";
import { EmptyState } from "../../../shared/EmptyState";
import styles from "./customerMigration.module.css";

interface GroupAction {
  status: "idle" | "loading" | "done" | "error";
  message?: string;
}

export const CustomerMigration: React.FC = () => {
  const { transactions, updateTransaction } = useTransaction();
  const { customers, createCustomer, fetchCustomers } = useCustomer();
  const [actions, setActions] = useState<Record<string, GroupAction>>({});
  const [linkTarget, setLinkTarget] = useState<Record<string, string>>({});

  // Fiados sem customerId vinculado
  const orphanCredits = useMemo(
    () =>
      transactions.filter(
        (t) =>
          (t.type === "credit_sale" || t.type === "credit_service") &&
          !t.customerId
      ),
    [transactions]
  );

  // Agrupa por customerName (case-insensitive normalizado)
  const groups = useMemo(() => {
    const map = new Map<string, { displayName: string; txs: Transaction[] }>();
    for (const t of orphanCredits) {
      const key = (t.customerName || "Sem nome").trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, { displayName: (t.customerName || "Sem nome").trim(), txs: [] });
      }
      map.get(key)!.txs.push(t);
    }
    return Array.from(map.entries())
      .map(([key, val]) => ({ key, ...val }))
      .sort((a, b) =>
        b.txs.reduce((s, t) => s + t.valueCents, 0) - a.txs.reduce((s, t) => s + t.valueCents, 0)
      );
  }, [orphanCredits]);

  const setAction = (key: string, action: GroupAction) => {
    setActions((prev) => ({ ...prev, [key]: action }));
  };

  const assignTransactions = async (txs: Transaction[], customerId: string, customerName: string) => {
    for (const t of txs) {
      const updated = new Transaction({
        ...t.toDTO(),
        customerId,
        customerName,
      });
      await updateTransaction(updated);
    }
  };

  const handleCreateAndAssign = async (group: { key: string; displayName: string; txs: Transaction[] }) => {
    setAction(group.key, { status: "loading" });
    try {
      const newCustomer = new Customer({ name: group.displayName });
      const id = await createCustomer(newCustomer);
      await assignTransactions(group.txs, id, group.displayName);
      await fetchCustomers();
      setAction(group.key, { status: "done", message: `Cliente criado e ${group.txs.length} transação(ões) vinculada(s).` });
    } catch (err) {
      setAction(group.key, { status: "error", message: errorMessage(err) });
    }
  };

  const handleLinkExisting = async (group: { key: string; displayName: string; txs: Transaction[] }) => {
    const targetId = linkTarget[group.key];
    if (!targetId) return;
    const customer = customers.find((c) => c.id === targetId);
    if (!customer) return;
    setAction(group.key, { status: "loading" });
    try {
      await assignTransactions(group.txs, customer.id!, customer.name);
      setAction(group.key, { status: "done", message: `${group.txs.length} transação(ões) vinculada(s) a "${customer.name}".` });
    } catch (err) {
      setAction(group.key, { status: "error", message: errorMessage(err) });
    }
  };

  const totalOrphans = orphanCredits.length;
  const doneCount = Object.values(actions).filter((a) => a.status === "done").length;

  if (totalOrphans === 0) {
    return (
      <EmptyState
        variant="done"
        title="Tudo migrado"
        text="Todas as transações fiado já estão vinculadas a um cliente."
      />
    );
  }

  return (
    <div className={styles.container}>
      <p className={styles.pageSub}>
        {formatCount(totalOrphans)}{" "}
        {totalOrphans === 1 ? "transação" : "transações"} sem cliente
        vinculado, agrupadas por nome. Crie um cliente ou vincule a um
        existente para cada grupo.
      </p>
      {doneCount > 0 && (
        <span className="fm-pill fm-pill-green">
          {formatCount(doneCount)} de {formatCount(groups.length)} grupos
          migrados
        </span>
      )}

      <div className="fm-list">
        {groups.map((group) => {
          const action = actions[group.key];
          const isDone = action?.status === "done";
          const isLoading = action?.status === "loading";
          const totalValue = group.txs.reduce((s, t) => s + t.valueCents, 0);
          const pendingCount = group.txs.filter((t) => !t.isPaid).length;

          return (
            <div key={group.key} className="fm-list-item">
              <div className={styles.groupHead}>
                <span className="fm-row-main">
                  <span className="fm-row-title">{group.displayName}</span>
                  <span className="fm-row-meta">
                    {formatCount(group.txs.length)}{" "}
                    {group.txs.length === 1 ? "fiado" : "fiados"} ·{" "}
                    {pendingCount > 0
                      ? `${formatCount(pendingCount)} ${pendingCount === 1 ? "pendente" : "pendentes"}`
                      : "todos pagos"}
                  </span>
                </span>
                <span className="fm-row-value">{formatCurrency(totalValue)}</span>
              </div>

              {isDone ? (
                <p className={styles.doneMsg}>
                  <FaCheck aria-hidden /> {action?.message}
                </p>
              ) : (
                <div className={styles.groupActions}>
                  <div className="fm-actions">
                    <button
                      type="button"
                      className="fm-btn fm-btn-primary"
                      onClick={() => handleCreateAndAssign(group)}
                      disabled={isLoading}
                    >
                      {isLoading
                        ? "Processando…"
                        : `Criar cliente "${group.displayName}"`}
                    </button>
                  </div>
                  {customers.length > 0 && (
                    <div className={styles.linkRow}>
                      <select
                        aria-label={`Vincular ${group.displayName} a um cliente existente`}
                        value={linkTarget[group.key] || ""}
                        onChange={(e) =>
                          setLinkTarget((prev) => ({ ...prev, [group.key]: e.target.value }))
                        }
                        disabled={isLoading}
                      >
                        <option value="">Vincular a cliente existente…</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="fm-btn fm-btn-secondary"
                        onClick={() => handleLinkExisting(group)}
                        disabled={!linkTarget[group.key] || isLoading}
                      >
                        Vincular
                      </button>
                    </div>
                  )}
                  {action?.status === "error" && (
                    <p className="fm-feedback fm-feedback-error" role="alert">
                      {action.message}
                    </p>
                  )}
                </div>
              )}

              <details className={styles.txPreview}>
                <summary className={styles.txPreviewSummary}>
                  Ver transações ({formatCount(group.txs.length)})
                </summary>
                <div className={styles.txPreviewList}>
                  {group.txs.map((t) => (
                    <div key={t.id} className={styles.txPreviewItem}>
                      <span className={t.isPaid ? styles.paidStatus : styles.pendingStatus}>
                        {t.isPaid ? <FaCheck aria-hidden /> : <FaHourglassHalf aria-hidden />}
                        {t.isPaid ? "Pago" : "Pendente"}
                      </span>
                      <span className={styles.txPreviewDate}>
                        {formatCivilDate(t.dateCivil)}
                      </span>
                      <span className={styles.txPreviewValue}>
                        {formatCurrency(t.valueCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          );
        })}
      </div>
    </div>
  );
};
