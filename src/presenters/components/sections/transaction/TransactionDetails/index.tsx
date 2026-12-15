// src/presenters/components/sections/transaction/TransactionDetails/index.tsx
import React, { useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  Transaction,
  PAYMENT_METHOD_LABELS,
} from "../../../../../domain/entities/Transaction";
import { formatCivilDate } from "../../../../../domain/civilDate";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import {
  CorrectionReasonModal,
  type CorrectionModalRequest,
} from "../../closing/CorrectionReason";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import {
  buildReceiptText,
  saleReceiptData,
} from "../../../../../domain/services/receipt";
import { buildWhatsAppUrl, normalizeBrazilianPhone } from "../../../../../domain/services/whatsapp";
import { shareReceiptImage } from "../../../../../infrastructure/receipt/receiptImage";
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
  const { deleteTransaction } = useTransaction();
  const { isLocked, fetchClosings } = useClosing();
  const { customers } = useCustomer();
  const { settings } = useSettings();
  const [loading, setLoading] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [correctionModal, setCorrectionModal] =
    useState<CorrectionModalRequest | null>(null);
  const cfg = getTypeConfig(transaction.type);

  const fmtDate = (civil?: string) => formatCivilDate(civil);

  const handleDelete = async () => {
    if (isLocked(transaction.dateCivil)) {
      setCorrectionModal({
        title: "Excluir lançamento de dia fechado",
        description: `O dia ${formatCivilDate(transaction.dateCivil)} está fechado. Excluir esta transação é uma correção: ela fica registrada no fechamento e os totais são recalculados.`,
        confirmLabel: "Excluir com correção",
        onConfirm: async (reason) => {
          await deleteTransaction(transaction, { reason });
          await fetchClosings();
          onClose();
        },
      });
      return;
    }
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

  const handleReceiptImage = async () => {
    setReceiptBusy(true);
    try {
      await shareReceiptImage(saleReceiptData(transaction, settings.shopName));
    } catch (e) {
      alert(`Erro: ${errorMessage(e)}`);
    } finally {
      setReceiptBusy(false);
    }
  };

  const isPending = transaction.isCredit && transaction.remainingCents > 0;
  const showReceipt =
    (transaction.type === "sale" || transaction.type === "service") ||
    (transaction.isCredit && transaction.paidAmountCents > 0);
  const customerPhone = normalizeBrazilianPhone(
    customers.find(
      (c) =>
        (transaction.customerId && c.id === transaction.customerId) ||
        c.name === transaction.customerName
    )?.phone
  );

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
                {isPending
                  ? transaction.paidAmountCents > 0
                    ? "⏳ Parcial"
                    : "⏳ Pendente"
                  : "✓ Pago"}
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
          {transaction.isCredit && transaction.markupCents > 0 && (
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
            {transaction.isCredit && (
              <>
                <div className={styles.row}>
                  <span className={styles.rowKey}>Vencimento</span>
                  <span className={styles.rowVal}>
                    {fmtDate(transaction.dueDateCivil)}
                  </span>
                </div>
                <div className={styles.row}>
                  <span className={styles.rowKey}>Já recebido</span>
                  <span className={styles.rowVal}>
                    {formatCurrency(transaction.paidAmountCents)}
                  </span>
                </div>
                <div className={styles.row}>
                  <span className={styles.rowKey}>Restante</span>
                  <span className={styles.rowVal}>
                    {formatCurrency(transaction.remainingCents)}
                  </span>
                </div>
                {transaction.lastPaymentAtCivil && (
                  <div className={styles.row}>
                    <span className={styles.rowKey}>Último pagamento</span>
                    <span className={styles.rowVal}>
                      {fmtDate(transaction.lastPaymentAtCivil)}
                    </span>
                  </div>
                )}
              </>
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
            <button
              className={styles.btnPay}
              onClick={() => {
                onClose();
                handleActiveView("credit-sales");
              }}
            >
              Registrar pagamento nos Fiados
            </button>
          )}
          {showReceipt && (
            <>
              <button
                className={styles.btnEdit}
                onClick={handleReceiptImage}
                disabled={receiptBusy}
              >
                {receiptBusy ? "Gerando recibo…" : "Recibo em imagem"}
              </button>
              {customerPhone && (
                <a
                  className={styles.btnEdit}
                  href={buildWhatsAppUrl(
                    customerPhone,
                    buildReceiptText(saleReceiptData(transaction, settings.shopName))
                  )}
                  target="_blank"
                  rel="noreferrer"
                >
                  Recibo no WhatsApp
                </a>
              )}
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
      {correctionModal && (
        <CorrectionReasonModal
          request={correctionModal}
          onClose={() => setCorrectionModal(null)}
        />
      )}
    </div>
  );
};
