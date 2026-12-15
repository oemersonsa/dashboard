import { normalizeMlApi, classifyMlCase } from "./returns-analysis-ml.calc.mjs";
// Compartilhado pelo navegador e pelo servidor. Nunca usa totais de vendas como
// prova de devolução nem transforma um valor solicitado em reembolso concluído.
export const MAX_RECORDS = 15000;
export const CATEGORIES = {
  completed: "Devolução física finalizada", refundOnly: "Apenas reembolso",
  returnedPending: "Retornada, pendente de validação", pending: "Em andamento",
  cancelled: "Solicitação cancelada/rejeitada", review: "Conferir / contestação"
};
export const normalized = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
// eslint-disable-next-line no-control-regex -- remoção intencional de caracteres de controle
const clean = (value, max = 300) => String(value ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max);
const empty = value => ["", "-", "n/a", "null"].includes(normalized(value));
function fail(message) { throw new Error(message); }
function object(value) { return value && typeof value === "object" && !Array.isArray(value); }
function integer(value, nullable = false, max = 1000000) {
  if (nullable && (value === null || value === undefined)) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > max) fail("Quantidade ou valor inválido na análise.");
  return value;
}
export function validDay(value) {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$|^2100-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function dateValue(value) {
  if (empty(value)) return "";
  const text = clean(value, 100).replace(" ", "T");
  if (!validDay(text.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(text)) fail("Data inválida na análise.");
  return text;
}
export function sanitizeNote(value) {
  let text = clean(value, 1500).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[contato omitido]")
    .replace(/https?:\/\/\S+/gi, "[link omitido]").replace(/\b\d[\d .()+/-]{7,}\d\b/g, "[número omitido]");
  text = text.replace(/(?:nome|comprador|cliente|endere[çc]o|rua|avenida|cpf|telefone|whatsapp)\s*[:=]\s*[^;\n]+/gi, "[dado pessoal omitido]");
  const pieces = text.split(/[,;.!\n]+/);
  const personal = pieces.findIndex(piece => /saude|doenca|cirurg|hospital|medic|faleceu|faleciment|problema familiar|meu sogro|minha sogra|gravidez/.test(normalized(piece)));
  if (personal >= 0) text = `${pieces.slice(0, personal).join(". ").trim()} [Detalhes pessoais omitidos]`.trim();
  return text.slice(0, 800);
}
function source(value = {}) {
  return { file: clean(value.file, 220).split(/[\\/]/).at(-1) || "Importação", sheet: clean(value.sheet, 80), row: integer(value.row ?? 1, false, 10000000),
    ...(value.kind === "api" && value.provider === "mercadoLivre" ? { kind: "api", provider: "mercadoLivre" } : {}) };
}
function id(value) { const result = clean(value, 121); if (!result || result.length > 120) fail("Registro sem identificador válido (até 120 caracteres)."); return result; }
function item(value) {
  if (!object(value)) fail("Item inválido na análise.");
  return { sku: clean(value.sku, 120), parentSku: clean(value.parentSku, 120), product: clean(value.product), variant: clean(value.variant, 160),
    quantity: integer(value.quantity, true), subtotalCents: integer(value.subtotalCents, true, 100000000000), row: integer(value.row ?? 1, false, 10000000),
    ...(value.itemId ? { itemId: clean(value.itemId, 40), variationId: clean(value.variationId, 40) } : {}) };
}
function items(value) {
  if (!Array.isArray(value) || value.length > 200) fail("Lista de itens inválida ou muito extensa.");
  return value.map(item).sort((a, b) => JSON.stringify([a.sku, a.product, a.variant]).localeCompare(JSON.stringify([b.sku, b.product, b.variant])));
}
export function normalizeData(input) {
  if (!object(input) || !["orders", "cases", "stats"].every(key => Array.isArray(input[key]))) fail("Base de análise inválida.");
  if (input.orders.length + input.cases.length + input.stats.length > MAX_RECORDS) fail("A base excede o limite de 15.000 registros por loja.");
  const orders = input.orders.map(row => {
    if (!object(row)) fail("Pedido inválido.");
    return { id: id(row.id), soldAt: dateValue(row.soldAt), paidAt: dateValue(row.paidAt), status: clean(row.status, 160),
      returnedQuantity: integer(row.returnedQuantity, true), items: items(row.items), source: source(row.source), ...(row.api ? { api: normalizeMlApi(row.api, true) } : {}) };
  });
  const cases = input.cases.map(row => {
    if (!object(row)) fail("Devolução inválida.");
    return { id: id(row.id), orderId: id(row.orderId), soldAt: dateValue(row.soldAt), refundAt: dateValue(row.refundAt),
      deliveredAt: dateValue(row.deliveredAt), startedAt: dateValue(row.startedAt), status: clean(row.status, 160),
      solution: clean(row.solution, 100), tracking: clean(row.tracking, 160), reason: empty(row.reason) ? "" : sanitizeNote(row.reason).slice(0, 500),
      note: sanitizeNote(row.note), dispute: empty(row.dispute) ? "" : sanitizeNote(row.dispute), sellerNote: sanitizeNote(row.sellerNote),
      refundCents: row.amountAmbiguous ? null : integer(row.refundCents, true, 100000000000), amountAmbiguous: Boolean(row.amountAmbiguous),
      items: items(row.items), source: source(row.source), ...(row.api ? { api: normalizeMlApi(row.api) } : {}) };
  });
  const stats = input.stats.map(row => {
    if (!object(row) || !validDay(row.date) || !["placed", "paid"].includes(row.view)) fail("Estatística inválida.");
    const result = { date: row.date, view: row.view, source: source(row.source) };
    for (const key of ["orders", "cancelledOrders", "returnedOrders"]) result[key] = integer(row[key]);
    for (const key of ["salesCents", "salesWithoutShopeeCents", "cancelledCents", "returnedCents"]) result[key] = integer(row[key], true, 100000000000);
    return result;
  });
  for (const [name, rows, key] of [["pedidos", orders, row => row.id], ["devoluções", cases, row => row.id], ["estatísticas", stats, row => `${row.view}:${row.date}`]]) {
    if (new Set(rows.map(key)).size !== rows.length) fail(`Há identificadores duplicados em ${name}. Confira os arquivos selecionados.`);
  }
  return { orders, cases, stats };
}
export function mergeData(current, incoming) {
  const data = {}; const changes = {}; const transitions = [];
  for (const kind of ["orders", "cases", "stats"]) {
    const key = row => kind === "stats" ? `${row.view}:${row.date}` : row.id;
    const map = new Map(current[kind].map(row => [key(row), row]));
    changes[kind] = { added: 0, updated: 0, unchanged: 0 };
    for (const row of incoming[kind]) {
      const old = map.get(key(row));
      const status = !old ? "added" : JSON.stringify(old) === JSON.stringify(row) ? "unchanged" : "updated";
      changes[kind][status]++;
      if (kind === "cases" && old && classifyCase(old) !== classifyCase(row)) transitions.push({ id: row.id, before: classifyCase(old), after: classifyCase(row) });
      map.set(key(row), row);
    }
    data[kind] = [...map.values()];
  }
  if (Object.values(data).reduce((sum, rows) => sum + rows.length, 0) > MAX_RECORDS) fail("A base excede o limite de 15.000 registros por loja.");
  return { data, changes, transitions };
}
export function classifyCase(row) {
  if (row.api?.provider === "mercadoLivre") return classifyMlCase(row);
  const status = normalized(row.status), solution = normalized(row.solution), tracking = normalized(row.tracking);
  if (/cancelad|rejeitad|negad|reject|cancelled|canceled/.test(status)) return "cancelled";
  if (!status || row.dispute || /nao.*receb|contest|disput/.test(normalized(row.sellerNote))) return "review";
  const approved = ["aprovada", "aprovado", "concluida", "concluido", "approved", "completed"].includes(status);
  const delivered = ["devolucao concluida", "retorno concluido", "entregue", "delivered"].includes(tracking) && Boolean(row.deliveredAt);
  if (approved && row.refundAt && ["apenas reembolso", "refund only", "reembolso sem retorno"].includes(solution)) return delivered ? "review" : "refundOnly";
  if (approved && row.refundAt && delivered && ["retorno e reembolso", "devolucao e reembolso", "return and refund"].includes(solution)) return "completed";
  if (/retornado|pendente validacao/.test(status) || delivered) return "returnedPending";
  if (/em devolucao|solicit|pendente|process|request|aprovad/.test(status)) return "pending";
  return "review";
}
export function reasonSuggestion(row) {
  if (row.api?.provider === "mercadoLivre") return row.reason || "Não informado pela API";
  const note = normalized(row.note), official = normalized(row.reason), tags = [];
  if (/nao serviu|ficou.{0,35}(grande|largo|pequeno|apertado|comprido)|tamanho.{0,25}nao/.test(note)) tags.push("Tamanho/caimento");
  if (/cor|tonalidade|paleta/.test(note) && /diferent|nao|mais|errad|paleta/.test(note)) tags.push("Cor/tonalidade");
  if (/modelo.{0,30}errad|modelo.{0,20}diferent|ombro so.{0,60}tomara que caia|tomara que caia.{0,60}ombro so/.test(note)) tags.push("Modelo diferente");
  const qualityText = note.replace(/(?:sem|nao).{0,35}defeito/g, "");
  if (/mancha|rasgad|descostur|costura.{0,25}feia|avari|quebrad|defeito/.test(qualityText)) tags.push("Qualidade/acabamento");
  if (/fora do prazo|depois do prazo|apos (?:o )?prazo|atras|passou.{0,30}data estimada/.test(note)) tags.push("Atraso");
  if (!tags.length && /fechecler|ziper|fechamento|fecho/.test(note)) tags.push("Fechamento: causa a confirmar");
  if (tags.length) return tags.join(" + ");
  if (/mudei de ideia|arrepend/.test(official)) return "Arrependimento/outros";
  if (/nao recebeu/.test(official)) return "Não recebimento";
  if (/produto.*errad/.test(official)) return "Produto diferente (motivo oficial)";
  if (note && !note.startsWith("[detalhes pessoais")) return "Insatisfação sem detalhe";
  return "Não informado";
}
const scopeId = row => `${row.platformKey || ""}:${row.shopKey || ""}`;
const recordId = row => `${scopeId(row)}:${row.id}`;
function selectedDate(row, basis, category) {
  if (basis === "sale") return row.soldAt;
  if (row.api?.provider === "mercadoLivre") return category === "completed" ? [row.api.closedAt, row.deliveredAt].sort().at(-1) : row.api.closedAt || row.deliveredAt || row.startedAt || row.soldAt;
  if (category === "completed") return [row.refundAt, row.deliveredAt].sort().at(-1);
  return row.refundAt || row.deliveredAt || row.startedAt || row.soldAt;
}
export function validateFilters(input = {}) {
  const from = input.from, to = input.to;
  if (!validDay(from) || !validDay(to) || from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 366) fail("Escolha um intervalo válido de até 367 dias.");
  return { from, to, basis: input.basis === "sale" ? "sale" : "completion", reasonMode: input.reasonMode === "official" ? "official" : "suggested",
    view: input.view === "paid" ? "paid" : "placed", category: Object.hasOwn(CATEGORIES, input.category) ? input.category : "all", q: clean(input.q, 120) };
}
export function analyzeReturns(data, input) {
  const filters = validateFilters(input), inside = value => Boolean(value) && value.slice(0, 10) >= filters.from && value.slice(0, 10) <= filters.to;
  const orders = new Map(data.orders.map(row => [recordId(row), row]));
  const all = data.cases.map(row => {
    const order = orders.get(`${scopeId(row)}:${row.orderId}`), category = classifyCase(row);
    const soldAt = row.soldAt || order?.soldAt || "";
    const candidate = { ...row, soldAt, category };
    const date = selectedDate(candidate, filters.basis, category);
    const matched = row.items.map(item => {
      const matches = order?.items.filter(other => item.itemId ? item.itemId === other.itemId && item.variationId === other.variationId : item.sku ? item.sku === other.sku : item.product && item.product === other.product && item.variant === other.variant) || [];
      return matches.length === 1 ? matches[0] : null;
    });
    const enrichedItems = row.items.map((item, index) => ({ ...item, parentSku: item.parentSku || matched[index]?.parentSku || "" }));
    return { ...candidate, items: enrichedItems, date, suggestedReason: reasonSuggestion(row), linkedOrder: Boolean(order), linkedItems: matched.filter(Boolean).length,
      linkedSource: order?.source || null };
  });
  const query = normalized(filters.q);
  const selected = all.filter(row => inside(row.date) && (!query || normalized([row.id, row.orderId, row.reason, row.suggestedReason, ...row.items.flatMap(item => [item.sku, item.parentSku, item.product, item.variant])].join(" ")).includes(query)));
  const grouped = Object.fromEntries(Object.keys(CATEGORIES).map(key => [key, selected.filter(row => row.category === key)]));
  const amount = rows => rows.length && rows.every(row => row.refundCents === null) ? null : rows.reduce((sum, row) => sum + (row.refundCents ?? 0), 0);
  const units = rows => rows.reduce((sum, row) => sum + row.items.reduce((n, item) => n + (item.quantity ?? 0), 0), 0);
  const rank = (rows, label) => {
    const map = new Map();
    for (const row of rows) {
      const key = label(row); if (!map.has(key)) map.set(key, { label: key, cases: 0, units: 0 });
      const item = map.get(key); item.cases++; item.units += units([row]);
    }
    return [...map.values()].sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label));
  };
  const products = new Map(), skus = new Map();
  for (const row of grouped.completed) {
    const seen = new Set(), seenSkus = new Set();
    for (const item of row.items) {
      const identity = item.parentSku ? `sku:${item.parentSku}` : item.itemId ? `listing:${item.itemId}` : item.product ? `name:${normalized(item.product)}` : `unknown:${item.sku || row.id}`;
      const key = `${scopeId(row)}:${identity}`, skuKey = `${scopeId(row)}:${item.sku || `unknown:${row.id}:${item.row}`}`;
      const metadata = { platformKey: row.platformKey || "", shopKey: row.shopKey || "", shopName: row.shopName || row.shopKey || "", product: item.product, cases: 0, units: 0, missingQuantity: false };
      if (!products.has(key)) products.set(key, { ...metadata, label: item.parentSku || item.product || item.itemId || item.sku || "Produto não identificado" });
      const group = products.get(key); if (!seen.has(key)) group.cases++;
      group.units += item.quantity ?? 0; group.missingQuantity ||= item.quantity === null; seen.add(key);
      if (!skus.has(skuKey)) skus.set(skuKey, { ...metadata, label: item.sku || "SKU não informado" });
      const sku = skus.get(skuKey); if (!seenSkus.has(skuKey)) sku.cases++;
      sku.units += item.quantity ?? 0; sku.missingQuantity ||= item.quantity === null; seenSkus.add(skuKey);
    }
  }
  const platforms = rank(grouped.completed, row => row.platformKey || "Plataforma");
  for (const platform of platforms) platform.refundCents = amount(grouped.completed.filter(row => row.platformKey === platform.label));
  const days = rank(grouped.completed, row => row.date.slice(0, 10)).sort((a, b) => a.label.localeCompare(b.label));
  // A conferência comercial não muda quando se busca um SKU/motivo/status.
  const statistics = data.stats.filter(row => row.view === filters.view && inside(row.date));
  const sumStat = key => statistics.length && statistics.some(row => row[key] !== null) ? statistics.reduce((sum, row) => sum + (row[key] ?? 0), 0) : null;
  const byOrderDate = row => inside(filters.view === "paid" ? row.paidAt : row.soldAt);
  const commercialOrders = data.orders.filter(byOrderDate);
  const cohortCases = all.filter(row => {
    const order = orders.get(`${scopeId(row)}:${row.orderId}`);
    return inside(filters.view === "paid" ? order?.paidAt : row.soldAt);
  });
  const dateRefunded = cohortCases.filter(row => row.refundAt);
  const scopesWithStats = new Set(statistics.map(scopeId)), availableDates = [...new Set(statistics.map(row => row.date))].sort();
  const scopeCoverage = [...scopesWithStats].map(scope => {
    const dates = new Set(statistics.filter(row => scopeId(row) === scope).map(row => row.date));
    return { scope, days: dates.size, from: [...dates].sort()[0], to: [...dates].sort().at(-1), complete: dates.size === (Date.parse(filters.to) - Date.parse(filters.from)) / 86400000 + 1 };
  });
  const expectedScopes = new Set([...data.cases, ...data.orders, ...data.stats].map(scopeId));
  const returnedMetric = sumStat("returnedCents"), detailedRefund = amount(dateRefunded);
  const apiOrders = commercialOrders.filter(row => row.api?.provider === "mercadoLivre" && row.api.currency === "BRL" && !row.api.split);
  return {
    filters, total: selected.length, groups: Object.fromEntries(Object.entries(grouped).map(([key, rows]) => [key, { cases: rows.length, orders: new Set(rows.map(row => `${scopeId(row)}:${row.orderId}`)).size, units: units(rows), missingQuantities: rows.filter(row => !row.items.length || row.items.some(item => item.quantity === null)).length, refundCents: amount(rows), missingAmounts: rows.filter(row => row.refundCents === null).length }])),
    products: [...products.values()].sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label)),
    skus: [...skus.values()].sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label)),
    reasons: rank(grouped.completed, row => filters.reasonMode === "official" ? row.reason || "Não informado no campo oficial" : row.suggestedReason),
    platforms, days, missingOrders: selected.filter(row => !row.linkedOrder).length,
    missingItems: selected.filter(row => row.linkedItems < row.items.length).length,
    unknownDates: all.filter(row => !row.date).length,
    records: selected.filter(row => filters.category === "all" || row.category === filters.category).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)),
    reconciliation: {
      api: { orders: apiOrders.length, salesCents: apiOrders.reduce((sum, row) => sum + row.items.reduce((n, item) => n + (item.subtotalCents ?? 0), 0), 0),
        cancelledOrders: apiOrders.filter(row => row.status === "cancelled").length,
        refundedCents: apiOrders.length && apiOrders.every(row => !row.api.refundsKnown) ? null : apiOrders.reduce((sum, row) => sum + (row.api.refundedCents ?? 0), 0), missingRefunds: apiOrders.filter(row => !row.api.refundsKnown).length },
      hasStats: Boolean(statistics.length), coverage: scopeCoverage, missingStatsScopes: [...expectedScopes].filter(scope => !scopesWithStats.has(scope)).length,
      missingStatsAmounts: statistics.filter(row => ["salesCents", "salesWithoutShopeeCents", "cancelledCents", "returnedCents"].some(key => row[key] === null)).length,
      availableFrom: availableDates[0] || "", availableTo: availableDates.at(-1) || "",
      reported: { orders: sumStat("orders"), salesCents: sumStat("salesCents"), salesWithoutShopeeCents: sumStat("salesWithoutShopeeCents"), cancelledOrders: sumStat("cancelledOrders"), cancelledCents: sumStat("cancelledCents"), returnedOrders: sumStat("returnedOrders"), returnedCents: returnedMetric },
      detailed: { orders: commercialOrders.length || (data.orders.length ? 0 : null), subtotalCents: commercialOrders.reduce((sum, row) => sum + row.items.reduce((n, item) => n + (item.subtotalCents ?? 0), 0), 0),
        cancelledOrders: commercialOrders.filter(row => /cancelad|cancelled|canceled/.test(normalized(row.status))).length,
        returnedOrders: commercialOrders.filter(row => (row.returnedQuantity ?? 0) > 0).length, refundDatedCases: dateRefunded.length,
        refundDatedCents: detailedRefund, missingRefundAmounts: dateRefunded.filter(row => row.refundCents === null).length },
      differenceCents: returnedMetric === null || detailedRefund === null ? null : returnedMetric - detailedRefund
    }
  };
}
