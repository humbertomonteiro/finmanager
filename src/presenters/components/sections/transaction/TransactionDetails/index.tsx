// src/presenters/components/sections/transaction/TransactionDetails/index.tsx
// Detalhe da transação: modal no desktop, folha inferior no celular,
// com ações sempre visíveis no rodapé.
import React, { useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import {
  Transaction,
  PAYMENT_METHOD_LABELS,
} from "../../../../../domain/entities/Transaction";
import { formatCivilDate } from "../../../../../domain/civilDate";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { itemsCountLabel, itemsPreviewLabel } from "../../../../../utils/itemsPreview";
import { CollapsibleItemsList } from "../../../shared/CollapsibleItemsList";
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
  const map: Record<string, { label: string; pill: string }> = {
    sale: { label: "Venda", pill: "fm-pill-green" },
    credit_sale: { label: "Fiado", pill: "fm-pill-amber" },
    credit_service: { label: "Serviço Fiado", pill: "fm-pill-amber" },
    purchase: { label: "Compra", pill: "fm-pill-neutral" },
    payment: { label: "Pagamento", pill: "fm-pill-neutral" },
    aporte: { label: "Aporte", pill: "fm-pill-accent" },
    service: { label: "Serviço", pill: "fm-pill-purple" },
  };
  return map[type] ?? { label: type, pill: "fm-pill-neutral" };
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

  // Sem descrição própria, o topo mostra a prévia compacta dos itens;
  // a lista completa fica na seção Itens, logo abaixo.
  const description =
    transaction.description?.trim() ||
    (transaction.items.length > 0
      ? itemsPreviewLabel(transaction.items)
      : cfg.label);

  return (
    <div
      className={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${styles.modal} sheetUp`} role="dialog" aria-modal="true" aria-label="Detalhes da transação">
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={`fm-pill fm-pill-lg ${cfg.pill}`}>{cfg.label}</span>
            {transaction.isCredit && (
              <span
                className={`fm-pill fm-pill-lg ${isPending ? "fm-pill-amber" : "fm-pill-green"}`}
              >
                {isPending
                  ? transaction.paidAmountCents > 0
                    ? "Parcial"
                    : "Pendente"
                  : "Pago"}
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

        <div className={styles.body}>
          {/* Descrição em largura total, no topo do detalhe */}
          <div className={styles.description}>{description}</div>

          {/* Valor em destaque */}
          <div className={styles.amountHero}>
            <div
              className={`${styles.amountValue} ${isPending ? styles.amountPending : ""}`}
            >
              {formatCurrency(transaction.valueCents)}
            </div>
            {(transaction.discountCents ?? 0) > 0 && (
              <div className={styles.amountNote}>
                Desconto de {formatCurrency(transaction.discountCents || 0)} aplicado
              </div>
            )}
            {transaction.isCredit && transaction.markupCents > 0 && (
              <div className={styles.amountNote}>
                Base {formatCurrency(transaction.baseValueCents)} + acréscimo de fiado{" "}
                {formatCurrency(transaction.markupCents)}
              </div>
            )}
          </div>

          {transaction.customerName && (
            <div className={styles.customerRow}>
              <div className={styles.customerAvatar}>
                {transaction.customerName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className={styles.customerName}>{transaction.customerName}</div>
                <div className={styles.customerLabel}>Cliente</div>
              </div>
            </div>
          )}

          <div className="fm-pairs">
            <div>
              <div className="fm-pair-label">Data</div>
              <div className="fm-pair-value">{formatCivilDate(transaction.dateCivil)}</div>
            </div>
            <div>
              <div className="fm-pair-label">Forma de pagamento</div>
              <div className="fm-pair-value">
                {PAYMENT_METHOD_LABELS[transaction.paymentMethod]}
              </div>
            </div>
            {transaction.serviceCostCents !== undefined && (
              <div>
                <div className="fm-pair-label">Custo do serviço</div>
                <div className="fm-pair-value">
                  {formatCurrency(transaction.serviceCostCents)}
                </div>
              </div>
            )}
            {transaction.isCredit && (
              <>
                <div>
                  <div className="fm-pair-label">Vencimento</div>
                  <div className="fm-pair-value">
                    {formatCivilDate(transaction.dueDateCivil)}
                  </div>
                </div>
                <div>
                  <div className="fm-pair-label">Já recebido</div>
                  <div className="fm-pair-value">
                    {formatCurrency(transaction.paidAmountCents)}
                  </div>
                </div>
                <div>
                  <div className="fm-pair-label">Restante</div>
                  <div className="fm-pair-value">
                    {formatCurrency(transaction.remainingCents)}
                  </div>
                </div>
                {transaction.lastPaymentAtCivil && (
                  <div>
                    <div className="fm-pair-label">Último pagamento</div>
                    <div className="fm-pair-value">
                      {formatCivilDate(transaction.lastPaymentAtCivil)}
                    </div>
                  </div>
                )}
              </>
            )}
            {transaction.isPaid && transaction.paidAtCivil && (
              <div>
                <div className="fm-pair-label">Pago em</div>
                <div className="fm-pair-value">
                  {formatCivilDate(transaction.paidAtCivil)}
                </div>
              </div>
            )}
          </div>

          {/* Itens: lista longa começa recolhida (5 visíveis) e expande no toque */}
          {transaction.items && transaction.items.length > 0 && (
            <div className={styles.itemsSection}>
              <div className={styles.itemsTitle}>
                {itemsCountLabel(transaction.items.length)}
              </div>
              <CollapsibleItemsList
                rows={transaction.items.map((item) => ({
                  label: `${item.name} × ${item.quantity}`,
                  subtotalCents: item.unitPriceCents * item.quantity,
                }))}
              />
            </div>
          )}
        </div>

        {/* Ações sempre visíveis */}
        <div className={styles.footer}>
          {isPending && (
            <button
              className="fm-btn fm-btn-primary"
              onClick={() => {
                onClose();
                handleActiveView("credit-sales");
              }}
            >
              Receber nos Fiados
            </button>
          )}
          {showReceipt && (
            <>
              <button
                className="fm-btn fm-btn-secondary"
                onClick={handleReceiptImage}
                disabled={receiptBusy}
              >
                {receiptBusy ? "Gerando recibo…" : "Recibo em imagem"}
              </button>
              {customerPhone && (
                <a
                  className="fm-btn fm-btn-whats-outline"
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
            className="fm-btn fm-btn-secondary"
            onClick={() => {
              onClose();
              handleActiveView("new-transaction", transaction);
            }}
          >
            <MdEdit /> Editar
          </button>
          <button
            className="fm-btn fm-btn-danger-text"
            onClick={handleDelete}
            disabled={loading}
          >
            <MdDelete /> {loading ? "Excluindo…" : "Excluir"}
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
