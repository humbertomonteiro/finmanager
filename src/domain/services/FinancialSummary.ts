import { civilInPeriod, type CivilPeriod } from "../civilDate";
import type { CreditPayment } from "../entities/CreditPayment";
import type { GraphicOrder } from "../entities/GraphicOrder";
import type { OrderPayment } from "../entities/OrderPayment";
import type { Transaction } from "../entities/Transaction";

/**
 * Números honestos: caixa × competência.
 *
 * - Competência (accrual): reconhece pela data da venda/serviço,
 *   incluindo fiado ainda não recebido. Aporte nunca é receita.
 * - Caixa (cash): reconhece pela data em que o dinheiro se move —
 *   fiado só entra no caixa na data do recebimento (`paidAt`).
 * - Lucro bruto: produtos usam o snapshot de custo gravado na venda;
 *   serviços só entram no lucro quando o custo foi informado
 *   (sem custo informado, o lucro é desconhecido — nunca 100%).
 * - Pedidos da gráfica: a competência reconhece o total na data da
 *   entrega; pedido cancelado reconhece o sinal retido na data do
 *   cancelamento (material/tempo já gasto). O caixa reconhece cada
 *   pagamento (sinal e saldo) na sua data. Sem custo informado, o
 *   pedido fica fora do lucro, como os serviços.
 */

export interface FinancialSummary {
  // Competência
  accrualRevenueCents: number;
  productAccrualBaseCents: number;
  serviceAccrualCents: number;
  creditMarkupCents: number;
  accrualExpensesCents: number;
  // Caixa
  cashInflowCents: number;
  cashSalesCents: number;
  cashServicesCents: number;
  cashCreditReceivedCents: number;
  capitalContributionsCents: number;
  cashOutflowCents: number;
  /** Quebra das saídas de caixa: compras de mercadoria × pagamentos. */
  cashPurchasesCents: number;
  cashPaymentsCents: number;
  cashBalanceCents: number;
  // A receber (fiado em aberto, sobre todas as transações passadas)
  receivableCents: number;
  receivableCount: number;
  // Pedidos da gráfica
  orderAccrualCents: number;
  orderRetainedCents: number;
  cashOrderReceivedCents: number;
  orderReceivableCents: number;
  orderReceivableCount: number;
  orderGrossProfitCents: number;
  ordersWithoutCost: number;
  orderCount: number;
  orderTicketCents: number;
  // Lucro
  productGrossProfitCents: number;
  serviceGrossProfitCents: number;
  grossProfitCents: number;
  grossMarginPercent: number;
  salesWithoutCostSnapshot: number;
  servicesWithoutCost: number;
  // Tickets e contagens (competência)
  productSaleCount: number;
  serviceCount: number;
  productTicketCents: number;
  serviceTicketCents: number;
}

function isProductSale(t: Transaction): boolean {
  return t.type === "sale" || t.type === "credit_sale";
}

function isServiceSale(t: Transaction): boolean {
  return t.type === "service" || t.type === "credit_service";
}

export function summarizeTransactions(
  transactions: Transaction[],
  period?: CivilPeriod,
  creditPayments: CreditPayment[] = [],
  orders: GraphicOrder[] = [],
  orderPayments: OrderPayment[] = []
): FinancialSummary {
  let productAccrualBaseCents = 0;
  let serviceAccrualCents = 0;
  let creditMarkupCents = 0;
  let accrualExpensesCents = 0;

  let cashSalesCents = 0;
  let cashServicesCents = 0;
  let cashCreditReceivedCents = 0;
  let capitalContributionsCents = 0;
  let cashOutflowCents = 0;
  let cashPurchasesCents = 0;
  let cashPaymentsCents = 0;

  let productGrossProfitCents = 0;
  let serviceGrossProfitCents = 0;
  let salesWithoutCostSnapshot = 0;
  let servicesWithoutCost = 0;
  let productSaleCount = 0;
  let serviceCount = 0;
  let productRevenueForTicket = 0;
  let serviceRevenueForTicket = 0;

  for (const t of transactions) {
    const inAccrualPeriod = civilInPeriod(t.dateCivil, period);
    const cashDate = t.cashDateCivil;
    const inCashPeriod = cashDate !== null && civilInPeriod(cashDate, period);

    if (inAccrualPeriod) {
      if (isProductSale(t)) {
        productSaleCount += 1;
        productAccrualBaseCents += t.baseValueCents;
        creditMarkupCents += t.markupCents;
        productRevenueForTicket += t.valueCents;

        const items = t.items;
        const hasAllCosts =
          items.length > 0 && items.every((item) => item.unitCostCents !== undefined);
        if (hasAllCosts) {
          const costCents = items.reduce(
            (sum, item) => sum + item.quantity * (item.unitCostCents ?? 0),
            0
          );
          productGrossProfitCents += t.baseValueCents - costCents;
        } else {
          salesWithoutCostSnapshot += 1;
        }
      } else if (isServiceSale(t)) {
        serviceCount += 1;
        // Competência do serviço é a base; o acréscimo de fiado é receita
        // financeira separada (sem custo), como nos produtos.
        serviceAccrualCents += t.baseValueCents;
        creditMarkupCents += t.markupCents;
        serviceRevenueForTicket += t.valueCents;
        if (t.serviceCostCents !== undefined) {
          serviceGrossProfitCents += t.baseValueCents - t.serviceCostCents;
        } else {
          servicesWithoutCost += 1;
        }
      } else if (t.type === "purchase" || t.type === "payment") {
        accrualExpensesCents += t.valueCents;
      }
      // aporte: capital, nunca receita nem despesa de competência.
    }

    if (inCashPeriod) {
      if (t.type === "sale") cashSalesCents += t.valueCents;
      else if (t.type === "service") cashServicesCents += t.valueCents;
      // Fiado entra no caixa pelos pagamentos (abaixo), nunca pelo total.
      else if (t.type === "aporte") capitalContributionsCents += t.valueCents;
      else if (t.type === "purchase") {
        cashOutflowCents += t.valueCents;
        cashPurchasesCents += t.valueCents;
      } else if (t.type === "payment") {
        cashOutflowCents += t.valueCents;
        cashPaymentsCents += t.valueCents;
      }
    }
  }

  // Caixa do fiado: cada pagamento ativo conta na sua data. Recebido
  // legado sem registro de pagamento (fiado pago antes desta etapa)
  // conta pelo saldo recebido na data do último recebimento.
  const activePayments = creditPayments.filter((p) => p.isActive);
  const allocatedBySale = new Map<string, number>();
  for (const payment of activePayments) {
    if (civilInPeriod(payment.dateCivil, period)) {
      cashCreditReceivedCents += payment.amountCents;
    }
    for (const allocation of payment.allocations) {
      allocatedBySale.set(
        allocation.transactionId,
        (allocatedBySale.get(allocation.transactionId) ?? 0) + allocation.amountCents
      );
    }
  }
  for (const t of transactions) {
    if (!t.isCredit) continue;
    const allocated = t.id ? allocatedBySale.get(t.id) ?? 0 : 0;
    const legacyPaid = t.paidAmountCents - allocated;
    if (legacyPaid <= 0) continue;
    const cashDate = t.cashDateCivil;
    if (cashDate !== null && civilInPeriod(cashDate, period)) {
      cashCreditReceivedCents += legacyPaid;
    }
  }

  const receivable = transactions.filter((t) => t.isCredit && t.remainingCents > 0);
  const receivableCents = receivable.reduce((sum, t) => sum + t.remainingCents, 0);

  // Pedidos da gráfica: competência na entrega (total) ou no
  // cancelamento (sinal retido); caixa em cada pagamento ativo.
  let orderAccrualCents = 0;
  let orderRetainedCents = 0;
  let orderGrossProfitCents = 0;
  let ordersWithoutCost = 0;
  let orderCount = 0;
  let orderRevenueForTicket = 0;
  for (const order of orders) {
    if (order.status === "entregue" && order.deliveredAtCivil) {
      if (!civilInPeriod(order.deliveredAtCivil, period)) continue;
      orderCount += 1;
      orderAccrualCents += order.totalCents;
      orderRevenueForTicket += order.totalCents;
      if (order.costCents !== undefined) {
        orderGrossProfitCents += order.totalCents - order.costCents;
      } else {
        ordersWithoutCost += 1;
      }
    } else if (order.status === "cancelado" && order.cancelledAtCivil) {
      if (!civilInPeriod(order.cancelledAtCivil, period)) continue;
      if (order.paidAmountCents > 0) {
        orderRetainedCents += order.paidAmountCents;
        if (order.costCents !== undefined) {
          orderGrossProfitCents += order.paidAmountCents - order.costCents;
        } else {
          ordersWithoutCost += 1;
        }
      }
    }
  }
  let cashOrderReceivedCents = 0;
  for (const payment of orderPayments) {
    if (!payment.isActive) continue;
    if (civilInPeriod(payment.dateCivil, period)) {
      cashOrderReceivedCents += payment.amountCents;
    }
  }
  const openOrders = orders.filter((o) => o.isOpen && o.remainingCents > 0);
  const orderReceivableCents = openOrders.reduce(
    (sum, o) => sum + o.remainingCents,
    0
  );

  const accrualRevenueCents =
    productAccrualBaseCents +
    creditMarkupCents +
    serviceAccrualCents +
    orderAccrualCents +
    orderRetainedCents;
  const cashInflowCents =
    cashSalesCents + cashServicesCents + cashCreditReceivedCents + cashOrderReceivedCents;
  const grossProfitCents =
    productGrossProfitCents +
    serviceGrossProfitCents +
    creditMarkupCents +
    orderGrossProfitCents;

  return {
    accrualRevenueCents,
    productAccrualBaseCents,
    serviceAccrualCents,
    creditMarkupCents,
    accrualExpensesCents,
    cashInflowCents,
    cashSalesCents,
    cashServicesCents,
    cashCreditReceivedCents,
    capitalContributionsCents,
    cashOutflowCents,
    cashPurchasesCents,
    cashPaymentsCents,
    cashBalanceCents: cashInflowCents + capitalContributionsCents - cashOutflowCents,
    receivableCents,
    receivableCount: receivable.length,
    orderAccrualCents,
    orderRetainedCents,
    cashOrderReceivedCents,
    orderReceivableCents,
    orderReceivableCount: openOrders.length,
    orderGrossProfitCents,
    ordersWithoutCost,
    orderCount,
    orderTicketCents:
      orderCount > 0 ? Math.round(orderRevenueForTicket / orderCount) : 0,
    productGrossProfitCents,
    serviceGrossProfitCents,
    grossProfitCents,
    grossMarginPercent:
      accrualRevenueCents > 0 ? (grossProfitCents / accrualRevenueCents) * 100 : 0,
    salesWithoutCostSnapshot,
    servicesWithoutCost,
    productSaleCount,
    serviceCount,
    productTicketCents:
      productSaleCount > 0 ? Math.round(productRevenueForTicket / productSaleCount) : 0,
    serviceTicketCents:
      serviceCount > 0 ? Math.round(serviceRevenueForTicket / serviceCount) : 0,
  };
}

/**
 * Despesas do período em caixa: compras e pagamentos mais as taxas da
 * maquininha já descontadas nas liquidações do período. É o mesmo total
 * das "Saídas" das Métricas de Transações — as telas fecham entre si.
 */
export function periodExpensesCents(
  summary: FinancialSummary,
  periodFeesCents: number
): number {
  return summary.cashOutflowCents + periodFeesCents;
}

/**
 * Líquido do período (caixa): recebido − despesas. Aporte é capital e
 * fica fora do líquido; somando os aportes chega-se ao "Saldo do
 * período" das Métricas (cashBalanceCents − taxas).
 */
export function periodNetCents(
  summary: FinancialSummary,
  periodFeesCents: number
): number {
  return summary.cashInflowCents - periodExpensesCents(summary, periodFeesCents);
}
