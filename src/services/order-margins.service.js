const { queryOne, queryAll, withTransaction } = require("../db");
const { calculate, COST_FIELDS, known } = require("./order-margin.calc");

const fail = (code, statusCode = 400) => { throw Object.assign(new Error(code), { code, statusCode }); };
const parse = value => value ? JSON.parse(value) : {};
const MAX_ORDERS = 15000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function productsFor(user) {
  const row = await queryOne("SELECT pricing_json FROM app_settings WHERE user_id = ?", [user]);
  return parse(row?.pricing_json)?.products || [];
}

function analysis(row, products) {
  const order = parse(row.order_json ?? row.payload);
  const settings = parse(row.costs_json);
  const financial = {
    shipping: { costCents: known(order.shippingCents) ? order.shippingCents : null },
    billing: { status: "manual", saleFeeCents: known(order.saleFeeCents) ? order.saleFeeCents : null, charges: [] }
  };
  const calculation = calculate(order, financial, settings, products);
  // Na análise por planilha não há estimativa da API: tarifa, frete e custos
  // são valores informados/importados e conferidos pelo usuário.
  if (calculation.ready) calculation.estimated = false;
  return { order, financial, settings, updatedAt: row.costs_updated_at || "", financialUpdatedAt: null, calculation };
}

function validateOrder(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("om_invalid_order");
  const id = String(value.id ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) fail("om_invalid_order");
  if (!DAY.test(value.day || "")) fail("om_invalid_order");
  const dateCreated = typeof value.dateCreated === "string" && value.dateCreated ? value.dateCreated : `${value.day}T12:00:00-03:00`;
  const status = value.status === "cancelled" ? "cancelled" : "paid";
  const int = (field, max = 1e12) => value[field] === null || value[field] === undefined ? null
    : Number.isSafeInteger(value[field]) && value[field] >= 0 && value[field] <= max ? value[field] : fail("om_invalid_order");
  const grossCents = int("grossCents");
  if (grossCents === null) fail("om_invalid_order");
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > 200) fail("om_invalid_order");
  const items = value.items.map(item => {
    if (!item || typeof item !== "object") fail("om_invalid_order");
    const quantity = Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 1000000 ? item.quantity : null;
    if (!quantity) fail("om_invalid_order");
    return { title: String(item.title || "Item do pedido").slice(0, 300), sku: String(item.sku || "").slice(0, 100), quantity };
  });
  return {
    id, day: value.day, dateCreated, status, statusText: String(value.statusText || "").slice(0, 80),
    currency: "BRL", grossCents, refundedCents: int("refundedCents") ?? 0,
    refundsKnown: Boolean(value.refundsKnown), saleFeeCents: int("saleFeeCents"), shippingCents: int("shippingCents"),
    items, source: String(value.source || "").slice(0, 200)
  };
}

async function importOrders(user, input) {
  if (!input || !Array.isArray(input.orders) || !input.orders.length || input.orders.length > MAX_ORDERS) fail("om_empty_import");
  const orders = input.orders.map(validateOrder);
  const timestamp = new Date().toISOString();
  await withTransaction(async tx => {
    const writes = orders.map(order => ({
      sql: `INSERT INTO om_orders(user_id, order_id, date_created, payload, imported_at) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id, order_id) DO UPDATE SET date_created=excluded.date_created, payload=excluded.payload, imported_at=excluded.imported_at`,
      args: [user, order.id, order.day, JSON.stringify(order), timestamp]
    }));
    for (let start = 0; start < writes.length; start += 200) await tx.batch(writes.slice(start, start + 200));
  });
  const total = await queryOne("SELECT COUNT(*) AS total FROM om_orders WHERE user_id = ?", [user]);
  return { ok: true, imported: orders.length, total: Number(total?.total || 0), importedAt: timestamp };
}

async function list(user, input) {
  const from = String(input.from || ""), to = String(input.to || "");
  if (!DAY.test(from) || !DAY.test(to) || from > to) fail("om_invalid_date_range");
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 367) fail("om_invalid_date_range");
  const offset = Number(input.offset || 0);
  const q = String(input.q || "").trim().toLocaleLowerCase("pt-BR");
  if (!Number.isInteger(offset) || offset < 0 || offset % 50 || offset > 9950 || q.length > 100 ||
      !["all", "paid", "cancelled"].includes(input.status || "all") || !["all", "pending", "profit", "loss"].includes(input.margin || "all")) fail("om_invalid_filters");
  const rows = await queryAll(`SELECT o.payload AS order_json, o.date_created, o.imported_at, c.payload AS costs_json, c.updated_at AS costs_updated_at
    FROM om_orders o LEFT JOIN om_order_costs c ON c.user_id = o.user_id AND c.order_id = o.order_id
    WHERE o.user_id = ? AND o.date_created >= ? AND o.date_created <= ?
    ORDER BY o.date_created DESC, o.order_id DESC LIMIT 10001`, [user, from, to]);
  if (rows.length > 10000) fail("om_range_too_large");
  const products = await productsFor(user);
  const data = rows.map(row => analysis(row, products)).filter(({ order, calculation: c }) =>
    (!q || [order.id, ...order.items.map(item => `${item.title} ${item.sku}`)].some(value => value.toLocaleLowerCase("pt-BR").includes(q))) &&
    (!input.status || input.status === "all" || order.status === input.status) &&
    (!input.margin || input.margin === "all" || (input.margin === "pending" && c.eligible && !c.ready) ||
      (input.margin === "profit" && c.ready && c.profitCents >= 0) || (input.margin === "loss" && c.ready && c.profitCents < 0)));
  const ready = data.filter(item => item.calculation.ready);
  const sales = ready.reduce((sum, item) => sum + item.order.grossCents, 0);
  const profit = ready.reduce((sum, item) => sum + item.calculation.profitCents, 0);
  const last = await queryOne("SELECT MAX(imported_at) AS imported_at FROM om_orders WHERE user_id = ?", [user]);
  return { total: data.length, nextOffset: offset + 50 < data.length ? offset + 50 : null,
    summary: { calculated: ready.length, pending: data.filter(item => item.calculation.eligible && !item.calculation.ready).length,
      salesCents: sales, profitCents: profit, marginPercent: sales > 0 ? profit / sales * 100 : null, estimated: 0 },
    importedAt: last?.imported_at || null,
    records: data.slice(offset, offset + 50).map(({ order, calculation, updatedAt }) => ({ order, calculation, updatedAt })) };
}

async function detail(user, id) {
  const row = await queryOne(`SELECT o.payload AS order_json, o.date_created, c.payload AS costs_json, c.updated_at AS costs_updated_at
    FROM om_orders o LEFT JOIN om_order_costs c ON c.user_id = o.user_id AND c.order_id = o.order_id
    WHERE o.user_id = ? AND o.order_id = ?`, [user, String(id)]);
  if (!row) fail("om_order_not_found", 404);
  return analysis(row, await productsFor(user));
}

async function saveCosts(user, id, input) {
  if (!input || typeof input !== "object" || !input.costs || typeof input.costs !== "object" || Array.isArray(input.costs) || typeof input.expectedUpdatedAt !== "string") fail("om_invalid_costs");
  const settings = input.costs;
  if (Object.keys(settings).some(field => ![...COST_FIELDS, "includedChargeIds", "reviewed", "note"].includes(field)) ||
    COST_FIELDS.some(field => settings[field] !== null && (!Number.isSafeInteger(settings[field]) || settings[field] < 0 || settings[field] > 1e12)) ||
    typeof settings.reviewed !== "boolean" || typeof settings.note !== "string" || settings.note.length > 1000 ||
    !Array.isArray(settings.includedChargeIds) || settings.includedChargeIds.length !== 0) fail("om_invalid_costs");
  await withTransaction(async tx => {
    const current = (await tx.execute({ sql: "SELECT updated_at FROM om_order_costs WHERE user_id = ? AND order_id = ?", args: [user, String(id)] })).rows[0];
    if ((current?.updated_at || "") !== input.expectedUpdatedAt) fail("om_cost_conflict", 409);
    const exists = (await tx.execute({ sql: "SELECT 1 FROM om_orders WHERE user_id = ? AND order_id = ?", args: [user, String(id)] })).rows[0];
    if (!exists) fail("om_order_not_found", 404);
    const timestamp = new Date(Math.max(Date.now(), (Date.parse(current?.updated_at) || 0) + 1)).toISOString();
    await tx.execute({ sql: `INSERT INTO om_order_costs(user_id, order_id, payload, updated_at) VALUES(?,?,?,?)
      ON CONFLICT(user_id, order_id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`,
      args: [user, String(id), JSON.stringify(settings), timestamp] });
  });
  return detail(user, id);
}

async function clear(user) {
  return withTransaction(async tx => {
    const orders = (await tx.execute({ sql: "SELECT COUNT(*) AS total FROM om_orders WHERE user_id = ?", args: [user] })).rows[0];
    await tx.execute({ sql: "DELETE FROM om_order_costs WHERE user_id = ?", args: [user] });
    await tx.execute({ sql: "DELETE FROM om_orders WHERE user_id = ?", args: [user] });
    return { ok: true, removed: Number(orders?.total || 0) };
  });
}

module.exports = { importOrders, list, detail, saveCosts, clear };
