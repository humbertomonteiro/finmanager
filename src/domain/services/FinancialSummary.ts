import { civilInPeriod, type CivilPeriod } from "../civilDate";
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
  cashBalanceCents: number;
  // A receber (fiado em aberto, sobre todas as transações passadas)
  receivableCents: number;
  receivableCount: number;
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
  period?: CivilPeriod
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

  let productGrossProfitCents = 0;
  let serviceGrossProfitCents = 0;
  let salesWithoutCostSnapshot = 0;
  let servicesWithoutCost = 0;
  let productSaleCount = 0;
  let serviceCount = 0;
  let productRevenueForTicket = 0;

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
        serviceAccrualCents += t.valueCents;
        if (t.serviceCostCents !== undefined) {
          serviceGrossProfitCents += t.valueCents - t.serviceCostCents;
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
      else if (t.isCredit && t.isPaid) cashCreditReceivedCents += t.valueCents;
      else if (t.type === "aporte") capitalContributionsCents += t.valueCents;
      else if (t.type === "purchase" || t.type === "payment") {
        cashOutflowCents += t.valueCents;
      }
    }
  }

  const receivable = transactions.filter((t) => t.isCredit && !t.isPaid);
  const receivableCents = receivable.reduce((sum, t) => sum + t.valueCents, 0);

  const accrualRevenueCents =
    productAccrualBaseCents + creditMarkupCents + serviceAccrualCents;
  const cashInflowCents = cashSalesCents + cashServicesCents + cashCreditReceivedCents;
  const grossProfitCents =
    productGrossProfitCents + serviceGrossProfitCents + creditMarkupCents;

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
    cashBalanceCents: cashInflowCents + capitalContributionsCents - cashOutflowCents,
    receivableCents,
    receivableCount: receivable.length,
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
      serviceCount > 0 ? Math.round(serviceAccrualCents / serviceCount) : 0,
  };
}
