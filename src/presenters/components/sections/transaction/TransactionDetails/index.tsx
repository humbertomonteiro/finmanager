// src/presenters/components/sections/transaction/TransactionDetails/index.tsx
import React, { useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  Transaction,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from "../../../../../domain/entities/Transaction";
import { formatCivilDate } from "../../../../../domain/civilDate";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./transactionDetails.module.css";
import { IoClose } from "react-icons/io5";
import { MdEdit, MdDelete } from "react-icons/md";

interface TransactionDetailsProps {
  transaction: Transaction;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onClose: () => void;
}

function getTypeConfig(type: string) {
  const map: Record<string, { label: string; variant: string }> = {
    sale: { label: "Venda", variant: "sale" },
    credit_sale: { label: "Fiado", variant: "credit" },
    credit_service: { label: "Serviço Fiado", variant: "credit" },
    purchase: { label: "Compra", variant: "purchase" },
    payment: { label: "Pagamento", variant: "payment" },
    aporte: { label: "Aporte", variant: "aporte" },
    service: { label: "Serviço", variant: "service" },
  };
  return map[type] ?? { label: type, variant: "default" };
}

export const TransactionDetails: React.FC<TransactionDetailsProps> = ({
  transaction,
  handleActiveView,
  onClose,
}) => {
  const { deleteTransaction, markAsPaid } = useTransaction();
  const [loading, setLoading] = useState(false);
  const [receiptMethod, setReceiptMethod] = useState<PaymentMethod>("pix");
  const cfg = getTypeConfig(transaction.type);

  const fmtDate = (civil?: string) => formatCivilDate(civil);

  const handleDelete = async () => {
    if (
      !confirm(
        "Tem certeza que deseja excluir esta transação? Esta ação não pode ser desfeita."
      )
    )
      return;
    setLoading(true);
    try {
      await deleteTransaction(transaction);
      onClose();
    } catch (e) {
      alert(`Erro: ${errorMessage(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkPaid = async () => {
    if (!confirm(`Confirmar recebimento de ${transaction.customerName}?`))
      return;
    setLoading(true);
    try {
      await markAsPaid(transaction.id!, receiptMethod);
      onClose();
    } catch (e) {
      alert(`Erro: ${errorMessage(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const isPending =
    (transaction.type === "credit_sale" && !transaction.isPaid) ||
    (transaction.type === "credit_service" && !transaction.isPaid);

  return (
    <div
      className={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modal}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={`${styles.typeBadge} ${styles[cfg.variant]}`}>
              {cfg.label}
            </div>
            {(transaction.type === "credit_sale" ||
              transaction.type === "credit_service") && (
              <span
                className={`${styles.statusBadge} ${
                  isPending ? styles.statusPending : styles.statusPaid
                }`}
              >
                {isPending ? "⏳ Pendente" : "✓ Pago"}
              </span>
            )}
          </div>
          <button
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Fechar"
          >
            <IoClose />
          </button>
        </div>

        {/* Amount hero */}
        <div className={styles.amountHero}>
          <div
            className={`${styles.amountValue} ${
              isPending ? styles.amountPending : ""
            }`}
          >
            {formatCurrency(transaction.valueCents)}
          </div>
          {(transaction.discountCents ?? 0) > 0 && (
            <div className={styles.amountDiscount}>
              Desconto de {formatCurrency(transaction.discountCents || 0)} aplicado
            </div>
          )}
          {transaction.type === "credit_sale" && transaction.markupCents > 0 && (
            <div className={styles.amountDiscount}>
              Base {formatCurrency(transaction.baseValueCents)} + acréscimo de fiado{" "}
              {formatCurrency(transaction.markupCents)}
            </div>
          )}
        </div>

        {/* Details */}
        <div className={styles.body}>
          {transaction.customerName && (
            <div className={styles.customerRow}>
              <div className={styles.customerAvatar}>
                {transaction.customerName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className={styles.customerName}>
                  {transaction.customerName}
                </div>
                <div className={styles.customerLabel}>
                  Cliente — venda fiado
                </div>
              </div>
            </div>
          )}

          <div className={styles.rows}>
            <div className={styles.row}>
              <span className={styles.rowKey}>Data</span>
              <span className={styles.rowVal}>{fmtDate(transaction.dateCivil)}</span>
            </div>
            <div className={styles.row}>
              <span className={styles.rowKey}>Forma de pagamento</span>
              <span className={styles.rowVal}>
                {PAYMENT_METHOD_LABELS[transaction.paymentMethod]}
              </span>
            </div>
            {transaction.serviceCostCents !== undefined && (
              <div className={styles.row}>
                <span className={styles.rowKey}>Custo do serviço</span>
                <span className={styles.rowVal}>
                  {formatCurrency(transaction.serviceCostCents)}
                </span>
              </div>
            )}
            {transaction.description && (
              <div className={styles.row}>
                <span className={styles.rowKey}>Descrição</span>
                <span className={styles.rowVal}>{transaction.description}</span>
              </div>
            )}
            {transaction.isPaid && transaction.paidAtCivil && (
              <div className={styles.row}>
                <span className={styles.rowKey}>Pago em</span>
                <span className={styles.rowVal}>
                  {fmtDate(transaction.paidAtCivil)}
                </span>
              </div>
            )}
          </div>

          {/* Items */}
          {transaction.items && transaction.items.length > 0 && (
            <div className={styles.itemsSection}>
              <div className={styles.itemsTitle}>
                {transaction.items.length}{" "}
                {transaction.items.length === 1 ? "item" : "itens"}
              </div>
              <div className={styles.itemsList}>
                {transaction.items.map((item, i) => (
                  <div key={i} className={styles.itemRow}>
                    <div className={styles.itemInfo}>
                      <span className={styles.itemName}>{item.name}</span>
                      <span className={styles.itemQty}>× {item.quantity}</span>
                    </div>
                    <span className={styles.itemTotal}>
                      {formatCurrency(item.unitPriceCents * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className={styles.footer}>
          {isPending && (
            <>
              <select
                className={styles.btnPay}
                value={receiptMethod}
                onChange={(e) => setReceiptMethod(e.target.value as PaymentMethod)}
                aria-label="Forma de recebimento"
                disabled={loading}
              >
                <option value="pix">Receber via Pix</option>
                <option value="dinheiro">Receber em dinheiro</option>
                <option value="cartao">Receber no cartão</option>
                <option value="outro">Receber de outra forma</option>
              </select>
              <button
                className={styles.btnPay}
                onClick={handleMarkPaid}
                disabled={loading}
              >
                ✓ Confirmar recebimento
              </button>
            </>
          )}
          <button
            className={styles.btnEdit}
            onClick={() => {
              onClose();
              handleActiveView("new-transaction", transaction);
            }}
          >
            <MdEdit /> Editar
          </button>
          <button
            className={styles.btnDelete}
            onClick={handleDelete}
            disabled={loading}
          >
            <MdDelete /> {loading ? "…" : "Excluir"}
          </button>
        </div>
      </div>
    </div>
  );
};
