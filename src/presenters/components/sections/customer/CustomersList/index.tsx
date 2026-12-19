// src/presenters/components/sections/customer/CustomersList/index.tsx
// Clientes: ficha viva com saldo claro e as mesmas ações dos Fiados
// (Receber e Cobrar no WhatsApp) no detalhe do cliente.
import React, { useState, useMemo } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { useSettings } from "../../../../contexts/SettingsContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import {
  CorrectionReasonField,
} from "../../closing/CorrectionReason";
import { ORDER_STATUS_LABELS } from "../../../../../domain/entities/GraphicOrder";
import type { ReceiptPaymentMethod } from "../../../../../domain/entities/CreditPayment";
import type { MoneyPlace } from "../../../../../domain/entities/MoneyTransfer";
import { paymentSuggestionForText } from "../../../../../domain/services/organizePlaces";
import { FiadoCharge } from "../../../../../domain/entities/FiadoCharge";
import { formatCivilDate, todayCivilDate } from "../../../../../domain/civilDate";
import {
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import {
  allocatePayment,
  buildFiadoGroups,
  dueLabel,
  normalizeNameKey,
  saleDescription,
  type FiadoCustomerGroup,
} from "../../../../../domain/services/fiado";
import {
  buildChargeMessage,
  buildWhatsAppUrl,
  chooseChargeTemplateKind,
  normalizeBrazilianPhone,
} from "../../../../../domain/services/whatsapp";
import { Customer } from "../../../../../domain/entities/Customer";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatCount } from "../../../../../utils/formatNumber";
import { CreateCustomerForm } from "../CreateCustomerForm";
import { EmptyState } from "../../../shared/EmptyState";
import { DateField } from "../../../shared/DateField";
import { PaymentPlaceField } from "../../../shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../../../shared/PaymentPlaceField/paymentSelection";
import styles from "./customersList.module.css";
import { FaUserPlus, FaWhatsapp } from "react-icons/fa6";

export const CustomersList: React.FC = () => {
  const { customers, deleteCustomer } = useCustomer();
  const {
    transactions,
    fiadoCharges,
    registerFiadoPayment,
    recordFiadoCharge,
  } = useTransaction();
  const { orders } = useOrders();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();

  const today = todayCivilDate();
  const [search, setSearch] = useState("");
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [paymentCustomerId, setPaymentCustomerId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<PaymentSelectionMethod>("");
  const [paymentMoneyPlace, setPaymentMoneyPlace] = useState<MoneyPlace | "">("");
  const [paymentCorrectionReason, setPaymentCorrectionReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);

  const fiadoGroups = useMemo(
    () => buildFiadoGroups(transactions, customers, fiadoCharges, today),
    [transactions, customers, fiadoCharges, today]
  );

  const groupForCustomer = (customer: Customer): FiadoCustomerGroup | undefined =>
    fiadoGroups.find(
      (g) =>
        (customer.id && g.customerId === customer.id) ||
        normalizeNameKey(g.customerName) === normalizeNameKey(customer.name)
    );

  const customerStats = useMemo(() => {
    return customers.map((c) => {
      const group = groupForCustomer(c);
      const linked = group ? [...group.openSales, ...group.settledSales] : [];
      const pending = group?.openSales ?? [];
      const customerOrders = orders
        .filter(
          (o) =>
            o.customerId === c.id ||
            (!o.customerId && o.customerName === c.name)
        )
        .sort((a, b) => (a.deliveryDateCivil < b.deliveryDateCivil ? -1 : 1));
      return {
        customer: c,
        group,
        totalPending: group?.totalRemainingCents ?? 0,
        totalPaid: group?.totalPaidCents ?? 0,
        pendingCount: pending.length,
        paidCount: group?.settledSales.length ?? 0,
        transactions: linked,
        orders: customerOrders,
        ordersOpenCount: customerOrders.filter((o) => o.isOpen).length,
        ordersReceivable: customerOrders
          .filter((o) => o.isOpen)
          .reduce((s, o) => s + o.remainingCents, 0),
        hasOverdue: group?.hasOverdue ?? false,
        maxOverdueDays: group?.maxOverdueDays ?? 0,
        earliestDue: group?.earliestDue,
      };
    });
    // groupForCustomer lê fiadoGroups (dependência real).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customers, fiadoGroups, orders]);

  const filtered = useMemo(() => {
    const q = normalizeNameKey(search);
    const digits = search.replace(/\D/g, "");
    const matches = (s: (typeof customerStats)[number]) =>
      !q ||
      normalizeNameKey(s.customer.name).includes(q) ||
      (digits.length >= 3 && (s.customer.phone || "").replace(/\D/g, "").includes(digits));
    return customerStats
      .filter(matches)
      .sort((a, b) => b.totalPending - a.totalPending);
  }, [customerStats, search]);

  const totalPendingAll = useMemo(
    () => customerStats.reduce((s, c) => s + c.totalPending, 0),
    [customerStats]
  );
  const totalDebtors = useMemo(
    () => customerStats.filter((c) => c.pendingCount > 0).length,
    [customerStats]
  );

  const handleDelete = async (customer: Customer) => {
    const stats = customerStats.find((s) => s.customer.id === customer.id);
    if (stats && stats.pendingCount > 0) {
      alert(`${customer.name} tem ${stats.pendingCount} pendência(s) em aberto. Quite antes de remover.`);
      return;
    }
    if (!confirm(`Remover cliente "${customer.name}"?`)) return;
    try {
      await deleteCustomer(customer.id!);
    } catch (err) {
      alert(`Erro: ${errorMessage(err)}`);
    }
  };

  const handleChargeClick = (group: FiadoCustomerGroup, phoneDigits: string) => {
    const templateKind = chooseChargeTemplateKind(group.openSales, today);
    const charge = new FiadoCharge({
      customerId: group.customerId,
      customerName: group.customerName,
      sentAt: new Date().toISOString(),
      templateKind,
      totalCents: group.totalRemainingCents,
      dueDate: group.earliestDue,
      phone: phoneDigits,
    });
    recordFiadoCharge(charge).catch((err) => {
      setFeedback({
        message: `A cobrança abriu no WhatsApp, mas não consegui registrar o envio: ${errorMessage(err)}`,
        ok: false,
      });
    });
  };

  const openPaymentPanel = (customer: Customer, group: FiadoCustomerGroup) => {
    setPaymentCustomerId(customer.id!);
    setExpandedId(customer.id!);
    setPaymentAmount(moneyCentsToInput(group.totalRemainingCents));
    setPaymentDate(today);
    setPaymentMethod("");
    setPaymentMoneyPlace("");
    setPaymentCorrectionReason("");
    setFeedback(null);
  };

  const handleRegisterPayment = async (group: FiadoCustomerGroup) => {
    setBusy(`pay-${group.key}`);
    setFeedback(null);
    try {
      const amountCents = parseMoneyToCents(paymentAmount);
      const placeError = paymentSelectionError(paymentMethod, paymentMoneyPlace);
      if (placeError) throw new Error(placeError);
      const locked = isLocked(paymentDate);
      if (locked && paymentCorrectionReason.trim().length < 3) {
        throw new Error(
          "Este recebimento é de um dia fechado: escreva o motivo da correção para registrar."
        );
      }
      const payment = await registerFiadoPayment({
        customerId: group.customerId,
        customerName: group.customerName,
        amountCents,
        dateCivil: paymentDate,
        paymentMethod: paymentMethod as ReceiptPaymentMethod,
        moneyPlace: moneyPlaceForSelection(paymentMethod, paymentMoneyPlace),
        correction: locked
          ? { reason: paymentCorrectionReason.trim() }
          : undefined,
      });
      if (locked) await fetchClosings();
      setPaymentCustomerId(null);
      setFeedback({
        message:
          payment.remainingAfterCents > 0
            ? `Pagamento registrado. Saldo restante de ${group.customerName}: ${formatCurrency(payment.remainingAfterCents)}.`
            : `Pagamento registrado. ${group.customerName} quitou o fiado.`,
        ok: true,
      });
    } catch (err) {
      setFeedback({ message: errorMessage(err), ok: false });
    } finally {
      setBusy(null);
    }
  };

  const parsedPaymentCents = tryParseMoneyToCents(paymentAmount);

  if (showCreateForm || editingCustomer) {
    return (
      <div className={styles.formWrapper}>
        <CreateCustomerForm
          customer={editingCustomer || undefined}
          onClose={() => { setShowCreateForm(false); setEditingCustomer(null); }}
        />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {/* Resumo */}
      <div className={styles.summaryGrid}>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Clientes cadastrados</div>
          <div className={styles.summaryCount}>{formatCount(customers.length)}</div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryLabel}>Com pendências</div>
          <div className={`${styles.summaryCount} ${totalDebtors > 0 ? styles.countDebt : ""}`}>
            {formatCount(totalDebtors)}
          </div>
          <div className={styles.summaryAmount}>
            {formatCurrency(totalPendingAll)} em aberto
          </div>
        </div>
      </div>

      {feedback && (
        <p
          className={`fm-feedback ${feedback.ok ? "fm-feedback-ok" : "fm-feedback-error"}`}
          role="status"
        >
          {feedback.message}
        </p>
      )}

      {/* Controles */}
      <div className={styles.controls}>
        <div className={`fm-search ${styles.searchBox}`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="search"
            placeholder="Buscar cliente..."
            aria-label="Buscar cliente"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button onClick={() => setSearch("")} className="fm-search-clear" aria-label="Limpar busca">×</button>
          )}
        </div>
        <button className="fm-btn fm-btn-primary" onClick={() => setShowCreateForm(true)}>
          <FaUserPlus />
          Novo Cliente
        </button>
      </div>

      <div className="fm-totalsbar" role="status">
        <span>
          <strong>{formatCount(filtered.length)}</strong>{" "}
          {filtered.length === 1 ? "cliente" : "clientes"}
        </span>
        <span>
          Em aberto <strong>{formatCurrency(totalPendingAll)}</strong>
        </span>
      </div>

      {/* Lista */}
      {filtered.length === 0 ? (
        search ? (
          <EmptyState
            variant="no-results"
            title={`Nenhum cliente para "${search}"`}
            text="Confira a escrita ou limpe a busca para ver todos."
            actionLabel="Limpar busca"
            onAction={() => setSearch("")}
            secondaryLabel="Cadastrar cliente"
            onSecondary={() => setShowCreateForm(true)}
          />
        ) : (
          <EmptyState
            variant="first"
            title="Nenhum cliente cadastrado"
            text="Cadastre clientes para vender fiado e cobrar no WhatsApp."
            actionLabel="Cadastrar primeiro cliente"
            onAction={() => setShowCreateForm(true)}
          />
        )
      ) : (
        <div className="fm-list">
          {filtered.map((stats) => {
            const { customer, group, totalPending, totalPaid, pendingCount, paidCount, orders: customerOrders, ordersOpenCount, ordersReceivable } = stats;
            const isExpanded = expandedId === customer.id;
            const phoneDigits = normalizeBrazilianPhone(customer.phone);
            const paymentOpen = paymentCustomerId === customer.id && group;
            let allocationPreview: ReturnType<typeof allocatePayment> | null = null;
            let allocationError = "";
            if (paymentOpen && parsedPaymentCents !== null && parsedPaymentCents > 0) {
              try {
                allocationPreview = allocatePayment(group.openSales, parsedPaymentCents);
              } catch (err) {
                allocationError = errorMessage(err);
              }
            }
            const chargeMessage = group
              ? buildChargeMessage({
                  template:
                    chooseChargeTemplateKind(group.openSales, today) === "overdue"
                      ? settings.overdueTemplate
                      : settings.gentleTemplate,
                  customerName: group.customerName,
                  openSales: group.openSales,
                  pixKey: settings.pixKey,
                })
              : "";

            return (
              <div key={customer.id} className="fm-list-item">
                <button
                  type="button"
                  className="fm-row"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedId(isExpanded ? null : customer.id!)}
                >
                  <span className={styles.avatar}>
                    {customer.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="fm-row-main">
                    <span className="fm-row-title">{customer.name}</span>
                    <span className="fm-row-meta">
                      {customer.phone || "Sem telefone"}
                      {pendingCount > 0
                        ? ` · ${formatCount(pendingCount)} ${pendingCount === 1 ? "fiado em aberto" : "fiados em aberto"}`
                        : ""}
                    </span>
                  </span>
                  <span className="fm-row-side">
                    {pendingCount > 0 ? (
                      <>
                        <span className={`fm-row-value ${styles.debtValue}`}>
                          {formatCurrency(totalPending)}
                        </span>
                        <span
                          className={`fm-pill ${stats.hasOverdue ? "fm-pill-red" : stats.earliestDue === today ? "fm-pill-amber" : "fm-pill-neutral"}`}
                        >
                          {stats.hasOverdue
                            ? `Vencido há ${formatCount(stats.maxOverdueDays)} ${stats.maxOverdueDays === 1 ? "dia" : "dias"}`
                            : stats.earliestDue === today
                              ? "Vence hoje"
                              : "Em aberto"}
                        </span>
                      </>
                    ) : (
                      <span className="fm-pill fm-pill-green">Em dia</span>
                    )}
                  </span>
                </button>

                {isExpanded && (
                  <div className="fm-detail">
                    {/* Saldo claro */}
                    <div className={styles.balanceLine}>
                      {totalPending > 0 ? (
                        <>
                          Deve <strong>{formatCurrency(totalPending)}</strong> no total
                        </>
                      ) : (
                        "Nada em aberto com este cliente"
                      )}
                    </div>

                    {/* Ações de fiado (mesmos fluxos de Vendas Fiado) */}
                    {group && pendingCount > 0 && (
                      <div className="fm-actions">
                        <button
                          type="button"
                          className="fm-btn fm-btn-primary"
                          onClick={() =>
                            paymentOpen
                              ? setPaymentCustomerId(null)
                              : openPaymentPanel(customer, group)
                          }
                        >
                          Receber
                        </button>
                        {phoneDigits ? (
                          <a
                            className="fm-btn fm-btn-whats-outline"
                            href={buildWhatsAppUrl(phoneDigits, chargeMessage)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => handleChargeClick(group, phoneDigits)}
                          >
                            <FaWhatsapp /> Cobrar no WhatsApp
                          </a>
                        ) : (
                          <span className="fm-hint">
                            Cadastre o telefone do cliente para cobrar no WhatsApp.
                          </span>
                        )}
                      </div>
                    )}

                    {paymentOpen && group && (
                      <form
                        className={styles.paymentPanel}
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleRegisterPayment(group);
                        }}
                      >
                        <div className={styles.paymentFields}>
                          <div>
                            <label className="fm-field-label" htmlFor={`cust-pay-amount-${customer.id}`}>
                              Valor recebido (R$)
                            </label>
                            <input
                              id={`cust-pay-amount-${customer.id}`}
                              inputMode="decimal"
                              value={paymentAmount}
                              onChange={(e) => setPaymentAmount(e.target.value)}
                              required
                            />
                          </div>
                          <div>
                            <label className="fm-field-label" htmlFor={`cust-pay-date-${customer.id}`}>
                              Data do recebimento
                            </label>
                            <DateField
                              id={`cust-pay-date-${customer.id}`}
                              value={paymentDate}
                              max={today}
                              onChange={setPaymentDate}
                              required
                            />
                          </div>
                          <PaymentPlaceField
                            id={`cust-pay-method-${customer.id}`}
                            label="Como o dinheiro entrou? *"
                            method={paymentMethod}
                            onMethodChange={setPaymentMethod}
                            moneyPlace={paymentMoneyPlace}
                            onMoneyPlaceChange={setPaymentMoneyPlace}
                            suggestion={paymentSuggestionForText(
                              `${group.customerName} ${group.openSales.map((s) => s.description ?? "").join(" ")}`,
                              settings.placeRules
                            )}
                          />
                        </div>
                        {isLocked(paymentDate) && (
                          <CorrectionReasonField
                            lockedDateCivil={paymentDate}
                            closingDateCivil={lockingClosing(paymentDate)?.dateCivil}
                            value={paymentCorrectionReason}
                            onChange={setPaymentCorrectionReason}
                            id={`cust-pay-correction-${customer.id}`}
                          />
                        )}
                        {allocationPreview && (
                          <div className={styles.allocationPreview}>
                            <strong>Como o pagamento será aplicado (mais antiga primeiro):</strong>
                            <ul>
                              {allocationPreview.map((step) => (
                                <li key={step.transaction.id}>
                                  {saleDescription(step.transaction)} —{" "}
                                  {formatCurrency(step.amountCents)}
                                  {step.remainingAfterCents > 0
                                    ? ` (restam ${formatCurrency(step.remainingAfterCents)})`
                                    : " (quita esta venda)"}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {allocationError && (
                          <p className="fm-feedback fm-feedback-error">{allocationError}</p>
                        )}
                        <div className="fm-actions">
                          <button
                            type="submit"
                            className="fm-btn fm-btn-green"
                            disabled={
                              busy === `pay-${group.key}` ||
                              !!allocationError ||
                              paymentSelectionError(paymentMethod, paymentMoneyPlace) !== null
                            }
                          >
                            {busy === `pay-${group.key}` ? "Registrando…" : "Confirmar pagamento"}
                          </button>
                          <button
                            type="button"
                            className="fm-btn fm-btn-ghost"
                            onClick={() => setPaymentCustomerId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="fm-pairs">
                      <div>
                        <div className="fm-pair-label">Recebido</div>
                        <div className="fm-pair-value">{formatCurrency(totalPaid)}</div>
                      </div>
                      <div>
                        <div className="fm-pair-label">Fiados</div>
                        <div className="fm-pair-value">
                          {formatCount(pendingCount)} em aberto · {formatCount(paidCount)} quitados
                        </div>
                      </div>
                      <div>
                        <div className="fm-pair-label">Pedidos em aberto</div>
                        <div className="fm-pair-value">
                          {formatCount(ordersOpenCount)}
                          {ordersReceivable > 0 ? ` · ${formatCurrency(ordersReceivable)}` : ""}
                        </div>
                      </div>
                      <div>
                        <div className="fm-pair-label">Telefone</div>
                        <div className="fm-pair-value">{customer.phone || "Não informado"}</div>
                      </div>
                    </div>

                    {/* Fiados do cliente */}
                    {group && (group.openSales.length > 0 || group.settledSales.length > 0) ? (
                      <div>
                        <div className={styles.listTitle}>Fiados</div>
                        {[...group.openSales, ...group.settledSales].map((t) => (
                          <div key={t.id} className="fm-kv">
                            <span className="fm-kv-label">
                              {saleDescription(t)}
                              <span className={styles.saleMeta}>
                                {" "}
                                · {formatCivilDate(t.dateCivil)}
                                {t.remainingCents > 0
                                  ? ` · ${dueLabel(t, today)}`
                                  : ` · quitada em ${formatCivilDate(t.paidAtCivil ?? t.lastPaymentAtCivil)}`}
                              </span>
                            </span>
                            <span className="fm-kv-value">
                              {t.remainingCents > 0 ? (
                                <>
                                  {formatCurrency(t.remainingCents)}
                                  <span className={styles.saleMeta}>
                                    {" "}
                                    desta venda faltam {formatCurrency(t.remainingCents)} de{" "}
                                    {formatCurrency(t.valueCents)}
                                  </span>
                                </>
                              ) : (
                                formatCurrency(t.valueCents)
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="fm-hint">Nenhum fiado registrado para este cliente.</p>
                    )}

                    {/* Pedidos da gráfica */}
                    {customerOrders.length > 0 && (
                      <div>
                        <div className={styles.listTitle}>Pedidos da gráfica</div>
                        {customerOrders.map((order) => (
                          <div key={order.id} className="fm-kv">
                            <span className="fm-kv-label">
                              {order.title}
                              <span className={styles.saleMeta}>
                                {" "}
                                · {ORDER_STATUS_LABELS[order.status]} · entrega{" "}
                                {formatCivilDate(order.deliveryDateCivil)}
                              </span>
                            </span>
                            <span className="fm-kv-value">
                              {order.isOpen && order.remainingCents > 0
                                ? `faltam ${formatCurrency(order.remainingCents)} de ${formatCurrency(order.totalCents)}`
                                : formatCurrency(order.totalCents)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {customer.notes && (
                      <p className="fm-hint">
                        <strong>Obs:</strong> {customer.notes}
                      </p>
                    )}

                    <div className="fm-actions">
                      <button
                        type="button"
                        className="fm-btn fm-btn-secondary"
                        onClick={() => setEditingCustomer(customer)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="fm-btn fm-btn-danger-text"
                        onClick={() => handleDelete(customer)}
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
