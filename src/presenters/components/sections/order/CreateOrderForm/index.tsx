import React, { useMemo, useState } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import { CorrectionReasonField } from "../../closing/CorrectionReason";
import { Customer } from "../../../../../domain/entities/Customer";
import type { GraphicOrder, OrderItem } from "../../../../../domain/entities/GraphicOrder";
import type { OrderPayment } from "../../../../../domain/entities/OrderPayment";
import type { ReceiptPaymentMethod } from "../../../../../domain/entities/CreditPayment";
import { PAYMENT_METHOD_LABELS } from "../../../../../domain/entities/Transaction";
import { addDaysCivil, todayCivilDate } from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import styles from "./createOrderForm.module.css";

interface ItemRow {
  description: string;
  quantity: string;
  unitPrice: string;
}

export interface OrderFormPrefill {
  customerId?: string;
  customerName?: string;
  title: string;
  items: OrderItem[];
  totalCents: number;
  costCents?: number;
  notes?: string;
}

interface CreateOrderFormProps {
  /** Pedido em edição (undefined = novo pedido ou repetição). */
  editing?: GraphicOrder;
  prefill?: OrderFormPrefill;
  onClose: () => void;
  onSaved: (result: { order: GraphicOrder; payment?: OrderPayment }) => void;
}

const RECEIPT_METHODS: ReceiptPaymentMethod[] = ["pix", "dinheiro", "cartao", "outro"];

function itemsToRows(items: OrderItem[]): ItemRow[] {
  if (items.length === 0) return [{ description: "", quantity: "1", unitPrice: "" }];
  return items.map((item) => ({
    description: item.description,
    quantity: String(item.quantity),
    unitPrice: moneyCentsToInput(item.unitPriceCents),
  }));
}

export const CreateOrderForm: React.FC<CreateOrderFormProps> = ({
  editing,
  prefill,
  onClose,
  onSaved,
}) => {
  const { customers, createCustomer } = useCustomer();
  const { createOrder, updateOrder } = useOrders();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();
  const today = todayCivilDate();

  const initial = editing ?? prefill;
  const [customerId, setCustomerId] = useState(
    editing?.customerId ?? prefill?.customerId ?? ""
  );
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [rows, setRows] = useState<ItemRow[]>(() =>
    itemsToRows(editing?.items ?? prefill?.items ?? [])
  );
  const [totalInput, setTotalInput] = useState(
    initial ? moneyCentsToInput(initial.totalCents) : ""
  );
  const [totalTouched, setTotalTouched] = useState(false);
  const [costInput, setCostInput] = useState(
    initial?.costCents !== undefined ? moneyCentsToInput(initial.costCents) : ""
  );
  const [deliveryDate, setDeliveryDate] = useState(
    editing?.deliveryDateCivil ?? addDaysCivil(today, 7)
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [withDeposit, setWithDeposit] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositDate, setDepositDate] = useState(today);
  const [depositMethod, setDepositMethod] = useState<ReceiptPaymentMethod>("pix");
  const [depositCorrectionReason, setDepositCorrectionReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const itemsTotalCents = useMemo(() => {
    let sum = 0;
    for (const row of rows) {
      const qty = Number(row.quantity);
      const price = tryParseMoneyToCents(row.unitPrice);
      if (Number.isSafeInteger(qty) && qty > 0 && price !== null) {
        sum += qty * price;
      }
    }
    return sum;
  }, [rows]);

  const effectiveTotalInput = totalTouched
    ? totalInput
    : itemsTotalCents > 0
      ? moneyCentsToInput(itemsTotalCents)
      : totalInput;

  const updateRow = (index: number, patch: Partial<ItemRow>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const parseItems = (): OrderItem[] => {
    const items: OrderItem[] = [];
    for (const row of rows) {
      if (!row.description.trim() && !row.unitPrice.trim()) continue;
      const quantity = Number(row.quantity);
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error("Confira a quantidade dos itens do pedido.");
      }
      items.push({
        description: row.description.trim(),
        quantity,
        unitPriceCents: parseMoneyToCents(row.unitPrice),
      });
    }
    return items;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      let selectedCustomerId = customerId;
      let customerName =
        customers.find((c) => c.id === customerId)?.name ?? "";
      if (showNewCustomer) {
        const customer = new Customer({
          name: newCustomerName.trim(),
          phone: newCustomerPhone.trim() || undefined,
        });
        selectedCustomerId = await createCustomer(customer);
        customerName = customer.name;
      }
      if (!selectedCustomerId || !customerName) {
        throw new Error("Escolha o cliente do pedido (ou cadastre um novo).");
      }
      const items = parseItems();
      const totalCents = parseMoneyToCents(effectiveTotalInput);
      const costCents = costInput.trim() ? parseMoneyToCents(costInput) : undefined;

      if (editing) {
        const updated = await updateOrder(editing.id!, {
          title: title.trim(),
          items,
          totalCents,
          costCents,
          deliveryDate,
          notes: notes.trim() || undefined,
        });
        onSaved({ order: updated });
        return;
      }

      const depositLocked = withDeposit && isLocked(depositDate);
      if (depositLocked && depositCorrectionReason.trim().length < 3) {
        throw new Error(
          "O sinal é de um dia fechado: escreva o motivo da correção para criar o pedido com sinal."
        );
      }
      const result = await createOrder({
        order: {
          customerId: selectedCustomerId,
          customerName,
          title: title.trim(),
          items,
          totalCents,
          costCents,
          deliveryDate,
          notes: notes.trim() || undefined,
        },
        deposit: withDeposit
          ? {
              amountCents: parseMoneyToCents(depositAmount),
              dateCivil: depositDate,
              paymentMethod: depositMethod,
              correction: depositLocked
                ? { reason: depositCorrectionReason.trim() }
                : undefined,
            }
          : undefined,
      });
      if (depositLocked) await fetchClosings();
      onSaved(result);
    } catch (err) {
      setFeedback(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} aria-label={editing ? "Editar pedido" : "Novo pedido"}>
      <div className={styles.formHeader}>
        <h2 className={styles.formTitle}>
          {editing ? "Editar pedido" : prefill ? "Repetir pedido" : "Novo pedido da gráfica"}
        </h2>
        <button type="button" className={styles.btnGhost} onClick={onClose}>
          Fechar
        </button>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="order-customer">
          Cliente
        </label>
        {!showNewCustomer ? (
          <div className={styles.customerRow}>
            <select
              id="order-customer"
              className={styles.input}
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              disabled={!!editing}
            >
              <option value="">Escolha o cliente…</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
            {!editing && (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setShowNewCustomer(true)}
              >
                Novo cliente
              </button>
            )}
          </div>
        ) : (
          <div className={styles.newCustomer}>
            <input
              className={styles.input}
              placeholder="Nome do cliente"
              aria-label="Nome do novo cliente"
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
            />
            <input
              className={styles.input}
              placeholder="WhatsApp (ex.: 85 99999-0001)"
              aria-label="Telefone do novo cliente"
              inputMode="tel"
              value={newCustomerPhone}
              onChange={(e) => setNewCustomerPhone(e.target.value)}
            />
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setShowNewCustomer(false)}
            >
              Escolher cliente cadastrado
            </button>
          </div>
        )}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="order-title">
          Descrição do pedido
        </label>
        <input
          id="order-title"
          className={styles.input}
          placeholder="Ex.: 20 copos personalizados — aniversário"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
        />
      </div>

      <fieldset className={styles.itemsFieldset}>
        <legend className={styles.label}>Itens (opcional)</legend>
        {rows.map((row, index) => (
          <div key={index} className={styles.itemRow}>
            <input
              className={styles.input}
              placeholder="Item (ex.: copo personalizado)"
              aria-label={`Descrição do item ${index + 1}`}
              value={row.description}
              onChange={(e) => updateRow(index, { description: e.target.value })}
            />
            <input
              className={styles.inputQty}
              placeholder="Qtd"
              aria-label={`Quantidade do item ${index + 1}`}
              inputMode="numeric"
              value={row.quantity}
              onChange={(e) => updateRow(index, { quantity: e.target.value })}
            />
            <input
              className={styles.inputPrice}
              placeholder="Preço un. (R$)"
              aria-label={`Preço unitário do item ${index + 1}`}
              inputMode="decimal"
              value={row.unitPrice}
              onChange={(e) => updateRow(index, { unitPrice: e.target.value })}
            />
            <button
              type="button"
              className={styles.btnGhostDanger}
              aria-label={`Remover item ${index + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
            >
              Remover
            </button>
          </div>
        ))}
        <button
          type="button"
          className={styles.btnSecondary}
          onClick={() =>
            setRows((prev) => [...prev, { description: "", quantity: "1", unitPrice: "" }])
          }
        >
          Adicionar item
        </button>
        {itemsTotalCents > 0 && (
          <p className={styles.hint}>Soma dos itens: {formatCurrency(itemsTotalCents)}</p>
        )}
      </fieldset>

      <div className={styles.grid2}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="order-total">
            Valor total (R$)
          </label>
          <input
            id="order-total"
            className={styles.input}
            inputMode="decimal"
            value={effectiveTotalInput}
            onChange={(e) => {
              setTotalTouched(true);
              setTotalInput(e.target.value);
            }}
            required
          />
          {editing && editing.paidAmountCents > 0 && (
            <p className={styles.hint}>
              Já recebido: {formatCurrency(editing.paidAmountCents)}. O total não
              pode ficar abaixo disso.
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="order-delivery">
            Entregar até
          </label>
          <input
            id="order-delivery"
            className={styles.input}
            type="date"
            value={deliveryDate}
            onChange={(e) => setDeliveryDate(e.target.value)}
            required
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="order-cost">
            Custo do material (R$, opcional)
          </label>
          <input
            id="order-cost"
            className={styles.input}
            inputMode="decimal"
            placeholder="Para o lucro sair certo"
            value={costInput}
            onChange={(e) => setCostInput(e.target.value)}
          />
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="order-notes">
          Observações (arte, cores, texto…)
        </label>
        <textarea
          id="order-notes"
          className={styles.textarea}
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
        />
      </div>

      {!editing && (
        <fieldset className={styles.depositFieldset}>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={withDeposit}
              onChange={(e) => setWithDeposit(e.target.checked)}
            />
            <span>Receber sinal agora (libera a produção)</span>
          </label>
          {withDeposit && (
            <div className={styles.grid2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="order-deposit-amount">
                  Valor do sinal (R$)
                </label>
                <input
                  id="order-deposit-amount"
                  className={styles.input}
                  inputMode="decimal"
                  placeholder="Valor livre, ex.: metade do total"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="order-deposit-date">
                  Data do recebimento
                </label>
                <input
                  id="order-deposit-date"
                  className={styles.input}
                  type="date"
                  value={depositDate}
                  max={today}
                  onChange={(e) => setDepositDate(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="order-deposit-method">
                  Recebido via
                </label>
                <select
                  id="order-deposit-method"
                  className={styles.input}
                  value={depositMethod}
                  onChange={(e) => setDepositMethod(e.target.value as ReceiptPaymentMethod)}
                >
                  {RECEIPT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {PAYMENT_METHOD_LABELS[method]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {withDeposit && isLocked(depositDate) && (
            <CorrectionReasonField
              lockedDateCivil={depositDate}
              closingDateCivil={lockingClosing(depositDate)?.dateCivil}
              value={depositCorrectionReason}
              onChange={setDepositCorrectionReason}
              id="order-deposit-correction"
            />
          )}
          {!withDeposit && (
            <p className={styles.hint}>
              Sem sinal, o pedido fica aguardando e a produção só começa depois
              que o sinal for registrado.
            </p>
          )}
        </fieldset>
      )}

      {feedback && (
        <p className={styles.feedbackError} role="status">
          {feedback}
        </p>
      )}

      <div className={styles.actions}>
        <button type="submit" className={styles.btnPrimary} disabled={saving}>
          {saving
            ? "Salvando…"
            : editing
              ? "Salvar alterações"
              : "Criar pedido"}
        </button>
        <button type="button" className={styles.btnGhost} onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
};
