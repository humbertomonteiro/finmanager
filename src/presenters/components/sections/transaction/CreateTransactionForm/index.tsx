// src/presenters/components/sections/transaction/CreateTransactionForm/index.tsx
import React, { useState, useEffect, useMemo } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useProduct } from "../../../../contexts/ProductContext";
import {
  Transaction,
  TransactionItem,
  TransactionType,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from "../../../../../domain/entities/Transaction";
import { endOfMonthCivil, todayCivilDate } from "../../../../../domain/civilDate";
import {
  calculateMarkupCents,
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import type { ProductPriceUpdate } from "../../../../../domain/interfaces/TransactionRepositoryInterface";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { Product } from "../../../../../domain/entities/Product";
import { ProductSearchInput } from "../../product/ProductSearchInput";
import { TransactionItemsList } from "../TransactionItemsList";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./createTransactionForm.module.css";

import { CustomerSearchInput } from "../../customer/CustomerSearchInput";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { CreateOrderForm } from "../../order/CreateOrderForm";
import { rankRecentCustomerIds } from "../../../../../domain/services/customerSearch";
import { useSettings } from "../../../../contexts/SettingsContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import { CorrectionReasonField } from "../../closing/CorrectionReason";
import { Customer } from "../../../../../domain/entities/Customer";
import { GrTransaction } from "react-icons/gr";
import { IoClose } from "react-icons/io5";
import { FaClipboardList } from "react-icons/fa";
import { TbMoneybag, TbReportMoney } from "react-icons/tb";
import { IoCartOutline } from "react-icons/io5";
import {
  FaHandshake,
  FaMoneyBillTransfer,
  FaPersonDigging,
} from "react-icons/fa6";

interface Props {
  transaction?: Transaction;
  handleActiveView: (view: ActiveViewProps, data?: EditingData) => void;
  onClose?: () => void;
  /** Data pré-selecionada (correção lançada a partir de um fechamento). */
  presetDate?: string;
  /** Motivo da correção já informado no fechamento. */
  correctionReason?: string;
}

const RECEIPT_METHODS: PaymentMethod[] = ["pix", "dinheiro", "cartao", "outro"];
const MONEY_METHODS: PaymentMethod[] = ["pix", "dinheiro", "cartao", "outro"];

/** Tipos do painel de novo registro: transações + pedido da gráfica. */
type RegisterType = TransactionType | "order";

const TYPE_OPTIONS: {
  value: RegisterType;
  label: string;
  icon: React.ReactNode;
  desc: string;
}[] = [
  {
    value: "sale",
    label: "Venda",
    icon: <TbMoneybag />,
    desc: "Venda com produtos",
  },
  {
    value: "credit_sale",
    label: "Fiado",
    icon: <FaHandshake />,
    desc: "Pagar depois",
  },
  {
    value: "credit_service",
    label: "Serviço Fiado",
    icon: <FaHandshake />,
    desc: "Pagar depois",
  },
  {
    value: "order",
    label: "Pedido",
    icon: <FaClipboardList />,
    desc: "Pedido da gráfica",
  },
  {
    value: "purchase",
    label: "Compra",
    icon: <IoCartOutline />,
    desc: "Entrada de produtos",
  },
  {
    value: "aporte",
    label: "Aporte",
    icon: <TbReportMoney />,
    desc: "Entrada de capital",
  },
  {
    value: "service",
    label: "Serviço",
    icon: <FaPersonDigging />,
    desc: "Prestação de serviço",
  },
  {
    value: "payment",
    label: "Pagamento",
    icon: <FaMoneyBillTransfer />,
    desc: "Saída de caixa",
  },
];

export const CreateTransactionForm: React.FC<Props> = ({
  transaction,
  handleActiveView,
  onClose,
  presetDate,
  correctionReason,
}) => {
  const { transactions, createTransaction, updateTransaction } =
    useTransaction();
  const { products, fetchProducts } = useProduct();
  const { customers, createCustomer } = useCustomer();
  const { orders } = useOrders();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();

  const [type, setType] = useState<RegisterType>("sale");
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [discount, setDiscount] = useState("");
  const [serviceCost, setServiceCost] = useState("");
  const [dateCivil, setDateCivil] = useState(presetDate ?? todayCivilDate());
  const [dueDateCivil, setDueDateCivil] = useState(
    endOfMonthCivil(presetDate ?? todayCivilDate())
  );
  const [correctionReasonInput, setCorrectionReasonInput] = useState(
    correctionReason ?? ""
  );
  const [dueTouched, setDueTouched] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [items, setItems] = useState<TransactionItem[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Preços a atualizar no cadastro ao salvar uma compra
  const [priceUpdates, setPriceUpdates] = useState<
    Record<string, { costPrice: string; salePrice: string }>
  >({});

  const isEditing = !!transaction;
  const isOrderMode = !isEditing && type === "order";
  const hasProducts = ["sale", "credit_sale", "purchase"].includes(type);
  const needsValue = [
    "aporte",
    "service",
    "payment",
    "credit_service",
  ].includes(type);
  const isSaleType = type === "sale" || type === "credit_sale";
  const isCreditType = type === "credit_sale" || type === "credit_service";
  const isServiceType = type === "service" || type === "credit_service";
  /** Tipos que registram cliente: obrigatório no fiado, opcional nos demais. */
  const hasCustomer = [
    "sale",
    "credit_sale",
    "service",
    "credit_service",
  ].includes(type);

  const recentCustomerIds = useMemo(
    () =>
      rankRecentCustomerIds([
        ...transactions.map((t) => ({
          customerId: t.customerId,
          dateKey: t.dateCivil,
        })),
        ...orders.map((o) => ({
          customerId: o.customerId,
          dateKey: o.createdCivil,
        })),
      ]),
    [transactions, orders]
  );

  const handleCreateCustomer = async (
    name: string,
    phone?: string
  ): Promise<Customer> => {
    const customer = new Customer({ name, phone });
    const id = await createCustomer(customer);
    return new Customer({ ...customer.toDTO(), id });
  };
  const editingPaidCredit =
    isEditing && transaction!.isCredit && transaction!.paidAmountCents > 0;
  const markupApplies =
    isCreditType &&
    (!isEditing || transaction!.markupApplied || type === "credit_sale");
  const markupPercent =
    isEditing && transaction!.markupApplied
      ? transaction!.markupPercentage
      : settings.creditMarkupPercentage;
  const markupPercentLabel = String(markupPercent).replace(".", ",");

  // Trava do dia fechado: vale a data do lançamento e, na edição, a
  // data original também.
  const lockedDates = [
    ...(dateCivil ? [dateCivil] : []),
    ...(isEditing ? [transaction!.dateCivil] : []),
  ].filter((date) => isLocked(date));
  const formLocked = lockedDates.length > 0;
  const locking = formLocked
    ? lockingClosing(lockedDates.sort()[0])
    : undefined;

  useEffect(() => {
    if (transaction) {
      setType(transaction.type);
      setDescription(transaction.description || "");
      setDateCivil(transaction.dateCivil);
      setDueDateCivil(transaction.dueDateCivil ?? endOfMonthCivil(transaction.dateCivil));
      setDueTouched(true);
      setPaymentMethod(transaction.paymentMethod);
      setValue(
        transaction.type === "credit_service" || transaction.type === "service"
          ? moneyCentsToInput(transaction.baseValueCents + transaction.discountCents)
          : moneyCentsToInput(transaction.baseValueCents + transaction.discountCents)
      );
      setDiscount(
        transaction.discountCents ? moneyCentsToInput(transaction.discountCents) : ""
      );
      setServiceCost(
        transaction.serviceCostCents !== undefined
          ? moneyCentsToInput(transaction.serviceCostCents)
          : ""
      );
      setItems(transaction.items || []);
      if (transaction.type === "purchase") {
        const updates: Record<string, { costPrice: string; salePrice: string }> = {};
        for (const item of transaction.items) {
          const product = products.find((p) => p.id === item.productId);
          if (product) {
            updates[item.productId] = {
              costPrice: moneyCentsToInput(item.unitPriceCents),
              salePrice: moneyCentsToInput(product.salePriceCents),
            };
          }
        }
        setPriceUpdates(updates);
      }
      // Restore selected customer from transaction
      if (transaction.customerId) {
        const found = customers.find((c) => c.id === transaction.customerId);
        setSelectedCustomer(found || null);
      } else if (transaction.customerName) {
        const found = customers.find(
          (c) => c.name === transaction.customerName
        );
        setSelectedCustomer(found || null);
      }
    }
    // products entra só para inicializar preços da compra em edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transaction, customers]);

  const subtotalCents = items.reduce(
    (s, i) => s + i.quantity * i.unitPriceCents,
    0
  );
  const parsedDiscountCents = tryParseMoneyToCents(discount) ?? 0;
  const parsedValueCents = tryParseMoneyToCents(value) ?? 0;
  const baseValueCents = needsValue
    ? parsedValueCents - parsedDiscountCents
    : subtotalCents - parsedDiscountCents;

  const creditMarkupCents =
    markupApplies && baseValueCents > 0
      ? calculateMarkupCents(baseValueCents, markupPercent)
      : 0;

  const totalValueCents = baseValueCents + creditMarkupCents;

  const originalQuantities = useMemo(() => {
    const map = new Map<string, number>();
    if (transaction) {
      for (const item of transaction.items) {
        map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
      }
    }
    return map;
  }, [transaction]);

  const handleTypeChange = (t: RegisterType) => {
    setType(t);
    setItems([]);
    setDiscount("");
    setValue("");
    setServiceCost("");
    setDueDateCivil(endOfMonthCivil(dateCivil));
    setDueTouched(false);
    setPaymentMethod(
      t === "credit_sale" || t === "credit_service" ? "fiado" : "pix"
    );
    // Mantém o cliente ao trocar entre tipos que registram cliente.
    if (!["sale", "credit_sale", "service", "credit_service"].includes(t)) {
      setSelectedCustomer(null);
    }
    setError("");
    setPriceUpdates({});
  };

  const handleProductSelect = (product: Product) => {
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setError("A quantidade precisa ser maior que zero.");
      return;
    }
    const unitPriceCents = isSaleType
      ? product.salePriceCents
      : product.costPriceCents;
    const existing = items.findIndex((i) => i.productId === product.id);
    if (existing >= 0) {
      setItems((prev) =>
        prev.map((item, idx) =>
          idx === existing
            ? { ...item, quantity: item.quantity + quantity }
            : item
        )
      );
    } else {
      setItems((prev) => [
        {
          productId: product.id!,
          name: product.name,
          quantity,
          unitPriceCents,
          unitCostCents: product.costPriceCents,
        },
        ...prev,
      ]);
      // Inicializa campos de preço para compras
      if (type === "purchase") {
        setPriceUpdates((prev) => ({
          ...prev,
          [product.id!]: {
            costPrice: moneyCentsToInput(product.costPriceCents),
            salePrice: moneyCentsToInput(product.salePriceCents),
          },
        }));
      }
    }
    setQuantity(1);
  };

  const handleRemoveItem = (idx: number) => {
    const removed = items[idx];
    setItems((prev) => prev.filter((_, i) => i !== idx));
    if (type === "purchase" && removed) {
      setPriceUpdates((prev) => {
        const next = { ...prev };
        delete next[removed.productId];
        return next;
      });
    }
  };

  const handlePriceChange = (
    productId: string,
    field: "costPrice" | "salePrice",
    val: string
  ) => {
    setPriceUpdates((prev) => ({
      ...prev,
      [productId]: { ...prev[productId], [field]: val },
    }));
    // Mantém unitPriceCents do item em sincronia com o novo custo
    if (field === "costPrice") {
      const parsed = tryParseMoneyToCents(val);
      if (parsed !== null) {
        setItems((prev) =>
          prev.map((item) =>
            item.productId === productId
              ? { ...item, unitPriceCents: parsed, unitCostCents: parsed }
              : item
          )
        );
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const discountCents = discount.trim()
        ? parseMoneyToCents(discount)
        : 0;
      const grossValueCents = needsValue ? parseMoneyToCents(value) : 0;
      const serviceCostCents =
        isServiceType && serviceCost.trim()
          ? parseMoneyToCents(serviceCost)
          : undefined;

      const computedBaseCents = needsValue
        ? grossValueCents - discountCents
        : subtotalCents - discountCents;

      if (computedBaseCents <= 0) {
        throw new Error("O valor total deve ser maior que zero.");
      }
      if (discountCents < 0) {
        throw new Error("O desconto não pode ser negativo.");
      }

      // Validação de estoque considerando a edição: a quantidade que a
      // própria transação já reservou volta a ficar disponível.
      if (isSaleType) {
        const wanted = new Map<string, number>();
        for (const item of items) {
          wanted.set(item.productId, (wanted.get(item.productId) ?? 0) + item.quantity);
        }
        for (const [productId, qty] of wanted) {
          const prod = products.find((p) => p.id === productId);
          if (!prod) throw new Error("Um dos produtos não foi encontrado.");
          const available = (prod.stock ?? 0) + (originalQuantities.get(productId) ?? 0);
          if (available < qty) {
            throw new Error(
              `Estoque insuficiente para "${prod.name}". Disponível: ${available}, solicitado: ${qty}.`
            );
          }
        }
      }
      if (type === "purchase" && isEditing) {
        const wanted = new Map<string, number>();
        for (const item of items) {
          wanted.set(item.productId, (wanted.get(item.productId) ?? 0) + item.quantity);
        }
        for (const [productId, originalQty] of originalQuantities) {
          const prod = products.find((p) => p.id === productId);
          if (!prod) continue;
          const reduction = originalQty - (wanted.get(productId) ?? 0);
          if (reduction > (prod.stock ?? 0)) {
            throw new Error(
              `Não é possível reduzir a compra de "${prod.name}": parte do estoque já foi vendida.`
            );
          }
        }
      }

      if (isCreditType && !selectedCustomer) {
        throw new Error("Selecione ou cadastre um cliente para venda fiado.");
      }

      if (formLocked && correctionReasonInput.trim().length < 3) {
        throw new Error(
          "Este lançamento é de um dia fechado: escreva o motivo da correção para salvar."
        );
      }
      const correction = formLocked
        ? { reason: correctionReasonInput.trim() }
        : undefined;

      const priceUpdateList: ProductPriceUpdate[] = [];
      if (type === "purchase") {
        for (const [productId, prices] of Object.entries(priceUpdates)) {
          const product = products.find((p) => p.id === productId);
          if (!product) continue;
          if (!items.some((item) => item.productId === productId)) continue;
          const newCostCents = parseMoneyToCents(prices.costPrice);
          const newSaleCents = parseMoneyToCents(prices.salePrice);
          if (
            newCostCents !== product.costPriceCents ||
            newSaleCents !== product.salePriceCents
          ) {
            priceUpdateList.push({
              productId,
              costPriceCents: newCostCents,
              salePriceCents: newSaleCents,
            });
          }
        }
      }

      const tx = new Transaction({
        id: isEditing ? transaction!.id : undefined,
        userId: isEditing ? transaction!.userId : undefined,
        type: type as TransactionType,
        description: description || "",
        valueCents: computedBaseCents,
        baseValueCents: computedBaseCents,
        items: hasProducts ? items : [],
        discountCents,
        date: dateCivil,
        paymentMethod,
        serviceCostCents,
        customerName:
          hasCustomer && selectedCustomer ? selectedCustomer.name : undefined,
        customerId:
          hasCustomer && selectedCustomer?.id ? selectedCustomer.id : undefined,
        dueDate: isCreditType ? dueDateCivil : undefined,
        // Na edição, o caso de uso preserva o status original; aqui
        // passamos o estado atual apenas como referência inicial.
        isPaid: isEditing ? transaction!.isPaid : isCreditType ? false : true,
        paidAt: isEditing ? transaction!.paidAtCivil : undefined,
        paidAmountCents: isEditing ? transaction!.paidAmountCents : 0,
        lastPaymentAt: isEditing ? transaction!.lastPaymentAtCivil : undefined,
        creditPaymentIds: isEditing ? transaction!.creditPaymentIds : [],
        applyCreditMarkup: isCreditType ? markupApplies : undefined,
        markupPercentage: markupApplies ? markupPercent : undefined,
        markupApplied: false,
        markupCents: 0,
      });

      if (isEditing) {
        await updateTransaction(tx, priceUpdateList, correction);
      } else {
        await createTransaction(tx, priceUpdateList, correction);
      }

      await fetchProducts();
      if (correction) await fetchClosings();
      if (onClose) onClose();
      else handleActiveView("dashboard");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (onClose) onClose();
    else handleActiveView("dashboard");
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.panelHeader}>
        <div className={styles.panelHeaderLeft}>
          <div className={styles.headerIcon}>
            <GrTransaction />
          </div>
          <div>
            <div className={styles.panelTitle}>
              {isEditing
                ? "Editar Transação"
                : isOrderMode
                  ? "Novo Pedido"
                  : "Nova Transação"}
            </div>
            <div className={styles.panelSub}>
              {isEditing
                ? "Atualize os dados abaixo"
                : isOrderMode
                  ? "Pedido da gráfica — o sinal libera a produção"
                  : "Preencha os dados da transação"}
            </div>
          </div>
        </div>
        <button className={styles.closeBtn} onClick={handleClose}>
          <IoClose />
        </button>
      </div>

      <div className={styles.form}>
        {/* Type selector */}
        {!isEditing && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Tipo de registro</div>
            <div className={styles.typePills}>
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`${styles.typePill} ${
                    type === opt.value ? styles.typePillActive : ""
                  }`}
                  onClick={() => handleTypeChange(opt.value)}
                >
                  <span className={styles.pillIcon}>{opt.icon}</span>
                  <span className={styles.pillLabel}>{opt.label}</span>
                  <span className={styles.pillDesc}>{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {isOrderMode ? (
          <CreateOrderForm
            embedded
            onClose={() => setType("sale")}
            onSaved={() => {
              if (onClose) onClose();
              handleActiveView("orders");
            }}
          />
        ) : (
          <form onSubmit={handleSubmit} className={styles.innerForm}>
            {/* Customer search (venda, serviço e fiados) */}
            {hasCustomer && (
              <div className={styles.section}>
                <div className={styles.sectionTitle}>Cliente</div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>
                    {isCreditType ? "Cliente *" : "Cliente (opcional)"}
                  </label>
                  <CustomerSearchInput
                    customers={customers}
                    selectedCustomer={selectedCustomer}
                    onCustomerSelect={(c) => setSelectedCustomer(c)}
                    onCreateCustomer={handleCreateCustomer}
                    recentIds={recentCustomerIds}
                    placeholder="Buscar por nome ou telefone..."
                  />
                </div>
              </div>
            )}

        {/* Value (aporte / service / payment) */}
        {needsValue && (
          <div className={styles.section}>
            <div className={styles.formGroup}>
              <label className={styles.label}>
                Valor do{" "}
                {type === "service"
                  ? "Serviço"
                  : type === "aporte"
                  ? "Aporte"
                  : type === "credit_service"
                  ? "Serviço fiado"
                  : "Pagamento"}{" "}
                (R$) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                className={styles.input}
                placeholder="0,00"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
              />
            </div>
            {isServiceType && (
              <div className={styles.formGroup}>
                <label className={styles.label}>
                  Custo do serviço (R$, opcional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  className={styles.input}
                  placeholder="Ex.: papel, tinta, encadernação"
                  value={serviceCost}
                  onChange={(e) => setServiceCost(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {/* Products section (também na edição: itens ajustam o estoque) */}
        {hasProducts && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Produtos</div>
            <div className={styles.formRow}>
              <div className={styles.formGroup} style={{ flex: 3 }}>
                <label className={styles.label}>Buscar produto</label>
                <ProductSearchInput
                  products={products}
                  onProductSelect={handleProductSelect}
                  type={type === "purchase" ? "purchase" : "sale"}
                  placeholder="Nome ou código do produto..."
                />
              </div>
              <div className={styles.formGroup} style={{ flex: 1 }}>
                <label className={styles.label}>Qtd</label>
                <input
                  type="number"
                  className={styles.input}
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                />
              </div>
            </div>
            {items.length > 0 && (
              <TransactionItemsList
                items={items}
                products={products}
                transactionType={type === "purchase" ? "purchase" : "sale"}
                onUpdateQuantity={(idx, qty) =>
                  setItems((prev) =>
                    prev.map((it, i) =>
                      i === idx ? { ...it, quantity: qty } : it
                    )
                  )
                }
                onRemoveItem={handleRemoveItem}
                applyCreditMarkup={type === "credit_sale"}
                reservedQuantities={originalQuantities}
              />
            )}

            {/* Atualização de preços — só para compras */}
            {type === "purchase" && items.length > 0 && (
              <div className={styles.priceUpdateSection}>
                <div className={styles.priceUpdateTitle}>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" />
                  </svg>
                  Atualizar preços dos produtos
                </div>
                <p className={styles.priceUpdateHint}>
                  Os valores serão salvos no cadastro de cada produto ao
                  confirmar a compra.
                </p>
                {items.map((item) => {
                  const update = priceUpdates[item.productId];
                  if (!update) return null;
                  return (
                    <div key={item.productId} className={styles.priceUpdateRow}>
                      <div className={styles.priceUpdateName}>{item.name}</div>
                      <div className={styles.priceUpdateFields}>
                        <div className={styles.priceUpdateField}>
                          <label className={styles.priceUpdateLabel}>
                            Preço de custo (R$)
                          </label>
                          <input
                            type="text"
                            className={styles.input}
                            value={update.costPrice}
                            onChange={(e) =>
                              handlePriceChange(
                                item.productId,
                                "costPrice",
                                e.target.value
                              )
                            }
                            placeholder="0,00"
                          />
                        </div>
                        <div className={styles.priceUpdateField}>
                          <label className={styles.priceUpdateLabel}>
                            Preço de venda (R$)
                          </label>
                          <input
                            type="text"
                            className={styles.input}
                            value={update.salePrice}
                            onChange={(e) =>
                              handlePriceChange(
                                item.productId,
                                "salePrice",
                                e.target.value
                              )
                            }
                            placeholder="0,00"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Data e forma de pagamento */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Data e pagamento</div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="transaction-date">Data do lançamento *</label>
              <input
                id="transaction-date"
                type="date"
                className={styles.input}
                value={dateCivil}
                max={todayCivilDate()}
                onChange={(e) => {
                  setDateCivil(e.target.value);
                  if (!dueTouched && e.target.value) {
                    setDueDateCivil(endOfMonthCivil(e.target.value));
                  }
                }}
                required
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="payment-method">
                {editingPaidCredit ? "Recebido via" : "Forma de pagamento *"}
              </label>
              {isCreditType && !editingPaidCredit ? (
                <input
                  type="text"
                  className={styles.input}
                  value="Fiado (receber depois)"
                  disabled
                  readOnly
                />
              ) : (
                <select
                  id="payment-method"
                  className={styles.input}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                >
                  {paymentMethod === "nao_informado" && (
                    <option value="nao_informado">Não informado (registro antigo)</option>
                  )}
                  {(editingPaidCredit ? RECEIPT_METHODS : MONEY_METHODS).map((method) => (
                    <option key={method} value={method}>
                      {PAYMENT_METHOD_LABELS[method]}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
          {isCreditType && (
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="fiado-due-date">
                Vencimento do fiado *
              </label>
              <input
                id="fiado-due-date"
                type="date"
                className={styles.input}
                value={dueDateCivil}
                min={dateCivil}
                onChange={(e) => {
                  setDueDateCivil(e.target.value);
                  setDueTouched(true);
                }}
                required
              />
              <p className={styles.priceUpdateHint}>
                Padrão: fim do mês da venda. Pode ajustar por venda.
              </p>
            </div>
          )}
          {editingPaidCredit && (
            <p className={styles.priceUpdateHint}>
              {transaction!.isPaid
                ? "Este fiado já foi recebido; editar não reabre o recebimento."
                : `Este fiado já recebeu ${formatCurrency(transaction!.paidAmountCents)}; editar mantém o valor recebido e o saldo se ajusta.`}
            </p>
          )}
          {formLocked && (
            <CorrectionReasonField
              lockedDateCivil={lockedDates.sort()[0]}
              closingDateCivil={locking?.dateCivil}
              value={correctionReasonInput}
              onChange={setCorrectionReasonInput}
              id="transaction-correction-reason"
            />
          )}
        </div>

        {/* Discount + description */}
        <div className={styles.section}>
          {["sale", "credit_sale", "purchase", "service", "credit_service"].includes(type) && (
            <div className={styles.formGroup}>
              <label className={styles.label}>Desconto (R$)</label>
              <input
                type="text"
                className={styles.input}
                placeholder="0,00"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </div>
          )}
          <div className={styles.formGroup}>
            <label className={styles.label}>Descrição (opcional)</label>
            <textarea
              className={styles.textarea}
              placeholder="Anotações sobre a transação..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>
        </div>

        {/* Summary */}
        {(hasProducts ? items.length > 0 : parsedValueCents > 0) && (
          <div className={styles.summary}>
            {hasProducts && (
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>Subtotal</span>
                <span className={styles.summaryValue}>
                  {formatCurrency(subtotalCents)}
                </span>
              </div>
            )}
            {parsedDiscountCents > 0 && (
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>Desconto</span>
                <span className={`${styles.summaryValue} ${styles.discount}`}>
                  − {formatCurrency(parsedDiscountCents)}
                </span>
              </div>
            )}
            {creditMarkupCents > 0 && (
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>
                  Acréscimo fiado ({markupPercentLabel}%)
                </span>
                <span className={styles.summaryValue}>
                  + {formatCurrency(creditMarkupCents)}
                </span>
              </div>
            )}
            <div className={`${styles.summaryRow} ${styles.summaryTotal}`}>
              <span className={styles.summaryLabel}>Total</span>
              <span className={styles.summaryValueTotal}>
                {formatCurrency(totalValueCents)}
              </span>
            </div>
          </div>
        )}

        {/* Fiado notice */}
        {isCreditType && (
          <div className={styles.notice}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ flexShrink: 0, marginTop: 1 }}
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            {type === "credit_sale" ? "Venda" : "Serviço"} registrado como{" "}
            <strong>fiado</strong> — recebimento pendente, vencendo em{" "}
            {dueDateCivil.split("-").reverse().join("/")}.
          </div>
        )}

        {/* Error */}
        {error && <div className={styles.error}>{error}</div>}

        {/* Actions */}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.btnCancel}
            onClick={handleClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className={styles.btnSubmit}
            disabled={
              loading ||
              (hasProducts && items.length === 0) ||
              (needsValue && !parsedValueCents)
            }
          >
            {loading
              ? "Processando…"
              : formLocked
              ? "Salvar correção"
              : isEditing
              ? "Atualizar Transação"
              : "Criar Transação"}
          </button>
        </div>
          </form>
        )}
      </div>
    </div>
  );
};
