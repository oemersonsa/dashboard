const crypto = require("node:crypto");
const { queryOne, queryAll, withTransaction } = require("../db");
const { calculate, COST_FIELDS, known } = require("./order-margin.calc");

const { fail } = require("../utils/fail");
const { nextVersionIso } = require("../utils/dates");
const parse = value => value ? JSON.parse(value) : {};
const MAX_ORDERS = 15000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLATFORM_KEY = /^[a-z0-9][a-z0-9_-]{0,99}$/i;
const DEFAULT_PLATFORM = "mercado-livre";

function validPlatformKey(value) {
  const key = String(value ?? "").trim().toLocaleLowerCase("pt-BR");
  return PLATFORM_KEY.test(key) && !["__proto__", "constructor", "prototype"].includes(key) ? key : null;
}

// Presets de tarifa por plataforma, os mesmos da calculadora. Eles vivem no
// cliente normalizado, mas podem nunca ter sido salvos no servidor (ex.: logo
// após importar a primeira planilha); sem este fallback, a tarifa padrão não
// preencheria os pedidos e tudo ficaria pendente.
const PLATFORM_FEE_PRESETS = {
  "mercado-livre": { commissionRate: 12, transactionRate: 0, fixedFee: 6.5, extraShippingCost: 0, sourceType: "estimated" },
  shopee: { commissionRate: 20, transactionRate: 0, fixedFee: 4, extraShippingCost: 0, sourceType: "estimated",
    feeTiers: [
      { min: 0, max: 7.99, commissionRate: 50, fixedFee: 0 },
      { min: 8, max: 79.99, commissionRate: 20, fixedFee: 4 },
      { min: 80, max: 99.99, commissionRate: 14, fixedFee: 16 },
      { min: 100, max: 199.99, commissionRate: 14, fixedFee: 20 },
      { min: 200, max: null, commissionRate: 14, fixedFee: 26 }
    ] },
  shein: { commissionRate: 16, transactionRate: 0, fixedFee: 0, extraShippingCost: 0, sourceType: "estimated" },
  magalu: { commissionRate: 16, transactionRate: 0, fixedFee: 0, extraShippingCost: 0, sourceType: "estimated" },
  "nuvem-shop": { commissionRate: 0.7, transactionRate: 0, fixedFee: 0, extraShippingCost: 0, sourceType: "estimated" },
  tiktok: { commissionRate: 6, transactionRate: 6, fixedFee: 4, extraShippingCost: 0, sourceType: "estimated" },
  kwai: { commissionRate: 20, transactionRate: 0, fixedFee: 4, extraShippingCost: 0, sourceType: "estimated" }
};

function profileWithPreset(platformKey, saved) {
  const preset = PLATFORM_FEE_PRESETS[platformKey];
  if (!preset) return saved || null;
  if (!saved || typeof saved !== "object") return { ...preset };
  if (saved.sourceType === "custom") return saved;
  return { ...preset, ...saved,
    feeTiers: Array.isArray(saved.feeTiers) && saved.feeTiers.length ? saved.feeTiers : preset.feeTiers || [] };
}

async function pricingFor(user) {
  const row = await queryOne("SELECT pricing_json FROM app_settings WHERE user_id = ?", [user]);
  const pricing = parse(row?.pricing_json);
  const savedProfiles = pricing?.profiles && typeof pricing.profiles === "object" ? pricing.profiles : {};
  const profiles = {};
  for (const key of new Set([...Object.keys(PLATFORM_FEE_PRESETS), ...Object.keys(savedProfiles)])) {
    profiles[key] = profileWithPreset(key, savedProfiles[key]);
  }
  return { products: pricing?.products || [], profiles };
}

function marginSource() {
  const value = String(process.env.OM_MARGIN_SOURCE || "calc").toLocaleLowerCase("pt-BR");
  return ["view", "compare"].includes(value) ? value : "calc";
}

const divergencesLogged = new Set();

// Resultado a partir das colunas materiais (mesma fórmula da view
// v_order_margin): usado quando OM_MARGIN_SOURCE=view/compare e a linha
// já foi materializada (F2). Devolve null quando não há colunas.
function calculationFromMaterialized(row, order, settings, profile, fallback) {
  if (row.gross_cents === null || row.gross_cents === undefined) return null;
  const flexCents = /^mercado-livre/i.test(String(order?.platformKey || "")) && Number(profile?.flexShippingCost) > 0
    ? Math.round(Number(profile.flexShippingCost) * 100) : null;
  const costs = {
    feeCents: row.fee_cents, shippingCents: row.shipping_cents === 0 && flexCents ? flexCents : row.shipping_cents,
    productCostCents: row.product_cents, packagingCents: row.packaging_cents,
    taxCents: row.tax_cents, otherCents: known(row.other_cents) ? row.other_cents : 0,
    adsCents: row.ads_cents, affiliateCents: row.affiliate_cents,
    productRefundCents: row.product_refund_cents
  };
  const missing = Object.entries(costs).filter(([, value]) => value === null || value === undefined)
    .map(([field]) => field);
  // Conferência manual não bloqueia o resultado (ver order-margin.calc).
  if (order.returnState === "in_progress") missing.push("returnInProgress");
  const eligible = order.status === "paid" && order.currency === "BRL" && known(row.gross_cents);
  const sellerDiscountCents = known(row.seller_discount_cents) ? row.seller_discount_cents : 0;
  const confirmedRefundCents = known(costs.productRefundCents) ? costs.productRefundCents : 0;
  const netRevenueCents = known(row.gross_cents)
    ? row.gross_cents - sellerDiscountCents - confirmedRefundCents : null;
  const ready = eligible && !missing.length;
  const knownCostsCents = Object.values(costs).reduce((sum, value) => sum + (value || 0), 0)
    + (known(row.extra_charges_cents) ? row.extra_charges_cents : 0);
  const creditCents = known(row.credit_cents) ? row.credit_cents : 0;
  const profitCents = ready ? row.gross_cents - sellerDiscountCents - knownCostsCents + creditCents : null;
  const goal = typeof profile?.marginGoalPercent === "number" && Number.isFinite(profile.marginGoalPercent) && profile.marginGoalPercent >= 0
    ? Math.min(profile.marginGoalPercent, 100) : null;
  const marginPercent = profitCents !== null && netRevenueCents > 0 ? profitCents / netRevenueCents * 100 : null;
  return {
    ...fallback, costs, ready, missing, eligible, reviewed: settings.reviewed === true,
    profitCents, marginPercent, netRevenueCents,
    sellerDiscountCents, creditCents,
    goalPercent: goal,
    belowGoal: ready && marginPercent !== null && goal !== null && marginPercent < goal,
    estimated: false
  };
}

function analysis(row, pricing) {
  const stored = parse(row.order_json ?? row.payload);
  const platformKey = validPlatformKey(row.platform_key || stored.platformKey) || DEFAULT_PLATFORM;
  const order = { ...stored, platformKey, shopName: String(stored.shopName || "").slice(0, 120) };
  const settings = parse(row.costs_json);
  const financial = {
    shipping: { costCents: known(order.shippingCents) ? order.shippingCents : null },
    billing: { status: "manual", saleFeeCents: known(order.saleFeeCents) ? order.saleFeeCents : null, charges: [] }
  };
  const profile = pricing?.profiles?.[platformKey] || null;
  // O Flex é configurado no perfil principal do Mercado Livre; lojas com
  // chave derivada (ex.: mercado-livre-2) herdam esse valor.
  const flexFallback = /^mercado-livre/i.test(platformKey) && !(Number(profile?.flexShippingCost) > 0)
    ? Number(pricing?.profiles?.["mercado-livre"]?.flexShippingCost) : null;
  const effectiveProfile = flexFallback > 0 ? { ...profile, flexShippingCost: flexFallback } : profile;
  const calculation = calculate(order, financial, settings, pricing?.products || [], effectiveProfile);
  // Na análise por planilha não há estimativa da API: tarifa, frete e custos
  // são valores informados/importados e conferidos pelo usuário.
  if (calculation.ready) calculation.estimated = false;
  // F4/F5: fonte da margem atrás de flag. "calc" (padrão) mantém o
  // comportamento atual; "view" usa as colunas materiais; "compare"
  // mantém o calc na resposta e loga divergências (uma vez por pedido).
  const source = marginSource();
  if (source !== "calc") {
    const fromView = calculationFromMaterialized(row, order, settings, effectiveProfile, calculation);
    if (fromView) {
      if (source === "compare") {
        const key = `${platformKey}|${order.id}`;
        if ((fromView.ready !== calculation.ready || fromView.profitCents !== calculation.profitCents)
            && !divergencesLogged.has(key)) {
          divergencesLogged.add(key);
          console.warn(`[om-margin-divergence] ${key} calc=${calculation.ready}/${calculation.profitCents} view=${fromView.ready}/${fromView.profitCents}`);
        }
      } else {
        return { order, financial, settings, updatedAt: row.costs_updated_at || "", financialUpdatedAt: null, calculation: fromView };
      }
    }
  }
  return { order, financial, settings, updatedAt: row.costs_updated_at || "", financialUpdatedAt: null, calculation };
}

// Estado da devolução derivado do texto do marketplace quando o
// importador não informa returnState explicitamente (compatibilidade).
function deriveReturnState(statusText) {
  const text = String(statusText || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  if (/cancel/.test(text)) return "none";
  if (/devolucao a caminho|devolucao em preparacao|devolucao revisada|devolvido no dia|mediacao|em revisao|em analise/.test(text)) return "in_progress";
  if (/devolu|reembols/.test(text)) return "finalized";
  return "none";
}

function validateOrder(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("om_invalid_order");
  const id = String(value.id ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) fail("om_invalid_order");
  if (!DAY.test(value.day || "")) fail("om_invalid_order");
  const platformKey = value.platformKey === undefined || value.platformKey === null || value.platformKey === ""
    ? DEFAULT_PLATFORM : validPlatformKey(value.platformKey);
  if (!platformKey) fail("om_invalid_order");
  const dateCreated = typeof value.dateCreated === "string" && value.dateCreated ? value.dateCreated : `${value.day}T12:00:00-03:00`;
  const status = value.status === "cancelled" ? "cancelled" : "paid";
  const int = (field, max = 1e12) => value[field] === null || value[field] === undefined ? null
    : Number.isSafeInteger(value[field]) && value[field] >= 0 && value[field] <= max ? value[field] : fail("om_invalid_order");
  const intSigned = (field, max = 1e12) => value[field] === null || value[field] === undefined ? null
    : Number.isSafeInteger(value[field]) && Math.abs(value[field]) <= max ? value[field] : fail("om_invalid_order");
  const grossCents = int("grossCents");
  if (grossCents === null) fail("om_invalid_order");
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > 200) fail("om_invalid_order");
  const items = value.items.map(item => {
    if (!item || typeof item !== "object") fail("om_invalid_order");
    const quantity = Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 1000000 ? item.quantity : null;
    if (!quantity) fail("om_invalid_order");
    const normalized = { title: String(item.title || "Item do pedido").slice(0, 300), sku: String(item.sku || "").slice(0, 100), quantity };
    const listingId = String(item.listingId || "").trim().slice(0, 100);
    const variation = String(item.variation || "").trim().slice(0, 200);
    if (listingId) normalized.listingId = listingId;
    if (variation) normalized.variation = variation;
    return normalized;
  });
  const statusText = String(value.statusText || "").slice(0, 80);
  return {
    id, platformKey, shopName: String(value.shopName || "").slice(0, 120),
    day: value.day, dateCreated, status, statusText,
    returnState: ["none", "in_progress", "finalized"].includes(value.returnState) ? value.returnState : deriveReturnState(statusText),
    currency: "BRL", grossCents, refundedCents: int("refundedCents") ?? 0,
    refundsKnown: Boolean(value.refundsKnown), saleFeeCents: int("saleFeeCents"), shippingCents: int("shippingCents"),
    taxCents: int("taxCents"), taxIncludedInFee: Boolean(value.taxIncludedInFee),
    sellerDiscountCents: int("sellerDiscountCents"), marketplaceCreditCents: int("marketplaceCreditCents"),
    shippingRevenueCents: int("shippingRevenueCents"), marketplaceTotalCents: intSigned("marketplaceTotalCents"),
    advertising: Boolean(value.advertising),
    items, source: String(value.source || "").slice(0, 200), sourceRow: Number.isSafeInteger(value.sourceRow) && value.sourceRow > 0 ? value.sourceRow : 0
  };
}

// Despesas/créditos identificados na planilha para um pedido. Um registro
// por tipo (charge_key determinístico): a reimportação atualiza o valor em
// vez de duplicar a despesa. Créditos entram negativos; o reembolso do
// marketplace é só informativo (o motor desconta apenas a parcela de
// produtos confirmada pelo usuário).
function orderCharges(order) {
  const charges = [];
  const push = (kind, signedCents) => { if (signedCents !== null && signedCents !== undefined) charges.push({ kind, signedCents }); };
  push("marketplace_fee", order.saleFeeCents);
  push("shipping_cost", order.shippingCents);
  if (!order.taxIncludedInFee) push("tax", order.taxCents);
  push("seller_discount", order.sellerDiscountCents);
  if (known(order.marketplaceCreditCents)) push("marketplace_credit", -order.marketplaceCreditCents);
  if (known(order.shippingRevenueCents)) push("shipping_revenue", -order.shippingRevenueCents);
  if (order.refundedCents > 0) push("marketplace_refund", order.refundedCents);
  return charges;
}

// Resolução de custos na escrita (F2 do plano de margem SQL): roda a
// precedência atual uma vez e devolve os valores inteiros persistidos em
// om_orders. NULL permanece NULL (custo desconhecido → pendente).
const MATERIALIZED_COLUMNS = ["gross_cents", "seller_discount_cents", "fee_cents", "shipping_cents",
  "tax_cents", "product_cents", "packaging_cents", "other_cents", "ads_cents", "affiliate_cents",
  "product_refund_cents", "credit_cents", "extra_charges_cents"];

function materializedFrom(order, settings, pricing) {
  const platformKey = order.platformKey || DEFAULT_PLATFORM;
  const financial = {
    shipping: { costCents: known(order.shippingCents) ? order.shippingCents : null },
    billing: { status: "manual", saleFeeCents: known(order.saleFeeCents) ? order.saleFeeCents : null, charges: [] }
  };
  const calc = calculate(order, financial, settings || {}, pricing?.products || [], pricing?.profiles?.[platformKey] || null);
  const c = calc.costs;
  return {
    gross_cents: known(order.grossCents) ? order.grossCents : null,
    seller_discount_cents: known(order.sellerDiscountCents) ? order.sellerDiscountCents : 0,
    fee_cents: c.feeCents, shipping_cents: c.shippingCents, tax_cents: c.taxCents,
    product_cents: c.productCostCents, packaging_cents: c.packagingCents,
    other_cents: c.otherCents, ads_cents: c.adsCents, affiliate_cents: c.affiliateCents,
    product_refund_cents: c.productRefundCents,
    credit_cents: calc.creditCents, extra_charges_cents: calc.extraCents
  };
}

async function importOrders(user, input) {
  if (!input || !Array.isArray(input.orders) || !input.orders.length || input.orders.length > MAX_ORDERS) fail("om_empty_import");
  const validated = input.orders.map(validateOrder);
  // Mesma chave (plataforma + pedido) repetida no arquivo: vale a última.
  const unique = [...new Map(validated.map(order => [`${order.platformKey}|${order.id}`, order])).values()];
  const fileName = typeof input.fileName === "string" ? input.fileName.slice(0, 220) : (unique[0]?.source || "");
  const reportType = typeof input.reportType === "string" && input.reportType ? input.reportType.slice(0, 80) : "sales";
  const timestamp = new Date().toISOString();
  const importId = crypto.randomUUID();
  // pricingFor usa o cliente global: chamar fora da transação (F2).
  const pricing = await pricingFor(user);
  let created = 0;
  await withTransaction(async tx => {
    const existing = new Set();
    const byPlatform = new Map();
    for (const order of unique) {
      if (!byPlatform.has(order.platformKey)) byPlatform.set(order.platformKey, []);
      byPlatform.get(order.platformKey).push(order.id);
    }
    for (const [platformKey, ids] of byPlatform) {
      for (let start = 0; start < ids.length; start += 400) {
        const chunk = ids.slice(start, start + 400);
        const found = (await tx.execute({
          sql: `SELECT order_id FROM om_orders WHERE user_id = ? AND platform_key = ? AND order_id IN (${chunk.map(() => "?").join(",")})`,
          args: [user, platformKey, ...chunk]
        })).rows;
        for (const row of found) existing.add(`${platformKey}|${row.order_id}`);
      }
    }
    created = unique.filter(order => !existing.has(`${order.platformKey}|${order.id}`)).length;
    // Custos manuais já salvos participam da resolução na reimportação
    // (mesma precedência da leitura atual), para não perder overrides.
    const savedSettings = new Map();
    for (const [platformKey, ids] of byPlatform) {
      for (let start = 0; start < ids.length; start += 400) {
        const chunk = ids.slice(start, start + 400);
        const found = (await tx.execute({
          sql: `SELECT order_id, payload FROM om_order_costs WHERE user_id = ? AND platform_key = ? AND order_id IN (${chunk.map(() => "?").join(",")})`,
          args: [user, platformKey, ...chunk]
        })).rows;
        for (const row of found) savedSettings.set(`${platformKey}|${row.order_id}`, parse(row.payload));
      }
    }
    const writes = unique.map(order => {
      const mat = materializedFrom(order, savedSettings.get(`${order.platformKey}|${order.id}`) || {}, pricing);
      return {
        sql: `INSERT INTO om_orders(user_id, platform_key, order_id, date_created, payload, imported_at, ${MATERIALIZED_COLUMNS.join(", ")}) VALUES(?,?,?,?,?,?${MATERIALIZED_COLUMNS.map(() => ",?").join("")})
          ON CONFLICT(user_id, platform_key, order_id) DO UPDATE SET date_created=excluded.date_created, payload=excluded.payload, imported_at=excluded.imported_at${MATERIALIZED_COLUMNS.map(column => `, ${column}=excluded.${column}`).join("")}`,
        args: [user, order.platformKey, order.id, order.day, JSON.stringify(order), timestamp,
          ...MATERIALIZED_COLUMNS.map(column => mat[column])]
      };
    });
    for (let start = 0; start < writes.length; start += 200) await tx.batch(writes.slice(start, start + 200));
    const chargeWrites = [];
    for (const order of unique) {
      for (const charge of orderCharges(order)) {
        chargeWrites.push({
          sql: `INSERT INTO om_order_charges(user_id, platform_key, order_id, charge_key, kind, signed_cents, source, source_row, import_id, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(user_id, platform_key, order_id, charge_key) DO UPDATE SET signed_cents=excluded.signed_cents, kind=excluded.kind, source_row=excluded.source_row, import_id=excluded.import_id, updated_at=excluded.updated_at`,
          args: [user, order.platformKey, order.id, charge.kind, charge.kind, charge.signedCents, "marketplace", order.sourceRow || null, importId, timestamp]
        });
      }
    }
    for (let start = 0; start < chargeWrites.length; start += 200) await tx.batch(chargeWrites.slice(start, start + 200));
    const grossCents = unique.reduce((sum, order) => sum + order.grossCents, 0);
    await tx.execute({
      sql: `INSERT INTO om_imports(id, user_id, platform_key, file_name, report_type, orders_count, created_count, updated_count, ignored_count, summary_json, created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      args: [importId, user, unique[0]?.platformKey || DEFAULT_PLATFORM, fileName, reportType, unique.length, created, unique.length - created, 0,
        JSON.stringify({ grossCents }), timestamp]
    });
  });
  const total = await queryOne("SELECT COUNT(*) AS total FROM om_orders WHERE user_id = ?", [user]);
  return { ok: true, imported: unique.length, created, updated: unique.length - created, ignored: 0,
    total: Number(total?.total || 0), importedAt: timestamp, importId };
}

async function listImports(user) {
  const rows = await queryAll(`SELECT id, platform_key, file_name, report_type, orders_count, created_count, updated_count, ignored_count, created_at
    FROM om_imports WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`, [user]);
  return rows.map(row => ({
    id: row.id, platformKey: row.platform_key, fileName: row.file_name, reportType: row.report_type,
    orders: Number(row.orders_count || 0), created: Number(row.created_count || 0),
    updated: Number(row.updated_count || 0), ignored: Number(row.ignored_count || 0), importedAt: row.created_at
  }));
}

async function list(user, input) {
  const from = String(input.from || ""), to = String(input.to || "");
  if (!DAY.test(from) || !DAY.test(to) || from > to) fail("om_invalid_date_range");
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 367) fail("om_invalid_date_range");
  const offset = Number(input.offset || 0);
  const q = String(input.q || "").trim().toLocaleLowerCase("pt-BR");
  const platformRaw = String(input.platform || "all").trim().toLocaleLowerCase("pt-BR");
  const platform = platformRaw === "all" ? "all" : validPlatformKey(platformRaw);
  if (!platform) fail("om_invalid_filters");
  if (!Number.isInteger(offset) || offset < 0 || offset % 50 || offset > 9950 || q.length > 100 ||
      !["all", "paid", "cancelled"].includes(input.status || "all") || !["all", "pending", "profit", "loss", "below_goal"].includes(input.margin || "all") ||
      !["date", "profit", "margin", "sales"].includes(input.sort || "date")) fail("om_invalid_filters");
  const rows = await queryAll(`SELECT o.platform_key, o.payload AS order_json, o.date_created, o.imported_at, c.payload AS costs_json, c.updated_at AS costs_updated_at, ${MATERIALIZED_SELECT}
    FROM om_orders o LEFT JOIN om_order_costs c ON c.user_id = o.user_id AND c.platform_key = o.platform_key AND c.order_id = o.order_id
    WHERE o.user_id = ? AND o.date_created >= ? AND o.date_created <= ? AND (? = 'all' OR o.platform_key = ?)
    ORDER BY o.date_created DESC, o.order_id DESC LIMIT 10001`, [user, from, to, platform, platform]);
  if (rows.length > 10000) fail("om_range_too_large");
  const pricing = await pricingFor(user);
  const data = rows.map(row => analysis(row, pricing)).filter(({ order, calculation: c }) =>
    (!q || [order.id, order.platformKey, order.shopName, ...order.items.map(item => `${item.title} ${item.sku}`)].some(value => String(value).toLocaleLowerCase("pt-BR").includes(q))) &&
    (!input.status || input.status === "all" || order.status === input.status) &&
    (!input.margin || input.margin === "all" || (input.margin === "pending" && c.eligible && !c.ready) ||
      (input.margin === "profit" && c.ready && c.profitCents >= 0) || (input.margin === "loss" && c.ready && c.profitCents < 0) ||
      (input.margin === "below_goal" && c.ready && c.belowGoal)));
  const sort = input.sort || "date";
  if (sort !== "date") {
    const valueOf = sort === "profit" ? item => item.calculation.ready ? item.calculation.profitCents : null
      : sort === "margin" ? item => item.calculation.ready ? item.calculation.marginPercent : null
      : item => item.order.grossCents;
    data.sort((a, b) => {
      const x = valueOf(a), y = valueOf(b);
      if (x !== null && y !== null && x !== y) return y - x;
      if (x === null && y !== null) return 1;
      if (x !== null && y === null) return -1;
      return String(b.order.dateCreated).localeCompare(String(a.order.dateCreated)) || String(b.order.id).localeCompare(String(a.order.id));
    });
  }
  const ready = data.filter(item => item.calculation.ready);
  const sales = ready.reduce((sum, item) => sum + item.order.grossCents, 0);
  const netSales = ready.reduce((sum, item) => sum + (item.calculation.netRevenueCents ?? item.order.grossCents), 0);
  const profit = ready.reduce((sum, item) => sum + item.calculation.profitCents, 0);
  const last = await queryOne("SELECT MAX(imported_at) AS imported_at FROM om_orders WHERE user_id = ?", [user]);
  return { total: data.length, nextOffset: offset + 50 < data.length ? offset + 50 : null,
    summary: { calculated: ready.length, pending: data.filter(item => item.calculation.eligible && !item.calculation.ready).length,
      orders: data.length, lossCount: ready.filter(item => item.calculation.profitCents < 0).length,
      belowGoalCount: ready.filter(item => item.calculation.belowGoal).length,
      salesCents: sales, netSalesCents: netSales, profitCents: profit,
      marginPercent: netSales > 0 ? profit / netSales * 100 : null, estimated: 0 },
    importedAt: last?.imported_at || null,
    records: data.slice(offset, offset + 50).map(({ order, calculation, updatedAt }) => ({ order, calculation, updatedAt })) };
}

const MATERIALIZED_SELECT = MATERIALIZED_COLUMNS.map(column => `o.${column}`).join(", ");

const ORDER_SELECT = `SELECT o.platform_key, o.payload AS order_json, o.date_created, c.payload AS costs_json, c.updated_at AS costs_updated_at, ${MATERIALIZED_SELECT}
  FROM om_orders o LEFT JOIN om_order_costs c ON c.user_id = o.user_id AND c.platform_key = o.platform_key AND c.order_id = o.order_id`;

async function detail(user, id, platformKey = "") {
  const wanted = validPlatformKey(platformKey);
  let row = wanted
    ? await queryOne(`${ORDER_SELECT} WHERE o.user_id = ? AND o.platform_key = ? AND o.order_id = ?`, [user, wanted, String(id)])
    : await queryOne(`${ORDER_SELECT} WHERE o.user_id = ? AND o.platform_key = ? AND o.order_id = ?`, [user, DEFAULT_PLATFORM, String(id)]);
  // Rota antiga sem plataforma: se o pedido não está na loja padrão, procura
  // em qualquer plataforma (compatibilidade com clientes anteriores).
  if (!row && !wanted) {
    row = await queryOne(`${ORDER_SELECT} WHERE o.user_id = ? AND o.order_id = ? ORDER BY o.platform_key LIMIT 1`, [user, String(id)]);
  }
  if (!row) fail("om_order_not_found", 404);
  return analysis(row, await pricingFor(user));
}

function normalizeCosts(settings) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) fail("om_invalid_costs");
  if (Object.keys(settings).some(field => ![...COST_FIELDS, "includedChargeIds", "reviewed", "note", "itemAssociations"].includes(field)) ||
      typeof settings.reviewed !== "boolean" || typeof settings.note !== "string" || settings.note.length > 1000 ||
      !Array.isArray(settings.includedChargeIds) || settings.includedChargeIds.length !== 0) fail("om_invalid_costs");
  const costs = {};
  for (const field of COST_FIELDS) {
    const value = settings[field];
    if (value === undefined || value === null) costs[field] = null;
    else if (Number.isSafeInteger(value) && value >= 0 && value <= 1e12) costs[field] = value;
    else fail("om_invalid_costs");
  }
  // Associação manual item -> produto cadastrado (índice do item -> id).
  const itemAssociations = {};
  if (settings.itemAssociations !== undefined && settings.itemAssociations !== null) {
    const raw = settings.itemAssociations;
    if (typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length > 200) fail("om_invalid_costs");
    for (const [key, value] of Object.entries(raw)) {
      if (!/^\d{1,3}$/.test(key) || Number(key) >= 200 || typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) fail("om_invalid_costs");
      itemAssociations[key] = value;
    }
  }
  return { ...costs, reviewed: settings.reviewed, note: settings.note, includedChargeIds: [], itemAssociations };
}

async function saveCosts(user, id, input, platformKey = "") {
  if (!input || typeof input !== "object" || !input.costs || typeof input.costs !== "object" || Array.isArray(input.costs) || typeof input.expectedUpdatedAt !== "string") fail("om_invalid_costs");
  const settings = normalizeCosts(input.costs);
  const wanted = validPlatformKey(platformKey);
  let resolvedPlatform = wanted;
  const timestampHolder = { value: "" };
  const pricing = await pricingFor(user);
  await withTransaction(async tx => {
    if (!resolvedPlatform) {
      const found = (await tx.execute({
        sql: "SELECT platform_key FROM om_orders WHERE user_id = ? AND order_id = ? ORDER BY (platform_key = ?) DESC, platform_key LIMIT 1",
        args: [user, String(id), DEFAULT_PLATFORM]
      })).rows[0];
      if (!found?.platform_key) fail("om_order_not_found", 404);
      resolvedPlatform = validPlatformKey(found.platform_key) || DEFAULT_PLATFORM;
    }
    const current = (await tx.execute({ sql: "SELECT updated_at FROM om_order_costs WHERE user_id = ? AND platform_key = ? AND order_id = ?", args: [user, resolvedPlatform, String(id)] })).rows[0];
    if ((current?.updated_at || "") !== input.expectedUpdatedAt) fail("om_cost_conflict", 409);
    const exists = (await tx.execute({ sql: "SELECT payload FROM om_orders WHERE user_id = ? AND platform_key = ? AND order_id = ?", args: [user, resolvedPlatform, String(id)] })).rows[0];
    if (!exists) fail("om_order_not_found", 404);
    const timestamp = nextVersionIso(current?.updated_at);
    timestampHolder.value = timestamp;
    await tx.execute({ sql: `INSERT INTO om_order_costs(user_id, platform_key, order_id, payload, updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id, platform_key, order_id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`,
      args: [user, resolvedPlatform, String(id), JSON.stringify(settings), timestamp] });
    // Persiste o resultado resolvido com os custos recém-salvos (F2).
    const storedOrder = { ...parse(exists.payload), platformKey: resolvedPlatform };
    const mat = materializedFrom(storedOrder, settings, pricing);
    await tx.execute({
      sql: `UPDATE om_orders SET ${MATERIALIZED_COLUMNS.map(column => `${column} = ?`).join(", ")} WHERE user_id = ? AND platform_key = ? AND order_id = ?`,
      args: [...MATERIALIZED_COLUMNS.map(column => mat[column]), user, resolvedPlatform, String(id)]
    });
  });
  return detail(user, id, resolvedPlatform);
}

async function clear(user, platform = "all") {
  const platformRaw = String(platform || "all").trim().toLocaleLowerCase("pt-BR");
  const scoped = platformRaw === "all" ? null : validPlatformKey(platformRaw);
  if (platformRaw !== "all" && !scoped) fail("om_invalid_filters");
  return withTransaction(async tx => {
    const orders = scoped
      ? (await tx.execute({ sql: "SELECT COUNT(*) AS total FROM om_orders WHERE user_id = ? AND platform_key = ?", args: [user, scoped] })).rows[0]
      : (await tx.execute({ sql: "SELECT COUNT(*) AS total FROM om_orders WHERE user_id = ?", args: [user] })).rows[0];
    if (scoped) {
      await tx.execute({ sql: "DELETE FROM om_order_charges WHERE user_id = ? AND platform_key = ?", args: [user, scoped] });
      await tx.execute({ sql: "DELETE FROM om_order_costs WHERE user_id = ? AND platform_key = ?", args: [user, scoped] });
      await tx.execute({ sql: "DELETE FROM om_orders WHERE user_id = ? AND platform_key = ?", args: [user, scoped] });
    } else {
      await tx.execute({ sql: "DELETE FROM om_order_charges WHERE user_id = ?", args: [user] });
      await tx.execute({ sql: "DELETE FROM om_order_costs WHERE user_id = ?", args: [user] });
      await tx.execute({ sql: "DELETE FROM om_orders WHERE user_id = ?", args: [user] });
    }
    return { ok: true, removed: Number(orders?.total || 0) };
  });
}

module.exports = { importOrders, listImports, list, detail, saveCosts, clear,
  materializedFrom, MATERIALIZED_COLUMNS, pricingFor };
