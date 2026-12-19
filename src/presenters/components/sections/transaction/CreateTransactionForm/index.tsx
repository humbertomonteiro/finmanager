// src/presenters/components/sections/transaction/CreateTransactionForm/index.tsx
// Painel de novo registro ('+'): grade de tipos, formulário por seções e
// rodapé fixo com o total ao vivo e Salvar sempre visível.
import React, { useState, useEffect, useMemo } from "react";
import { errorMessage } from "../../../../../utils/errorMessage";
import { useTransaction } from "../../../../contexts/TransactionContext";
import { useProduct } from "../../../../contexts/ProductContext";
import {
  Transaction,
  TransactionItem,
  TransactionType,
  type PaymentMethod,
} from "../../../../../domain/entities/Transaction";
import type { MoneyPlace } from "../../../../../domain/entities/MoneyTransfer";
import { endOfMonthCivil, todayCivilDate } from "../../../../../domain/civilDate";
import {
  calculateMarkupCents,
  moneyCentsToInput,
  parseMoneyToCents,
  tryParseMoneyToCents,
} from "../../../../../domain/money";
import type { ProductPriceUpdate } from "../../../../../domain/interfaces/TransactionRepositoryInterface";
import { formatCurrency } from "../../../../../utils/formatCurrency";
import { formatPercent } from "../../../../../utils/formatNumber";
import { Product } from "../../../../../domain/entities/Product";
import {
  ProductSearchInput,
  type NewProductInput,
} from "../../product/ProductSearchInput";
import { TransactionItemsList } from "../TransactionItemsList";
import { DateField } from "../../../shared/DateField";
import { PaymentPlaceField } from "../../../shared/PaymentPlaceField";
import {
  moneyPlaceForSelection,
  paymentSelectionError,
  type PaymentSelectionMethod,
} from "../../../shared/PaymentPlaceField/paymentSelection";
import { paymentSuggestionForText } from "../../../../../domain/services/organizePlaces";
import { ActiveViewProps, type EditingData } from "../../../../pages/Dashboard";
import styles from "./createTransactionForm.module.css";

import { CustomerSearchInput } from "../../customer/CustomerSearchInput";
import { useCustomer } from "../../../../contexts/CustomerContext";
import { useOrders } from "../../../../contexts/OrderContext";
import { CreateOrderForm } from "../../order/CreateOrderForm";
import { CreateProductForm } from "../../product/CreateProductForm";
import { rankRecentCustomerIds } from "../../../../../domain/services/customerSearch";
import { PricingAssistant } from "../../pricing/PricingAssistant";
import { laborCostCents } from "../../../../../domain/services/pricing";
import { rankRecentProductIds } from "../../../../../domain/services/productSearch";
import { useSettings } from "../../../../contexts/SettingsContext";
import { useClosing } from "../../../../contexts/ClosingContext";
import { CorrectionReasonField } from "../../closing/CorrectionReason";
import { Customer } from "../../../../../domain/entities/Customer";
import { IoClose } from "react-icons/io5";
import { FaClipboardList } from "react-icons/fa";
import { TbMoneybag, TbReportMoney } from "react-icons/tb";
import { IoCartOutline } from "react-icons/io5";
import {
  FaBox,
  FaHandshake,
  FaMoneyBillTransfer,
  FaPersonDigging,
  FaScrewdriverWrench,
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

/** Tipos do painel de novo registro: transações + pedido + produto. */
type RegisterType = TransactionType | "order" | "product";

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
    desc: "Produtos, recebe agora",
  },
  {
    value: "credit_sale",
    label: "Fiado",
    icon: <FaHandshake />,
    desc: "Produtos, pagar depois",
  },
  {
    value: "service",
    label: "Serviço",
    icon: <FaPersonDigging />,
    desc: "Serviço, recebe agora",
  },
  {
    value: "credit_service",
    label: "Serviço Fiado",
    icon: <FaScrewdriverWrench />,
    desc: "Serviço, pagar depois",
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
    value: "payment",
    label: "Pagamento",
    icon: <FaMoneyBillTransfer />,
    desc: "Saída de caixa",
  },
  {
    value: "product",
    label: "Produto",
    icon: <FaBox />,
    desc: "Cadastrar produto no estoque",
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
  const { products, fetchProducts, createProduct } = useProduct();
  const { customers, createCustomer } = useCustomer();
  const { orders } = useOrders();
  const { settings } = useSettings();
  const { isLocked, lockingClosing, fetchClosings } = useClosing();

  const [type, setType] = useState<RegisterType>("sale");
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [discount, setDiscount] = useState("");
  const [serviceCost, setServiceCost] = useState("");
  const [serviceHours, setServiceHours] = useState("");
  const [serviceMinutes, setServiceMinutes] = useState("");
  const [dateCivil, setDateCivil] = useState(presetDate ?? todayCivilDate());
  const [dueDateCivil, setDueDateCivil] = useState(
    endOfMonthCivil(presetDate ?? todayCivilDate())
  );
  const [correctionReasonInput, setCorrectionReasonInput] = useState(
    correctionReason ?? ""
  );
  const [dueTouched, setDueTouched] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentSelectionMethod>("");
  const [moneyPlace, setMoneyPlace] = useState<MoneyPlace | "">("");
  const [items, setItems] = useState<TransactionItem[]>([]);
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
  const isProductMode = !isEditing && type === "product";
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

  const recentProductIds = useMemo(
    () =>
      rankRecentProductIds(
        transactions.map((t) => ({
          productIds: t.items.map((item) => item.productId),
          dateKey: t.dateCivil,
        }))
      ),
    [transactions]
  );

  const handleCreateCustomer = async (
    name: string,
    phone?: string
  ): Promise<Customer> => {
    const customer = new Customer({ name, phone });
    const id = await createCustomer(customer);
    return new Customer({ ...customer.toDTO(), id });
  };

  const handleCreateProduct = async (
    input: NewProductInput
  ): Promise<Product> => {
    const product = new Product({
      name: input.name,
      code: 0,
      costPriceCents: input.costPriceCents,
      salePriceCents: input.salePriceCents,
      supplier: null,
      stock: input.stock,
    });
    const id = await createProduct(product);
    return new Product({ ...product.toDTO(), id });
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
  const markupPercentLabel = formatPercent(markupPercent, Number.isInteger(markupPercent) ? 0 : 1);

  // Forma de pagamento explícita: fiado ainda não recebido não tem
  // recebimento; todo o resto escolhe a forma e vê o lugar antes de salvar.
  const showPaymentField = !(isCreditType && !editingPaidCredit);
  const paymentError = showPaymentField
    ? paymentSelectionError(paymentMethod, moneyPlace)
    : null;
  const paymentSuggestion = useMemo(
    () =>
      paymentSuggestionForText(
        [description, selectedCustomer?.name ?? "", ...items.map((i) => i.name)].join(" "),
        settings.placeRules
      ),
    [description, selectedCustomer, items, settings.placeRules]
  );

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
      setPaymentMethod(
        transaction.paymentMethod === "pix" ||
          transaction.paymentMethod === "dinheiro" ||
          transaction.paymentMethod === "cartao" ||
          transaction.paymentMethod === "outro"
          ? transaction.paymentMethod
          : ""
      );
      setMoneyPlace(transaction.moneyPlace ?? "");
      setValue(
        moneyCentsToInput(transaction.baseValueCents + transaction.discountCents)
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
    setPaymentMethod("");
    setMoneyPlace("");
    // Mantém o cliente ao trocar entre tipos que registram cliente.
    if (!["sale", "credit_sale", "service", "credit_service"].includes(t)) {
      setSelectedCustomer(null);
    }
    setError("");
    setPriceUpdates({});
  };

  const handleProductSelect = (product: Product) => {
    const unitPriceCents = isSaleType
      ? product.salePriceCents
      : product.costPriceCents;
    const existing = items.findIndex((i) => i.productId === product.id);
    if (existing >= 0) {
      setItems((prev) =>
        prev.map((item, idx) =>
          idx === existing
            ? { ...item, quantity: item.quantity + 1 }
            : item
        )
      );
    } else {
      setItems((prev) => [
        {
          productId: product.id!,
          name: product.name,
          quantity: 1,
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

      if (paymentError) {
        throw new Error(
          type === "purchase" || type === "payment"
            ? paymentMethod === "outro"
              ? "Escolha de onde esse dinheiro saiu: Gaveta, Conta ou Maquininha."
              : "Escolha como você pagou: Pix, dinheiro, cartão ou outro."
            : paymentError
        );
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
        paymentMethod: showPaymentField
          ? (paymentMethod as PaymentMethod)
          : "fiado",
        moneyPlace: showPaymentField
          ? moneyPlaceForSelection(paymentMethod, moneyPlace)
          : undefined,
        placeAssignedAt:
          showPaymentField && moneyPlaceForSelection(paymentMethod, moneyPlace)
            ? new Date()
            : undefined,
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

  const panelTitle = isEditing
    ? "Editar transação"
    : isOrderMode
      ? "Novo pedido"
      : isProductMode
        ? "Novo produto"
        : "Novo registro";
  const panelSub = isEditing
    ? "Atualize os dados abaixo"
    : isOrderMode
      ? "Pedido da gráfica — o sinal libera a produção"
      : isProductMode
        ? "Cadastrar produto no estoque"
        : "Escolha o tipo e preencha os dados";

  const saveLabel = loading
    ? "Processando…"
    : formLocked
      ? "Salvar correção"
      : isEditing
        ? "Atualizar Transação"
        : "Criar Transação";

  return (
    <div className={styles.container}>
      <div className={styles.panelHeader}>
        <div>
          <div className={styles.panelTitle}>{panelTitle}</div>
          <div className={styles.panelSub}>{panelSub}</div>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={handleClose}
          aria-label="Fechar painel"
        >
          <IoClose aria-hidden />
        </button>
      </div>

      <div className={styles.body}>
        {/* Grade de tipos */}
        {!isEditing && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Tipo de registro</div>
            <div className={styles.typeGrid}>
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`${styles.typeCard} ${
                    type === opt.value ? styles.typeCardActive : ""
                  }`}
                  aria-pressed={type === opt.value}
                  onClick={() => handleTypeChange(opt.value)}
                >
                  <span className={styles.typeIcon}>{opt.icon}</span>
                  <span className={styles.typeLabel}>{opt.label}</span>
                  <span className={styles.typeDesc}>{opt.desc}</span>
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
        ) : isProductMode ? (
          <CreateProductForm
            embedded
            handleActiveView={handleActiveView}
            onClose={() => setType("sale")}
            onSaved={() => {
              if (onClose) onClose();
              handleActiveView("products");
            }}
          />
        ) : (
          <form onSubmit={handleSubmit} className={styles.innerForm}>
            {/* Cliente (+ vencimento do fiado logo em seguida) */}
            {hasCustomer && (
              <div className={styles.section}>
                <div className={styles.sectionTitle}>Cliente</div>
                <label className="fm-field-label" htmlFor="transaction-customer">
                  {isCreditType
                    ? "Cliente — obrigatório no fiado"
                    : "Cliente (opcional)"}
                </label>
                <CustomerSearchInput
                  customers={customers}
                  selectedCustomer={selectedCustomer}
                  onCustomerSelect={(c) => setSelectedCustomer(c)}
                  onCreateCustomer={handleCreateCustomer}
                  recentIds={recentCustomerIds}
                  placeholder="Buscar por nome ou telefone..."
                />
                {isCreditType && (
                  <div className={styles.fiadoBlock}>
                    <p className={styles.receiveLater}>
                      Receber depois — este lançamento entra como fiado
                      {markupApplies
                        ? `, com acréscimo de ${markupPercentLabel}`
                        : ""}
                      .
                    </p>
                    <div>
                      <label className="fm-field-label" htmlFor="fiado-due-date">
                        Vencimento do fiado *
                      </label>
                      <DateField
                        id="fiado-due-date"
                        value={dueDateCivil}
                        min={dateCivil}
                        onChange={(value) => {
                          setDueDateCivil(value);
                          setDueTouched(true);
                        }}
                        required
                      />
                      <p className="fm-hint">
                        Padrão: fim do mês da venda. Pode ajustar por venda.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Valor (aporte / serviço / pagamento) */}
            {needsValue && (
              <div className={styles.section}>
                <div className={styles.sectionTitle}>Valor</div>
                <div>
                  <label className="fm-field-label" htmlFor="transaction-value">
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
                    id="transaction-value"
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    required
                  />
                </div>
                {isServiceType && (
                  <>
                    <div>
                      <label className="fm-field-label" htmlFor="transaction-service-cost">
                        Custo do material (R$, opcional)
                      </label>
                      <input
                        id="transaction-service-cost"
                        type="text"
                        inputMode="decimal"
                        placeholder="Ex.: papel, tinta, encadernação"
                        value={serviceCost}
                        onChange={(e) => setServiceCost(e.target.value)}
                      />
                    </div>
                    <div className={styles.formRow}>
                      <div>
                        <label className="fm-field-label" htmlFor="transaction-service-hours">
                          Tempo de trabalho (horas)
                        </label>
                        <input
                          id="transaction-service-hours"
                          type="text"
                          inputMode="numeric"
                          placeholder="0"
                          value={serviceHours}
                          onChange={(e) => setServiceHours(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="fm-field-label" htmlFor="transaction-service-minutes">
                          Minutos
                        </label>
                        <input
                          id="transaction-service-minutes"
                          type="text"
                          inputMode="numeric"
                          placeholder="0"
                          value={serviceMinutes}
                          onChange={(e) => setServiceMinutes(e.target.value)}
                        />
                      </div>
                    </div>
                    {(() => {
                      const materialCents = tryParseMoneyToCents(serviceCost) ?? 0;
                      const minutes =
                        (Number(serviceHours) || 0) * 60 +
                        (Number(serviceMinutes) || 0);
                      const baseCents =
                        materialCents +
                        laborCostCents(minutes, settings.hourlyRateCents);
                      return baseCents > 0 ? (
                        <PricingAssistant
                          baseCostCents={baseCents}
                          currentPriceCents={tryParseMoneyToCents(value) ?? 0}
                          priceLabel="valor sugerido do serviço"
                          onApplyPrice={(cents) =>
                            setValue(moneyCentsToInput(cents))
                          }
                        />
                      ) : null;
                    })()}
                  </>
                )}
              </div>
            )}

            {/* Produtos */}
            {hasProducts && (
              <div className={styles.section}>
                <div className={styles.sectionTitle}>Produtos</div>
                <label className="fm-field-label">Buscar produto</label>
                <ProductSearchInput
                  products={products}
                  onProductSelect={handleProductSelect}
                  onCreateProduct={handleCreateProduct}
                  recentIds={recentProductIds}
                  type={type === "purchase" ? "purchase" : "sale"}
                  placeholder="Nome, código ou fornecedor…"
                />
                {items.length === 0 ? (
                  <p className="fm-hint">
                    Escolha um produto acima — ele entra com 1 unidade e você
                    ajusta a quantidade na lista. Se não existir, cadastre na
                    hora com "Novo produto".
                  </p>
                ) : (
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
                  <div className={styles.priceUpdateBlock}>
                    <div className={styles.priceUpdateTitle}>
                      Atualizar preços dos produtos
                    </div>
                    <p className="fm-hint">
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
                            <div>
                              <label
                                className="fm-field-label"
                                htmlFor={`price-cost-${item.productId}`}
                              >
                                Preço de custo (R$)
                              </label>
                              <input
                                id={`price-cost-${item.productId}`}
                                type="text"
                                inputMode="decimal"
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
                            <div>
                              <label
                                className="fm-field-label"
                                htmlFor={`price-sale-${item.productId}`}
                              >
                                Preço de venda (R$)
                              </label>
                              <input
                                id={`price-sale-${item.productId}`}
                                type="text"
                                inputMode="decimal"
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

            {/* Data e pagamento */}
            <div className={styles.section}>
              <div className={styles.sectionTitle}>Data e pagamento</div>
              <div className={styles.formRow}>
                <div>
                  <label className="fm-field-label" htmlFor="transaction-date">
                    Data do lançamento *
                  </label>
                  <DateField
                    id="transaction-date"
                    value={dateCivil}
                    max={todayCivilDate()}
                    onChange={(value) => {
                      setDateCivil(value);
                      if (!dueTouched && value) {
                        setDueDateCivil(endOfMonthCivil(value));
                      }
                    }}
                    required
                  />
                </div>
                <div>
                  {isCreditType && !editingPaidCredit ? (
                    <>
                      <span className="fm-field-label">Forma de pagamento</span>
                      <p className={styles.receiveLater}>
                        Fiado — receber depois
                        {dueDateCivil
                          ? `, vencendo em ${dueDateCivil.split("-").reverse().join("/")}`
                          : ""}
                        .
                      </p>
                    </>
                  ) : (
                    <>
                      <PaymentPlaceField
                        id="payment-method"
                        label={
                          editingPaidCredit
                            ? "Recebido via *"
                            : type === "purchase" || type === "payment"
                              ? "Como você pagou? *"
                              : "Como o dinheiro entrou? *"
                        }
                        method={paymentMethod}
                        onMethodChange={setPaymentMethod}
                        moneyPlace={moneyPlace}
                        onMoneyPlaceChange={setMoneyPlace}
                        direction={
                          type === "purchase" || type === "payment" ? "out" : "in"
                        }
                        suggestion={paymentSuggestion}
                      />
                      {isEditing && transaction!.paymentMethod === "nao_informado" && (
                        <p className="fm-hint">
                          Registro antigo sem forma: escolha agora para ficar
                          certinho.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
              {editingPaidCredit && (
                <p className="fm-hint">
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

            {/* Desconto e descrição */}
            <div className={styles.section}>
              <div className={styles.sectionTitle}>Detalhes</div>
              {["sale", "credit_sale", "purchase", "service", "credit_service"].includes(type) && (
                <div>
                  <label className="fm-field-label" htmlFor="transaction-discount">
                    Desconto (R$)
                  </label>
                  <input
                    id="transaction-discount"
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className="fm-field-label" htmlFor="transaction-description">
                  Descrição (opcional)
                </label>
                <textarea
                  id="transaction-description"
                  placeholder="Anotações sobre a transação..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </div>
            </div>

            {/* Rodapé fixo: total ao vivo + Salvar */}
            <div className={styles.footer}>
              {error && (
                <p className="fm-feedback fm-feedback-error" role="alert">
                  {error}
                </p>
              )}
              <div className={styles.summary}>
                {hasProducts && items.length > 0 && (
                  <div className="fm-kv">
                    <span className="fm-kv-label">Subtotal</span>
                    <span className="fm-kv-value">
                      {formatCurrency(subtotalCents)}
                    </span>
                  </div>
                )}
                {parsedDiscountCents > 0 && (
                  <div className="fm-kv">
                    <span className="fm-kv-label">Desconto</span>
                    <span className="fm-kv-value">
                      − {formatCurrency(parsedDiscountCents)}
                    </span>
                  </div>
                )}
                {creditMarkupCents > 0 && (
                  <div className="fm-kv">
                    <span className="fm-kv-label">
                      Acréscimo fiado ({markupPercentLabel})
                    </span>
                    <span className="fm-kv-value">
                      + {formatCurrency(creditMarkupCents)}
                    </span>
                  </div>
                )}
                <div className={`fm-kv ${styles.summaryTotal}`}>
                  <span className="fm-kv-label">
                    <strong>Total</strong>
                  </span>
                  <span className={styles.summaryTotalValue}>
                    {formatCurrency(totalValueCents)}
                  </span>
                </div>
              </div>
              <div className={styles.footerActions}>
                <button
                  type="button"
                  className="fm-btn fm-btn-ghost"
                  onClick={handleClose}
                  disabled={loading}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="fm-btn fm-btn-primary"
                  disabled={
                    loading ||
                    (hasProducts && items.length === 0) ||
                    (needsValue && !parsedValueCents) ||
                    paymentError !== null
                  }
                >
                  {saveLabel}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
