// src/presenters/components/sections/transaction/TransactionCard/index.tsx
// Linha de transação: a linha inteira é botão e abre o detalhe.
import React, { useState } from "react";
import { Transaction, PAYMENT_METHOD_LABELS } from "../../../../../domain/entities/Transaction";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { itemsCountLabel, itemsPreviewLabel } from "../../../../../utils/itemsPreview";
import { TransactionDetails } from "../TransactionDetails";
import { placeLabel, placeOfMethod } from "../../../../../domain/services/moneyPlaces";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./transactionCard.module.css";

interface TransactionCardProps {
  transaction: Transaction;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
}

function getTypeConfig(type: string) {
  switch (type) {
    case "sale":
      return { label: "Venda", pill: "fm-pill-green", sign: 1 };
    case "credit_sale":
      return { label: "Fiado", pill: "fm-pill-amber", sign: 1 };
    case "purchase":
      return { label: "Compra", pill: "fm-pill-neutral", sign: -1 };
    case "payment":
      return { label: "Pagamento", pill: "fm-pill-neutral", sign: -1 };
    case "aporte":
      return { label: "Aporte", pill: "fm-pill-accent", sign: 1 };
    case "service":
      return { label: "Serviço", pill: "fm-pill-purple", sign: 1 };
    case "credit_service":
      return { label: "Serviço fiado", pill: "fm-pill-amber", sign: 1 };
    default:
      return { label: "Transação", pill: "fm-pill-neutral", sign: 1 };
  }
}

const TransactionCard: React.FC<TransactionCardProps> = ({
  transaction,
  handleActiveView,
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const cfg = getTypeConfig(transaction.type);
  const isPending = transaction.isCredit && transaction.remainingCents > 0;

  // Prévia compacta: primeiro item + "e mais N itens". A lista completa
  // fica no detalhe, a um toque — a linha nunca vira uma parede de texto.
  const itemsPreview = transaction.items?.length
    ? itemsPreviewLabel(transaction.items)
    : "";

  const title = transaction.customerName
    ? transaction.customerName
    : transaction.description || itemsPreview || cfg.label;

  const metaParts: string[] = [PAYMENT_METHOD_LABELS[transaction.paymentMethod]];
  if (!transaction.isCredit && transaction.type !== "adjustment") {
    metaParts.push(placeLabel(placeOfMethod(transaction.paymentMethod)));
  }
  if (transaction.items?.length) {
    metaParts.push(itemsCountLabel(transaction.items.length));
  }
  if (transaction.customerName && itemsPreview) {
    metaParts.push(itemsPreview);
  }
  if (isPending && transaction.paidAmountCents > 0) {
    metaParts.push(`faltam ${formatCurrency(transaction.remainingCents)}`);
  }

  const amountClass =
    cfg.sign < 0
      ? styles.amountNegative
      : isPending
        ? styles.amountPending
        : styles.amountPositive;

  // No máximo 1 pill por linha: no fiado, a pill junta tipo e status.
  const pillLabel = transaction.isCredit
    ? isPending
      ? `${cfg.label} pendente`
      : `${cfg.label} pago`
    : cfg.label;
  const pillClass = transaction.isCredit
    ? isPending
      ? "fm-pill-amber"
      : "fm-pill-green"
    : cfg.pill;

  return (
    <>
      <button
        type="button"
        className="fm-row"
        onClick={() => setShowDetails(true)}
        aria-haspopup="dialog"
      >
        <span className="fm-row-main">
          <span className={styles.titleLine}>
            <span className="fm-row-title">{title}</span>
            <span className={`fm-pill ${pillClass}`}>{pillLabel}</span>
          </span>
          <span className="fm-row-meta">{metaParts.join(" · ")}</span>
        </span>
        <span className="fm-row-side">
          <span className={`fm-row-value ${amountClass}`}>
            {cfg.sign < 0 ? `− ${formatCurrency(transaction.valueCents)}` : formatCurrency(transaction.valueCents)}
          </span>
          {transaction.discountCents && transaction.discountCents > 0 ? (
            <span className="fm-row-subvalue">
              − {formatCurrency(transaction.discountCents)} desc.
            </span>
          ) : null}
          {transaction.type === "credit_sale" && transaction.markupApplied ? (
            <span className="fm-row-subvalue">+10% fiado</span>
          ) : null}
        </span>
      </button>

      {showDetails && (
        <TransactionDetails
          transaction={transaction}
          handleActiveView={handleActiveView}
          onClose={() => setShowDetails(false)}
        />
      )}
    </>
  );
};

export default TransactionCard;
