/**
 * Núcleo puro da migração para centavos (sem Firebase).
 *
 * Converte documentos legados (dinheiro em reais com decimais) para o
 * formato atual (centavos inteiros), espelhando as regras do app
 * (src/domain/money.ts e src/domain/entities/Transaction.ts):
 *  - conversão com arredondamento half-up sobre a representação decimal;
 *  - fiado: base = subtotal dos itens − desconto; total = base + 10%;
 *  - snapshot de custo das vendas antigas vem do custo atual do produto
 *    e é marcado como estimado (unitCostEstimated).
 */

export const CREDIT_MARKUP_PERCENTAGE = 10;

export function calculateMarkupCents(baseCents, percentage = CREDIT_MARKUP_PERCENTAGE) {
  if (baseCents <= 0) return 0;
  // Half-up com aritmética inteira: (base * pct + 50) / 100 arredondado p/ baixo.
  return Math.floor((baseCents * percentage + 50) / 100);
}

/**
 * Converte um valor legado (reais, possivelmente float) para centavos.
 * Retorna { cents, exact } — exact=false quando o valor tinha mais de
 * duas casas decimais e precisou ser arredondado.
 */
export function convertLegacyMoneyToCents(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const sign = value < 0 ? -1 : 1;
  let text = Math.abs(value).toString();
  let exponent = 0;
  if (text.includes("e") || text.includes("E")) {
    const [mantissa, exp] = text.split(/[eE]/);
    text = mantissa;
    exponent = parseInt(exp, 10);
  }
  const [intPartRaw, fracPartRaw = ""] = text.split(".");
  let digits = (intPartRaw + fracPartRaw).replace(/^0+(?=\d)/, "");
  let scale = fracPartRaw.length - exponent; // casas decimais efetivas
  if (scale < 0) {
    digits += "0".repeat(-scale);
    scale = 0;
  }
  // cents = digits * 10^(2-scale), com half-up quando scale > 2.
  let cents;
  let exact = true;
  if (scale <= 2) {
    cents = Number(digits) * 10 ** (2 - scale);
  } else {
    const keep = digits.length - (scale - 2);
    const kept = keep > 0 ? digits.slice(0, keep) : "0";
    const dropped = keep > 0 ? digits.slice(keep) : digits.padStart(scale - 2, "0");
    exact = /^0*$/.test(dropped);
    cents = Number(kept);
    if (dropped[0] >= "5") cents += 1;
  }
  return { cents: sign * cents, exact };
}

const CIVIL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converte Timestamp/ISO/Date para data civil (AAAA-MM-DD) em America/Fortaleza. */
export function toCivilDateString(value) {
  if (typeof value === "string" && CIVIL_DATE_RE.test(value)) return value;
  let date = null;
  if (value && typeof value.toDate === "function") date = value.toDate();
  else if (value && typeof value._seconds === "number") date = new Date(value._seconds * 1000);
  else if (value instanceof Date) date = value;
  else if (typeof value === "string") date = new Date(value);
  else if (typeof value === "number") date = new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isInt(value) {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/**
 * Transforma um produto legado. Retorna null se já está no formato atual.
 * `set` traz os campos novos; `remove` lista os campos legados a apagar.
 */
export function transformProduct(data) {
  const report = { nonExact: [], problems: [] };
  const set = {};
  const remove = [];

  const convertField = (centsField, legacyField) => {
    if (isInt(data[centsField])) return data[centsField];
    if (typeof data[legacyField] === "number") {
      const converted = convertLegacyMoneyToCents(data[legacyField]);
      if (!converted) {
        report.problems.push(`${legacyField} inválido: ${data[legacyField]}`);
        return null;
      }
      if (!converted.exact) {
        report.nonExact.push({ field: legacyField, from: data[legacyField], toCents: converted.cents });
      }
      return converted.cents;
    }
    return null;
  };

  const costPriceCents = convertField("costPriceCents", "costPrice");
  const salePriceCents = convertField("salePriceCents", "salePrice");
  if (costPriceCents === null || salePriceCents === null) {
    report.problems.push("preço de custo/venda ausente");
    return { set: null, remove, report };
  }
  if (costPriceCents < 0 || salePriceCents < 0) {
    report.problems.push("preço negativo");
    return { set: null, remove, report };
  }
  set.costPriceCents = costPriceCents;
  set.salePriceCents = salePriceCents;

  const lastSalePriceCents = convertField("lastSalePriceCents", "lastSalePrice");
  if (lastSalePriceCents !== null && lastSalePriceCents >= 0) {
    set.lastSalePriceCents = lastSalePriceCents;
  }

  for (const legacy of ["costPrice", "salePrice", "lastSalePrice"]) {
    if (legacy in data) remove.push(legacy);
  }

  const alreadyMigrated =
    remove.length === 0 &&
    data.costPriceCents === costPriceCents &&
    data.salePriceCents === salePriceCents &&
    (lastSalePriceCents === null || data.lastSalePriceCents === lastSalePriceCents);
  if (alreadyMigrated) return null;
  return { set, remove, report };
}

/** Custo em centavos de um produto (formato novo ou legado), ou null. */
export function productCostCents(data) {
  if (isInt(data?.costPriceCents)) return data.costPriceCents;
  if (typeof data?.costPrice === "number") {
    return convertLegacyMoneyToCents(data.costPrice)?.cents ?? null;
  }
  return null;
}

const VALID_TYPES = [
  "sale", "purchase", "aporte", "service", "payment",
  "credit_sale", "credit_service", "adjustment",
];
const VALID_PAYMENT_METHODS = ["pix", "dinheiro", "cartao", "fiado", "outro", "nao_informado"];

/**
 * Transforma uma transação legada. `productsById` mapeia id -> dados do
 * produto (para o snapshot de custo estimado das vendas antigas).
 */
export function transformTransaction(data, productsById = new Map()) {
  const report = {
    nonExact: [],
    problems: [],
    warnings: [],
    creditValueAdjusted: false,
    valueAdjusted: false,
    valueDeltaCents: 0,
    costBackfills: 0,
    missingProducts: [],
  };
  const set = {};
  const remove = [];

  if (!VALID_TYPES.includes(data.type)) {
    report.problems.push(`tipo desconhecido: ${data.type}`);
    return { set: null, remove, report };
  }

  const convert = (field, value) => {
    const converted = convertLegacyMoneyToCents(value);
    if (!converted) {
      report.problems.push(`${field} inválido: ${value}`);
      return null;
    }
    if (!converted.exact) {
      report.nonExact.push({ field, from: value, toCents: converted.cents });
    }
    return converted.cents;
  };

  // ── Itens ────────────────────────────────────────────────────────────────
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = [];
  for (const raw of rawItems) {
    const item = { ...raw };
    if (!isInt(item.unitPriceCents)) {
      if (typeof item.unitPrice === "number") {
        const cents = convert("items.unitPrice", item.unitPrice);
        if (cents === null) return { set: null, remove, report };
        item.unitPriceCents = cents;
      } else {
        report.problems.push("item sem preço");
        return { set: null, remove, report };
      }
    }
    delete item.unitPrice;

    if (!isInt(item.unitCostCents)) {
      if (data.type === "purchase") {
        item.unitCostCents = item.unitPriceCents;
      } else {
        const product = productsById.get(item.productId);
        const cost = product ? productCostCents(product) : null;
        if (cost !== null) {
          item.unitCostCents = cost;
          item.unitCostEstimated = true;
          report.costBackfills += 1;
        } else {
          report.missingProducts.push(item.productId);
          report.warnings.push(
            `produto ${item.productId} não encontrado: venda fica sem snapshot de custo`
          );
        }
      }
    }
    items.push(item);
  }
  set.items = items;

  const subtotalCents = items.reduce(
    (sum, item) => sum + (item.quantity ?? 0) * item.unitPriceCents,
    0
  );

  // ── Desconto ─────────────────────────────────────────────────────────────
  let discountCents = 0;
  if (isInt(data.discountCents)) discountCents = data.discountCents;
  else if (typeof data.discount === "number") {
    discountCents = convert("discount", data.discount);
    if (discountCents === null) return { set: null, remove, report };
  }
  set.discountCents = discountCents;

  // ── Valor / base / acréscimo ─────────────────────────────────────────────
  const legacyValueCents = isInt(data.valueCents)
    ? data.valueCents
    : typeof data.value === "number"
      ? convert("value", data.value)
      : null;
  if (legacyValueCents === null) {
    report.problems.push("valor ausente ou inválido");
    return { set: null, remove, report };
  }
  if (data.type !== "adjustment" && legacyValueCents <= 0) {
    report.problems.push("valor não positivo");
    return { set: null, remove, report };
  }

  let valueCents;
  let baseValueCents;
  let markupCents = 0;
  let markupApplied = false;

  if (data.type === "credit_sale" && items.length > 0) {
    baseValueCents = subtotalCents - discountCents;
    if (baseValueCents < 0) {
      report.problems.push("desconto maior que o subtotal");
      return { set: null, remove, report };
    }
    markupCents = calculateMarkupCents(baseValueCents);
    valueCents = baseValueCents + markupCents;
    markupApplied = true;
    if (valueCents !== legacyValueCents) report.creditValueAdjusted = true;
  } else if (data.type === "credit_sale" && data.markupApplied) {
    // Fiado sem itens cujo total já inclui o acréscimo.
    const base = Math.round(legacyValueCents / (1 + CREDIT_MARKUP_PERCENTAGE / 100));
    markupCents = calculateMarkupCents(base);
    baseValueCents = legacyValueCents - markupCents;
    valueCents = legacyValueCents;
    markupApplied = true;
  } else if (data.type === "credit_sale") {
    // Fiado sem itens e sem acréscimo: o valor é a base.
    baseValueCents = legacyValueCents;
    markupCents = calculateMarkupCents(baseValueCents);
    valueCents = baseValueCents + markupCents;
    markupApplied = true;
    report.creditValueAdjusted = true;
  } else if (items.length > 0 && (data.type === "sale" || data.type === "purchase")) {
    // Com itens, a base vem dos itens (subtotal − desconto): o preço
    // unitário convertido pode arredondar por unidade (ex.: 0.225 -> 23
    // centavos) e a soma dos itens pode diferir do total legado por
    // centavos. O app valida base == itens − desconto na leitura, então
    // os itens são a fonte da base; a diferença é reportada.
    baseValueCents = subtotalCents - discountCents;
    if (baseValueCents < 0) {
      report.problems.push("desconto maior que o subtotal");
      return { set: null, remove, report };
    }
    valueCents = baseValueCents;
    if (valueCents !== legacyValueCents) {
      report.valueAdjusted = true;
      report.valueDeltaCents = valueCents - legacyValueCents;
    }
  } else {
    valueCents = legacyValueCents;
    baseValueCents = valueCents;
  }

  set.valueCents = valueCents;
  set.baseValueCents = baseValueCents;
  set.markupCents = markupCents;
  set.markupApplied = markupApplied;

  if (isInt(data.serviceCostCents)) set.serviceCostCents = data.serviceCostCents;

  // ── Forma de pagamento ───────────────────────────────────────────────────
  if (VALID_PAYMENT_METHODS.includes(data.paymentMethod)) {
    set.paymentMethod = data.paymentMethod;
  } else {
    const isCredit = data.type === "credit_sale" || data.type === "credit_service";
    set.paymentMethod = isCredit && !data.isPaid ? "fiado" : "nao_informado";
  }

  // ── Datas civis ──────────────────────────────────────────────────────────
  const dateCivil = toCivilDateString(data.date);
  if (!dateCivil) {
    report.problems.push("data ausente ou inválida");
    return { set: null, remove, report };
  }
  set.date = dateCivil;
  if (data.paidAt) {
    const paidCivil = toCivilDateString(data.paidAt);
    if (paidCivil) set.paidAt = paidCivil;
  }

  for (const legacy of ["value", "discount"]) {
    if (legacy in data) remove.push(legacy);
  }

  const itemsChanged = rawItems.some(
    (raw, i) => JSON.stringify(raw) !== JSON.stringify(items[i])
  );
  const alreadyMigrated =
    remove.length === 0 &&
    !itemsChanged &&
    data.valueCents === valueCents &&
    data.baseValueCents === baseValueCents &&
    data.discountCents === discountCents &&
    data.markupCents === markupCents &&
    data.markupApplied === markupApplied &&
    data.paymentMethod === set.paymentMethod &&
    data.date === dateCivil;
  if (alreadyMigrated) return null;
  return { set, remove, report };
}

/** Problemas de formato em um produto já migrado (para o --check). */
export function checkProduct(data) {
  const problems = [];
  for (const legacy of ["costPrice", "salePrice", "lastSalePrice"]) {
    if (legacy in data) problems.push(`campo legado ${legacy} presente`);
  }
  if (!isInt(data.costPriceCents) || data.costPriceCents < 0) problems.push("costPriceCents inválido");
  if (!isInt(data.salePriceCents) || data.salePriceCents < 0) problems.push("salePriceCents inválido");
  return problems;
}

/** Problemas de formato em uma transação já migrada (para o --check). */
export function checkTransaction(data, productsById = new Map()) {
  const problems = [];
  const warnings = [];
  for (const legacy of ["value", "discount"]) {
    if (legacy in data) problems.push(`campo legado ${legacy} presente`);
  }
  if (!VALID_TYPES.includes(data.type)) problems.push(`tipo desconhecido: ${data.type}`);
  if (!isInt(data.valueCents)) problems.push("valueCents não é inteiro");
  else if (data.type !== "adjustment" && data.valueCents <= 0) problems.push("valueCents não positivo");
  if (!isInt(data.baseValueCents)) problems.push("baseValueCents não é inteiro");
  if (!isInt(data.discountCents)) problems.push("discountCents não é inteiro");
  if (!VALID_PAYMENT_METHODS.includes(data.paymentMethod)) problems.push("paymentMethod inválido");
  if (!toCivilDateString(data.date) || data.date !== toCivilDateString(data.date)) {
    problems.push("date não está no formato civil AAAA-MM-DD");
  }

  const items = Array.isArray(data.items) ? data.items : [];
  for (const item of items) {
    if ("unitPrice" in item) problems.push("item com unitPrice legado");
    if (!isInt(item.unitPriceCents)) problems.push("item sem unitPriceCents inteiro");
    if (!isInt(item.unitCostCents)) {
      if (productsById.has(item.productId)) {
        problems.push(`item do produto ${item.productId} sem snapshot de custo`);
      } else {
        warnings.push(`produto ${item.productId} não existe mais: item sem snapshot de custo`);
      }
    }
  }

  if (data.type === "credit_sale" && isInt(data.baseValueCents)) {
    const expectedMarkup = calculateMarkupCents(data.baseValueCents);
    if (data.markupCents !== expectedMarkup) {
      problems.push(`markupCents ${data.markupCents} difere do esperado ${expectedMarkup}`);
    }
    if (data.valueCents !== data.baseValueCents + expectedMarkup) {
      problems.push("total do fiado não inclui o acréscimo corretamente");
    }
    if (items.length > 0) {
      const subtotal = items.reduce((s, i) => s + (i.quantity ?? 0) * (i.unitPriceCents ?? 0), 0);
      if (data.baseValueCents !== subtotal - (data.discountCents ?? 0)) {
        problems.push("base do fiado difere de subtotal − desconto");
      }
    }
  }

  // Espelha as validações de leitura do app (Transaction.validate): um
  // documento que passa aqui não derruba a leitura no app.
  if (
    items.length > 0 &&
    (data.type === "sale" || data.type === "purchase") &&
    isInt(data.baseValueCents)
  ) {
    const subtotal = items.reduce((s, i) => s + (i.quantity ?? 0) * (i.unitPriceCents ?? 0), 0);
    if ((data.discountCents ?? 0) > subtotal) {
      problems.push("desconto maior que o subtotal");
    }
    if (data.baseValueCents !== subtotal - (data.discountCents ?? 0)) {
      problems.push("base difere de subtotal − desconto (app rejeita na leitura)");
    }
  }
  if (typeof data.date === "string" && typeof data.paidAt === "string" && data.paidAt < data.date) {
    problems.push("paidAt anterior à data do lançamento (app rejeita na leitura)");
  }
  return { problems, warnings };
}
