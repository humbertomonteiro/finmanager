import { CreditPayment } from "../entities/CreditPayment";
import type { MoneyPlace } from "../entities/MoneyTransfer";
import { OrderPayment } from "../entities/OrderPayment";
import type { PlaceRule } from "../entities/ShopSettings";
import { Transaction } from "../entities/Transaction";
import { normalizeNameKey } from "./fiado";
import {
  computePlaceBalances,
  effectivePlaceOf,
  placeOfMethod,
  type MoneyEntries,
  type PlaceBalances,
} from "./moneyPlaces";

/**
 * "Organizar lugares": classifica em lote os movimentos antigos cujo
 * lugar do dinheiro ficou "não informado" (forma de pagamento antiga
 * ou "outro").
 *
 * Serviço puro: coleta os movimentos de dinheiro, agrupa por sinais
 * da descrição (sem acentos, como nas buscas de cliente/produto),
 * sugere o lugar de cada grupo e prepara as atribuições em lote com
 * os valores anteriores — o que permite desfazer exatamente.
 *
 * Classificar é só classificação: valor, data e forma de pagamento
 * nunca mudam, então o total do Saldo em caixa fica igual e o
 * fechamento gravado de um dia não precisa ser reescrito.
 */

export type OrganizableKind = "transaction" | "creditPayment" | "orderPayment";

export interface OrganizableEntry {
  key: string;
  kind: OrganizableKind;
  /** ID do documento que recebe a classificação. */
  id: string;
  /** Dia em que o dinheiro se moveu (AAAA-MM-DD). */
  dateCivil: string;
  /** Título curto para a lista (descrição, cliente ou pedido). */
  title: string;
  /** Texto onde os sinais são procurados (descrição + cliente + itens). */
  searchText: string;
  /** Rótulo simples do tipo: "Venda", "Compra", "Fiado recebido"… */
  typeLabel: string;
  /** Movimento assinado: positivo entra, negativo sai. */
  signedCents: number;
  paymentMethod: string;
  /** Recebido legado de fiado, organizado pela venda. */
  legacyFiado?: boolean;
  transaction?: Transaction;
  creditPayment?: CreditPayment;
  orderPayment?: OrderPayment;
}

export interface OrganizeProgress {
  /** Todos os movimentos de dinheiro (com ou sem lugar). */
  totalMovements: number;
  /** Movimentos cujo lugar já é conhecido. */
  organizedCount: number;
  unorganizedCount: number;
  /** Líquido ainda sem lugar (entradas − saídas), em centavos. */
  unorganizedNetCents: number;
}

export interface PlaceSuggestion {
  place: MoneyPlace;
  /** Palavra-chave que disparou a sugestão (para a regra futura). */
  keyword: string;
  /** Motivo em linguagem simples. */
  reason: string;
}

export interface OrganizeGroup {
  id: string;
  title: string;
  reason: string;
  suggestedPlace: MoneyPlace | null;
  /** Palavra-chave do grupo, quando ele nasceu de um sinal da descrição. */
  keyword?: string;
  entries: OrganizableEntry[];
  count: number;
  /** Líquido do grupo (entradas − saídas), em centavos. */
  totalCents: number;
  /** Período coberto: primeiro e último dia (AAAA-MM-DD). */
  fromCivil: string;
  toCivil: string;
  /** 2–3 descrições de exemplo. */
  examples: string[];
}

export interface PlaceAssignment {
  kind: OrganizableKind;
  id: string;
  place: MoneyPlace;
  /** Classificação anterior (para desfazer exatamente). */
  previousPlace?: MoneyPlace;
  previousAssignedAt?: Date;
}

/**
 * Prévia do "começar do zero por Pix": tudo que hoje está sem lugar
 * vai para a Conta de uma vez; quem já tem lugar (forma explícita ou
 * classificação manual) não é tocado.
 */
export interface PixBaselinePreview {
  entries: OrganizableEntry[];
  assignments: PlaceAssignment[];
  /** Movimentos sem lugar que serão colocados na Conta. */
  movementCount: number;
  /** Documentos tocados (um documento pode ter mais de um movimento). */
  documentCount: number;
  /** Entradas sem lugar (positivo), em centavos. */
  inflowCents: number;
  /** Saídas sem lugar (positivo), em centavos. */
  outflowCents: number;
  /** Líquido sem lugar (entradas − saídas), em centavos. */
  netCents: number;
  /** Movimentos que já têm lugar e não serão alterados. */
  alreadyPlacedCount: number;
  /** Desses, os com forma de pagamento explícita (Pix/dinheiro/cartão). */
  explicitMethodCount: number;
  balancesBefore: PlaceBalances;
  balancesAfter: PlaceBalances;
}

// ── Sinais da descrição ───────────────────────────────────────────────

interface KeywordSignal {
  keywords: string[];
  place: MoneyPlace;
  reason: string;
  /** Palavra mostrada ao lembrar a regra ("pix", "cartão"…). */
  displayKeyword: string;
  /** Palavra gravada na regra futura. */
  ruleKeyword: string;
}

const KEYWORD_SIGNALS: KeywordSignal[] = [
  {
    keywords: ["pix", "transferencia", "ted"],
    place: "conta",
    reason: "A descrição menciona Pix ou transferência.",
    displayKeyword: "pix",
    ruleKeyword: "pix",
  },
  {
    keywords: ["cartao", "cartoes", "maquininha", "credito", "debito"],
    place: "maquininha",
    reason: "A descrição menciona cartão.",
    displayKeyword: "cartão",
    ruleKeyword: "cartao",
  },
  {
    keywords: ["dinheiro", "especie"],
    place: "gaveta",
    reason: "A descrição menciona dinheiro.",
    displayKeyword: "dinheiro",
    ruleKeyword: "dinheiro",
  },
  {
    keywords: ["boleto"],
    place: "conta",
    reason: "Boleto costuma sair da conta.",
    displayKeyword: "boleto",
    ruleKeyword: "boleto",
  },
];

function wordsOf(text: string): string[] {
  return normalizeNameKey(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * A palavra-chave casa quando alguma palavra do texto é igual a ela
 * (palavras curtas como "pix"/"ted") ou começa com ela ("cartao"
 * casa "cartao", "transferencia" casa "transferencias").
 */
function keywordMatches(words: string[], keyword: string): boolean {
  if (keyword.length <= 3) return words.includes(keyword);
  return words.some((word) => word.startsWith(keyword));
}

function signalForWords(words: string[]): KeywordSignal | null {
  for (const signal of KEYWORD_SIGNALS) {
    if (signal.keywords.some((keyword) => keywordMatches(words, keyword))) {
      return signal;
    }
  }
  return null;
}

/** Sugestão de lugar a partir de um texto (descrição), ou null. */
export function suggestPlaceForText(text: string): PlaceSuggestion | null {
  const signal = signalForWords(wordsOf(text));
  if (!signal) return null;
  return {
    place: signal.place,
    keyword: signal.ruleKeyword,
    reason: signal.reason,
  };
}

export interface PaymentSuggestion {
  method: "pix" | "dinheiro" | "cartao" | "outro";
  place: MoneyPlace;
  reason: string;
}

/**
 * Sugestão completa (forma + lugar) para um recebimento novo: primeiro
 * os sinais conhecidos da descrição; depois, as regras guardadas pela
 * usuária (que viram "outro" + lugar). A interface mostra a sugestão
 * e só aplica com um toque.
 */
export function paymentSuggestionForText(
  text: string,
  rules: PlaceRule[] = []
): PaymentSuggestion | null {
  const signal = suggestPlaceForText(text);
  if (signal) {
    const method =
      signal.keyword === "pix"
        ? "pix"
        : signal.keyword === "cartao"
          ? "cartao"
          : signal.keyword === "dinheiro"
            ? "dinheiro"
            : "outro";
    return { method, place: signal.place, reason: signal.reason };
  }
  const ruledPlace = placeFromRules(text, "outro", rules);
  if (ruledPlace) {
    return {
      method: "outro",
      place: ruledPlace,
      reason: "Uma regra guardada reconheceu esta descrição.",
    };
  }
  return null;
}

// ── Coleta dos movimentos ─────────────────────────────────────────────

const TYPE_LABELS: Record<string, string> = {
  sale: "Venda",
  service: "Serviço",
  aporte: "Aporte",
  purchase: "Compra",
  payment: "Pagamento",
};

const TYPE_PLURALS: Record<string, string> = {
  Venda: "Vendas",
  Serviço: "Serviços",
  Aporte: "Aportes",
  Compra: "Compras",
  Pagamento: "Pagamentos",
  "Fiado recebido": "Fiados recebidos",
  "Pedido recebido": "Pedidos recebidos",
};

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function transactionSearchText(t: Transaction): string {
  return [t.description ?? "", t.customerName ?? "", ...t.items.map((i) => i.name)]
    .join(" ")
    .trim();
}

function transactionTitle(t: Transaction): string {
  const itemNames = t.items.map((i) => i.name).filter(Boolean).join(", ");
  return (
    t.description?.trim() ||
    t.customerName?.trim() ||
    itemNames ||
    TYPE_LABELS[t.type] ||
    "Lançamento"
  );
}

/**
 * Todos os movimentos de dinheiro (mesma regra dos saldos por lugar):
 * vendas/serviços/aportes entram, compras/pagamentos saem, fiado e
 * pedidos contam no recebimento. Fiado ainda não recebido não é
 * movimento de dinheiro e fica fora.
 */
export function collectMoneyMovements(entries: MoneyEntries): OrganizableEntry[] {
  const movements: OrganizableEntry[] = [];

  for (const t of entries.transactions) {
    if (!t.id) continue;
    if (t.type === "sale" || t.type === "service" || t.type === "aporte") {
      movements.push({
        key: `tx-${t.id}`,
        kind: "transaction",
        id: t.id,
        dateCivil: t.dateCivil,
        title: transactionTitle(t),
        searchText: transactionSearchText(t),
        typeLabel: TYPE_LABELS[t.type],
        signedCents: t.valueCents,
        paymentMethod: t.paymentMethod,
        transaction: t,
      });
    } else if (t.type === "purchase" || t.type === "payment") {
      movements.push({
        key: `tx-${t.id}`,
        kind: "transaction",
        id: t.id,
        dateCivil: t.dateCivil,
        title: transactionTitle(t),
        searchText: transactionSearchText(t),
        typeLabel: TYPE_LABELS[t.type],
        signedCents: -t.valueCents,
        paymentMethod: t.paymentMethod,
        transaction: t,
      });
    }
  }

  const allocatedBySale = new Map<string, number>();
  for (const p of entries.creditPayments) {
    if (!p.isActive || !p.id) continue;
    movements.push({
      key: `credit-${p.id}`,
      kind: "creditPayment",
      id: p.id,
      dateCivil: p.dateCivil,
      title: p.customerName,
      searchText: [p.customerName, ...p.allocations.map((a) => a.description)]
        .join(" ")
        .trim(),
      typeLabel: "Fiado recebido",
      signedCents: p.amountCents,
      paymentMethod: p.paymentMethod,
      creditPayment: p,
    });
    for (const a of p.allocations) {
      allocatedBySale.set(
        a.transactionId,
        (allocatedBySale.get(a.transactionId) ?? 0) + a.amountCents
      );
    }
  }

  // Recebido legado sem registro de pagamento: organizado pela venda.
  for (const t of entries.transactions) {
    if (!t.isCredit || !t.id) continue;
    const legacyPaid = t.paidAmountCents - (allocatedBySale.get(t.id) ?? 0);
    if (legacyPaid <= 0 || !t.cashDateCivil) continue;
    movements.push({
      key: `legacy-${t.id}`,
      kind: "transaction",
      id: t.id,
      dateCivil: t.cashDateCivil,
      title: t.customerName?.trim() || transactionTitle(t),
      searchText: transactionSearchText(t),
      typeLabel: "Fiado recebido",
      signedCents: legacyPaid,
      paymentMethod: t.paymentMethod,
      legacyFiado: true,
      transaction: t,
    });
  }

  for (const p of entries.orderPayments) {
    if (!p.isActive || !p.id) continue;
    movements.push({
      key: `order-${p.id}`,
      kind: "orderPayment",
      id: p.id,
      dateCivil: p.dateCivil,
      title: p.orderTitle,
      searchText: `${p.orderTitle} ${p.customerName}`.trim(),
      typeLabel: "Pedido recebido",
      signedCents: p.amountCents,
      paymentMethod: p.paymentMethod,
      orderPayment: p,
    });
  }

  return movements.sort(
    (a, b) => b.dateCivil.localeCompare(a.dateCivil) || a.key.localeCompare(b.key)
  );
}

function movementPlace(movement: OrganizableEntry): MoneyPlace | "nao_informado" {
  const entity = movement.transaction ?? movement.creditPayment ?? movement.orderPayment;
  return effectivePlaceOf({
    moneyPlace: entity?.moneyPlace,
    paymentMethod: movement.paymentMethod,
  });
}

/** Movimentos ainda sem lugar (lugar efetivo "não informado"). */
export function collectUnorganized(entries: MoneyEntries): OrganizableEntry[] {
  return collectMoneyMovements(entries).filter(
    (movement) => movementPlace(movement) === "nao_informado"
  );
}

export function organizeProgress(entries: MoneyEntries): OrganizeProgress {
  const movements = collectMoneyMovements(entries);
  const unorganized = movements.filter(
    (movement) => movementPlace(movement) === "nao_informado"
  );
  return {
    totalMovements: movements.length,
    organizedCount: movements.length - unorganized.length,
    unorganizedCount: unorganized.length,
    unorganizedNetCents: unorganized.reduce((sum, m) => sum + m.signedCents, 0),
  };
}

/**
 * Prepara o baseline por Pix sem gravar nada: atribuições de todos os
 * movimentos "não informado" para a Conta, com os saldos de antes e
 * depois. Desfazer usa `restoreAssignments` com estas atribuições.
 */
export function pixBaselinePreview(entries: MoneyEntries): PixBaselinePreview {
  const movements = collectMoneyMovements(entries);
  const unorganized = movements.filter(
    (movement) => movementPlace(movement) === "nao_informado"
  );
  const assignments = planAssignments(unorganized, "conta");
  const balancesBefore = computePlaceBalances(entries);
  const balancesAfter = computePlaceBalances(applyAssignments(entries, assignments));
  return {
    entries: unorganized,
    assignments,
    movementCount: unorganized.length,
    documentCount: assignments.length,
    inflowCents: unorganized
      .filter((m) => m.signedCents > 0)
      .reduce((sum, m) => sum + m.signedCents, 0),
    outflowCents: unorganized
      .filter((m) => m.signedCents < 0)
      .reduce((sum, m) => sum - m.signedCents, 0),
    netCents: unorganized.reduce((sum, m) => sum + m.signedCents, 0),
    alreadyPlacedCount: movements.length - unorganized.length,
    explicitMethodCount: movements.filter(
      (m) => placeOfMethod(m.paymentMethod) !== "nao_informado"
    ).length,
    balancesBefore,
    balancesAfter,
  };
}

// ── Agrupamento ───────────────────────────────────────────────────────

function buildGroup(
  id: string,
  title: string,
  reason: string,
  suggestedPlace: MoneyPlace | null,
  keyword: string | undefined,
  entries: OrganizableEntry[]
): OrganizeGroup {
  const sorted = [...entries].sort((a, b) => b.dateCivil.localeCompare(a.dateCivil));
  const examples: string[] = [];
  for (const entry of sorted) {
    const text = entry.title.trim();
    if (text && !examples.includes(text)) examples.push(text);
    if (examples.length >= 3) break;
  }
  return {
    id,
    title,
    reason,
    suggestedPlace,
    keyword,
    entries: sorted,
    count: sorted.length,
    totalCents: sorted.reduce((sum, e) => sum + e.signedCents, 0),
    fromCivil: sorted[sorted.length - 1]?.dateCivil ?? "",
    toCivil: sorted[0]?.dateCivil ?? "",
    examples,
  };
}

/**
 * Agrupa os movimentos sem lugar:
 * 1. sinais fortes da descrição (Pix/transferência, cartão, dinheiro,
 *    boleto) — com lugar sugerido e palavra-chave para a regra futura;
 * 2. forma "outro", agrupada por tipo de lançamento;
 * 3. o restante, por tipo + mês, sem sugestão.
 */
export function groupUnorganized(unorganized: OrganizableEntry[]): OrganizeGroup[] {
  const keywordGroups = new Map<string, OrganizableEntry[]>();
  const outroGroups = new Map<string, OrganizableEntry[]>();
  const restGroups = new Map<string, OrganizableEntry[]>();

  for (const entry of unorganized) {
    const signal = signalForWords(wordsOf(entry.searchText));
    if (signal) {
      const list = keywordGroups.get(signal.ruleKeyword) ?? [];
      list.push(entry);
      keywordGroups.set(signal.ruleKeyword, list);
      continue;
    }
    if (entry.paymentMethod === "outro") {
      const list = outroGroups.get(entry.typeLabel) ?? [];
      list.push(entry);
      outroGroups.set(entry.typeLabel, list);
      continue;
    }
    const month = entry.dateCivil.slice(0, 7);
    const key = `${entry.typeLabel}|${month}`;
    const list = restGroups.get(key) ?? [];
    list.push(entry);
    restGroups.set(key, list);
  }

  const groups: OrganizeGroup[] = [];

  const signalByKeyword = new Map(KEYWORD_SIGNALS.map((s) => [s.ruleKeyword, s]));
  const keywordGroupList = [...keywordGroups.entries()]
    .map(([keyword, entries]) => {
      const signal = signalByKeyword.get(keyword)!;
      return buildGroup(
        `palavra-${keyword}`,
        `Descrição menciona “${signal.displayKeyword}”`,
        signal.reason,
        signal.place,
        keyword,
        entries
      );
    })
    .sort((a, b) => b.count - a.count);
  groups.push(...keywordGroupList);

  const outroGroupList = [...outroGroups.entries()]
    .map(([typeLabel, entries]) =>
      buildGroup(
        `outro-${typeLabel}`,
        `${TYPE_PLURALS[typeLabel] ?? typeLabel} marcados como “outro”`,
        "Estes lançamentos foram marcados como “outro”. Escolha onde o dinheiro ficou.",
        null,
        undefined,
        entries
      )
    )
    .sort((a, b) => b.count - a.count);
  groups.push(...outroGroupList);

  const restGroupList = [...restGroups.entries()]
    .map(([key, entries]) => {
      const [typeLabel, month] = key.split("|");
      const monthIndex = Number(month.slice(5, 7)) - 1;
      const monthName = MONTH_NAMES[monthIndex] ?? month;
      const year = month.slice(0, 4);
      return buildGroup(
        `sem-sinal-${key}`,
        `${TYPE_PLURALS[typeLabel] ?? typeLabel} de ${monthName} de ${year} sem pista`,
        "Sem pista na descrição — escolha onde o dinheiro ficou.",
        null,
        undefined,
        entries
      );
    })
    .sort((a, b) => b.toCivil.localeCompare(a.toCivil) || b.count - a.count);
  groups.push(...restGroupList);

  return groups;
}

// ── Atribuição em lote e desfazer (transformações puras) ─────────────

function previousOf(entry: OrganizableEntry): {
  previousPlace?: MoneyPlace;
  previousAssignedAt?: Date;
} {
  const entity = entry.transaction ?? entry.creditPayment ?? entry.orderPayment;
  return {
    previousPlace: entity?.moneyPlace,
    previousAssignedAt: entity?.placeAssignedAt,
  };
}

/**
 * Prepara as atribuições de um conjunto de movimentos para um lugar,
 * guardando a classificação anterior de cada documento (para
 * desfazer). Documentos repetidos (ex.: fiado legado e a venda)
 * entram uma vez só.
 */
export function planAssignments(
  entries: OrganizableEntry[],
  place: MoneyPlace
): PlaceAssignment[] {
  const seen = new Set<string>();
  const assignments: PlaceAssignment[] = [];
  for (const entry of entries) {
    const docKey = `${entry.kind}:${entry.id}`;
    if (seen.has(docKey)) continue;
    seen.add(docKey);
    assignments.push({
      kind: entry.kind,
      id: entry.id,
      place,
      ...previousOf(entry),
    });
  }
  return assignments;
}

function cloneTransactionWithPlace(
  transaction: Transaction,
  place: MoneyPlace | undefined,
  at: Date | undefined
): Transaction {
  const clone = new Transaction({
    ...transaction.toDTO(),
    moneyPlace: place,
    placeAssignedAt: place ? at : undefined,
  });
  return clone;
}

function cloneCreditPaymentWithPlace(
  payment: CreditPayment,
  place: MoneyPlace | undefined,
  at: Date | undefined
): CreditPayment {
  return new CreditPayment({
    ...payment.toDTO(),
    moneyPlace: place,
    placeAssignedAt: place ? at : undefined,
  });
}

function cloneOrderPaymentWithPlace(
  payment: OrderPayment,
  place: MoneyPlace | undefined,
  at: Date | undefined
): OrderPayment {
  return new OrderPayment({
    ...payment.toDTO(),
    moneyPlace: place,
    placeAssignedAt: place ? at : undefined,
  });
}

function mapEntries(
  entries: MoneyEntries,
  byDoc: Map<string, { place: MoneyPlace | undefined; at: Date | undefined }>
): MoneyEntries {
  return {
    transactions: entries.transactions.map((t) => {
      const change = t.id ? byDoc.get(`transaction:${t.id}`) : undefined;
      return change ? cloneTransactionWithPlace(t, change.place, change.at) : t;
    }),
    creditPayments: entries.creditPayments.map((p) => {
      const change = p.id ? byDoc.get(`creditPayment:${p.id}`) : undefined;
      return change ? cloneCreditPaymentWithPlace(p, change.place, change.at) : p;
    }),
    orderPayments: entries.orderPayments.map((p) => {
      const change = p.id ? byDoc.get(`orderPayment:${p.id}`) : undefined;
      return change ? cloneOrderPaymentWithPlace(p, change.place, change.at) : p;
    }),
    moneyTransfers: entries.moneyTransfers,
  };
}

/** Aplica as atribuições sobre uma cópia das entradas (sem gravar). */
export function applyAssignments(
  entries: MoneyEntries,
  assignments: PlaceAssignment[],
  at = new Date()
): MoneyEntries {
  const byDoc = new Map(
    assignments.map((a) => [`${a.kind}:${a.id}`, { place: a.place, at }])
  );
  return mapEntries(entries, byDoc);
}

/** Restaura exatamente a classificação anterior (desfazer). */
export function restoreAssignments(
  entries: MoneyEntries,
  assignments: PlaceAssignment[]
): MoneyEntries {
  const byDoc = new Map(
    assignments.map((a) => [
      `${a.kind}:${a.id}`,
      { place: a.previousPlace, at: a.previousAssignedAt },
    ])
  );
  return mapEntries(entries, byDoc);
}

// ── Regras para lançamentos futuros ───────────────────────────────────

/**
 * Lugar de uma regra futura para um texto, quando a forma de
 * pagamento ainda não define o lugar ("não informado"/"outro").
 * Sem regra casando, devolve undefined e nada muda.
 */
export function placeFromRules(
  text: string,
  paymentMethod: string | undefined,
  rules: PlaceRule[]
): MoneyPlace | undefined {
  if (paymentMethod !== "nao_informado" && paymentMethod !== "outro") {
    return undefined;
  }
  if (rules.length === 0) return undefined;
  const words = wordsOf(text);
  for (const rule of rules) {
    const keywordWords = wordsOf(rule.keyword);
    if (keywordWords.length === 0) continue;
    const matches = keywordWords.every((keyword) => keywordMatches(words, keyword));
    if (matches) return rule.place;
  }
  return undefined;
}

/**
 * Aplica a regra futura a um lançamento novo: sem forma conhecida e
 * com a palavra-chave na descrição, nasce classificado. Devolve o
 * próprio lançamento quando nenhuma regra casa.
 */
export function applyPlaceRuleToTransaction(
  transaction: Transaction,
  rules: PlaceRule[],
  at = new Date()
): Transaction {
  if (transaction.moneyPlace) return transaction;
  const place = placeFromRules(
    transactionSearchText(transaction),
    transaction.paymentMethod,
    rules
  );
  if (!place) return transaction;
  return cloneTransactionWithPlace(transaction, place, at);
}
