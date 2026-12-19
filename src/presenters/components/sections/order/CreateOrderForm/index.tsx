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
import type { MoneyPlace } from "../../../../../domain/entities/MoneyTransfer";
import { paymentSuggestionForText } from "../../../../../domain/services/organizePlaces";
import { addDaysCivil, todayCivilDate } from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { CustomerSearchInput } from "../../customer/CustomerSearchInput";
import { PricingAssistant } from "../../pricing/PricingAssistant";
import { useSettings } from "../../../../contexts/SettingsContext";
import { laborCostCents } from "../../../../../domain/services/pricing";
import { DateField } from "../../../shared/DateField";
import { PaymentPlaceField } from "../../../shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../../../shared/PaymentPlaceField/paymentSelection";
import { rankRecentCustomerIds } from "../../../../../domain/services/customerSearch";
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
  /** Título quando há prefill (padrão: "Repetir pedido"). */
  prefillTitle?: string;
  /** Embutido no painel de novo registro ('+'): sem cabeçalho próprio. */
  embedded?: boolean;
  onClose: () => void;
  onSaved: (result: { order: GraphicOrder; payment?: OrderPayment }) => void;
}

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
  prefillTitle,
  embedded = false,
  onClose,
  onSaved,
}) => {
  const { customers, createCustomer } = useCustomer();
  const { orders, createOrder, updateOrder } = useOrders();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();
  const today = todayCivilDate();

  const initial = editing ?? prefill;
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    () => {
      const id = editing?.customerId ?? prefill?.customerId;
      return id ? (customers.find((c) => c.id === id) ?? null) : null;
    }
  );

  // O cliente em edição/repetição pode chegar depois da primeira renderização
  // (listener de clientes); sincroniza a seleção inicial quando ele aparece.
  const initialCustomerId = editing?.customerId ?? prefill?.customerId;
  React.useEffect(() => {
    if (initialCustomerId && !selectedCustomer) {
      const found = customers.find((c) => c.id === initialCustomerId);
      if (found) setSelectedCustomer(found);
    }
  }, [customers, initialCustomerId, selectedCustomer]);

  const recentCustomerIds = useMemo(
    () =>
      rankRecentCustomerIds(
        orders.map((order) => ({
          customerId: order.customerId,
          dateKey: order.createdCivil,
        }))
      ),
    [orders]
  );

  const handleCreateCustomer = async (
    name: string,
    phone?: string
  ): Promise<Customer> => {
    const customer = new Customer({ name, phone });
    const id = await createCustomer(customer);
    return new Customer({ ...customer.toDTO(), id });
  };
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
  const [laborHours, setLaborHours] = useState("");
  const [laborMinutesInput, setLaborMinutesInput] = useState("");
  const [deliveryDate, setDeliveryDate] = useState(
    editing?.deliveryDateCivil ?? addDaysCivil(today, 7)
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [withDeposit, setWithDeposit] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositDate, setDepositDate] = useState(today);
  const [depositMethod, setDepositMethod] = useState<PaymentSelectionMethod>("");
  const [depositMoneyPlace, setDepositMoneyPlace] = useState<MoneyPlace | "">("");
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
      const selectedCustomerId = selectedCustomer?.id ?? "";
      const customerName = selectedCustomer?.name ?? "";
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
      if (withDeposit) {
        const placeError = paymentSelectionError(depositMethod, depositMoneyPlace);
        if (placeError) throw new Error(placeError);
      }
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
              paymentMethod: depositMethod as ReceiptPaymentMethod,
              moneyPlace: moneyPlaceForSelection(depositMethod, depositMoneyPlace),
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
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      aria-label={editing ? "Editar pedido" : "Novo pedido"}
    >
      <div className={styles.body}>
        {!embedded && (
          <div className={styles.formHeader}>
            <h2 className={styles.formTitle}>
              {editing
                ? "Editar pedido"
                : prefill
                  ? (prefillTitle ?? "Repetir pedido")
                  : "Novo pedido da gráfica"}
            </h2>
            <button type="button" className="fm-btn fm-btn-ghost" onClick={onClose}>
              Fechar
            </button>
          </div>
        )}

        <div>
          <span className="fm-field-label">Cliente</span>
          <CustomerSearchInput
            customers={customers}
            selectedCustomer={selectedCustomer}
            onCustomerSelect={setSelectedCustomer}
            onCreateCustomer={editing ? undefined : handleCreateCustomer}
            recentIds={recentCustomerIds}
            disabled={!!editing}
            placeholder="Buscar por nome ou telefone..."
          />
          {editing && (
            <p className="fm-hint">O cliente do pedido não muda na edição.</p>
          )}
        </div>

        <div>
          <label className="fm-field-label" htmlFor="order-title">
            Descrição do pedido
          </label>
          <input
            id="order-title"
            placeholder="Ex.: 20 copos personalizados — aniversário"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
          />
        </div>

        <fieldset className={styles.itemsFieldset}>
          <legend className="fm-field-label">Itens (opcional)</legend>
          {rows.map((row, index) => (
            <div key={index} className={styles.itemRow}>
              <input
                className={styles.itemDescription}
                placeholder="Item (ex.: copo personalizado)"
                aria-label={`Descrição do item ${index + 1}`}
                value={row.description}
                onChange={(e) => updateRow(index, { description: e.target.value })}
              />
              <input
                className={styles.itemQty}
                placeholder="Qtd"
                aria-label={`Quantidade do item ${index + 1}`}
                inputMode="numeric"
                value={row.quantity}
                onChange={(e) => updateRow(index, { quantity: e.target.value })}
              />
              <input
                className={styles.itemPrice}
                placeholder="Preço un. (R$)"
                aria-label={`Preço unitário do item ${index + 1}`}
                inputMode="decimal"
                value={row.unitPrice}
                onChange={(e) => updateRow(index, { unitPrice: e.target.value })}
              />
              <button
                type="button"
                className="fm-btn fm-btn-danger-text fm-btn-sm"
                aria-label={`Remover item ${index + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
              >
                Remover
              </button>
            </div>
          ))}
          <div className="fm-actions">
            <button
              type="button"
              className="fm-btn fm-btn-secondary"
              onClick={() =>
                setRows((prev) => [...prev, { description: "", quantity: "1", unitPrice: "" }])
              }
            >
              Adicionar item
            </button>
          </div>
          {itemsTotalCents > 0 && (
            <p className="fm-hint">
              Soma dos itens: {formatCurrency(itemsTotalCents)}
            </p>
          )}
        </fieldset>

        <div className={styles.grid2}>
          <div>
            <label className="fm-field-label" htmlFor="order-total">
              Valor total (R$)
            </label>
            <input
              id="order-total"
              inputMode="decimal"
              value={effectiveTotalInput}
              onChange={(e) => {
                setTotalTouched(true);
                setTotalInput(e.target.value);
              }}
              required
            />
            {editing && editing.paidAmountCents > 0 && (
              <p className="fm-hint">
                Já recebido: {formatCurrency(editing.paidAmountCents)}. O total
                não pode ficar abaixo disso.
              </p>
            )}
          </div>
          <div>
            <label className="fm-field-label" htmlFor="order-delivery">
              Entregar até
            </label>
            <DateField
              id="order-delivery"
              value={deliveryDate}
              onChange={setDeliveryDate}
              required
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="order-cost">
              Custo do material (R$, opcional)
            </label>
            <input
              id="order-cost"
              inputMode="decimal"
              placeholder="Para o lucro sair certo"
              value={costInput}
              onChange={(e) => setCostInput(e.target.value)}
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="order-labor-hours">
              Tempo de trabalho (horas, opcional)
            </label>
            <input
              id="order-labor-hours"
              inputMode="numeric"
              placeholder="0"
              value={laborHours}
              onChange={(e) => setLaborHours(e.target.value)}
            />
          </div>
          <div>
            <label className="fm-field-label" htmlFor="order-labor-minutes">
              Minutos
            </label>
            <input
              id="order-labor-minutes"
              inputMode="numeric"
              placeholder="0"
              value={laborMinutesInput}
              onChange={(e) => setLaborMinutesInput(e.target.value)}
            />
          </div>
        </div>

        {(() => {
          const materialCents = tryParseMoneyToCents(costInput) ?? 0;
          const minutes =
            (Number(laborHours) || 0) * 60 + (Number(laborMinutesInput) || 0);
          const baseCents =
            materialCents + laborCostCents(minutes, settings.hourlyRateCents);
          const totalCents = tryParseMoneyToCents(effectiveTotalInput) ?? 0;
          return baseCents > 0 ? (
            <PricingAssistant
              baseCostCents={baseCents}
              currentPriceCents={totalCents}
              priceLabel="valor total sugerido"
              onApplyPrice={(cents) => {
                setTotalTouched(true);
                setTotalInput(moneyCentsToInput(cents));
              }}
            />
          ) : null;
        })()}

        <div>
          <label className="fm-field-label" htmlFor="order-notes">
            Observações (arte, cores, texto…)
          </label>
          <textarea
            id="order-notes"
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
                <div>
                  <label className="fm-field-label" htmlFor="order-deposit-amount">
                    Valor do sinal (R$)
                  </label>
                  <input
                    id="order-deposit-amount"
                    inputMode="decimal"
                    placeholder="Valor livre, ex.: metade do total"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="fm-field-label" htmlFor="order-deposit-date">
                    Data do recebimento
                  </label>
                  <DateField
                    id="order-deposit-date"
                    value={depositDate}
                    max={today}
                    onChange={setDepositDate}
                    required
                  />
                </div>
                <PaymentPlaceField
                  id="order-deposit-method"
                  label="Como o sinal entrou? *"
                  method={depositMethod}
                  onMethodChange={setDepositMethod}
                  moneyPlace={depositMoneyPlace}
                  onMoneyPlaceChange={setDepositMoneyPlace}
                  suggestion={paymentSuggestionForText(
                    `${selectedCustomer?.name ?? ""} ${title} ${notes}`,
                    settings.placeRules
                  )}
                />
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
              <p className="fm-hint">
                Sem sinal, o pedido fica aguardando e a produção só começa
                depois que o sinal for registrado.
              </p>
            )}
          </fieldset>
        )}

        {feedback && (
          <p className="fm-feedback fm-feedback-error" role="status">
            {feedback}
          </p>
        )}
      </div>

      <div className={styles.footer}>
        <button type="button" className="fm-btn fm-btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="submit"
          className="fm-btn fm-btn-primary"
          disabled={
            saving ||
            (withDeposit &&
              paymentSelectionError(depositMethod, depositMoneyPlace) !== null)
          }
        >
          {saving
            ? "Salvando…"
            : editing
              ? "Salvar alterações"
              : "Criar pedido"}
        </button>
      </div>
    </form>
  );
};
