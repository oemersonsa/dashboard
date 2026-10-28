const crypto = require("node:crypto");
const { client, withTransaction } = require("../db");
const calculation = import("../../public/scripts/features/returns-analysis/returns-analysis.calc.mjs");
const fail = (code, statusCode = 400) => { throw Object.assign(new Error(code), { code, statusCode }); };
const recordKey = (kind, row) => kind === "stats" ? `${row.view}:${row.date}` : row.id;
function scope(input) {
  if (!input || typeof input !== "object" || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(input.platformKey || "")) fail("ra_platform_required");
  const shopName = String(input.shopName || input.shopKey || "").trim();
  const shopKey = String(input.shopKey || shopName).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "");
  if (!shopKey || shopKey.length > 80 || shopName.length > 80) fail("ra_shop_required");
  return { platformKey: input.platformKey, shopKey, shopName };
}
async function checkedData(input) {
  try { return (await calculation).normalizeData(input); }
  catch { fail("ra_invalid_data"); }
}
async function readScope(tx, user, selected) {
  const args = [user, selected.platformKey, selected.shopKey];
  const metadata = (await tx.execute({ sql: "SELECT * FROM ra_scopes WHERE user_id=? AND platform_key=? AND shop_key=?", args })).rows[0];
  const rows = (await tx.execute({ sql: "SELECT kind, payload FROM ra_records WHERE user_id=? AND platform_key=? AND shop_key=?", args })).rows;
  const data = { orders: [], cases: [], stats: [] };
  for (const row of rows) data[row.kind].push(JSON.parse(row.payload));
  return { metadata, data, version: metadata?.version || "" };
}
async function build(tx, user, input, options = {}) {
  const calc = await calculation;
  const selected = scope(input);
  const platform = (await tx.execute({ sql: "SELECT platform_key FROM platforms WHERE user_id=? AND platform_key=? AND archived=0", args: [user, selected.platformKey] })).rows[0];
  if (!platform) fail("ra_platform_required");
  const incoming = await checkedData(input.data);
  if (!options.allowEmpty && !Object.values(incoming).some(rows => rows.length)) fail("ra_empty_import");
  const before = await readScope(tx, user, selected);
  const pruned = new Set(options.pruneCaseIds || []);
  const retained = { ...before.data, cases: before.data.cases.filter(row => !pruned.has(row.id)) };
  let result;
  try { result = calc.mergeData(retained, incoming); }
  catch { fail("ra_limit"); }
  if (pruned.size) result.changes.cases.removed = pruned.size;
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify({ user, ...selected, version: before.version, incoming, pruned: [...pruned].sort() })).digest("hex");
  const sources = [...new Set(Object.values(incoming).flatMap(rows => rows.map(row => row.source.file)))];
  const counts = Object.fromEntries(Object.entries(result.data).map(([kind, rows]) => [kind, rows.length]));
  const groups = Object.fromEntries(Object.keys(calc.CATEGORIES).map(key => [key, result.data.cases.filter(row => calc.classifyCase(row) === key).length]));
  const orders = new Map(result.data.orders.map(row => [row.id, row]));
  const linkage = { missingOrders: result.data.cases.filter(row => !orders.has(row.orderId)).length,
    missingItems: result.data.cases.filter(row => row.items.some(item => !orders.get(row.orderId)?.items.some(other => item.itemId ? item.itemId === other.itemId && item.variationId === other.variationId : item.sku ? item.sku === other.sku : item.product && item.product === other.product && item.variant === other.variant))).length };
  return { selected, incoming, before, ...result, fingerprint, sources, counts, groups, linkage, pruned };
}
function publicPreview(data) {
  return { scope: data.selected, version: data.before.version, fingerprint: data.fingerprint,
    changes: data.changes, transitions: data.transitions.slice(0, 30), sources: data.sources, counts: data.counts, groups: data.groups, linkage: data.linkage };
}
async function preview(user, input) {
  return withTransaction(tx => previewInTransaction(tx, user, input));
}
async function previewInTransaction(tx, user, input, options) { return publicPreview(await build(tx, user, input, options)); }
async function apply(user, input) {
  return withTransaction(tx => applyInTransaction(tx, user, input));
}
async function applyInTransaction(tx, user, input, options) {
  if (!input || typeof input.fingerprint !== "string") fail("ra_preview_required");
  const data = await build(tx, user, input, options);
  if (data.fingerprint !== input.fingerprint) fail("ra_preview_expired", 409);
  const changes = Object.values(data.changes).reduce((sum, kind) => sum + kind.added + kind.updated + (kind.removed || 0), 0);
  if (!changes && (!data.before.metadata || data.before.metadata.shop_name === data.selected.shopName)) return { ok: true, version: data.before.version, changes: data.changes, scope: data.selected };
  const timestamp = new Date(Math.max(Date.now(), (Date.parse(data.before.version) || 0) + 1)).toISOString();
  const args = [user, data.selected.platformKey, data.selected.shopKey];
  await tx.execute({ sql: `INSERT INTO ra_scopes(user_id,platform_key,shop_key,shop_name,version,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(user_id,platform_key,shop_key) DO UPDATE SET shop_name=excluded.shop_name,version=excluded.version,updated_at=excluded.updated_at`,
    args: [...args, data.selected.shopName, timestamp, timestamp] });
  for (const id of data.pruned) await tx.execute({ sql: "DELETE FROM ra_records WHERE user_id=? AND platform_key=? AND shop_key=? AND kind='cases' AND record_key=?", args: [...args, id] });
  const writes = [];
  for (const kind of ["orders", "cases", "stats"]) {
    const previous = new Map(data.before.data[kind].map(row => [recordKey(kind, row), JSON.stringify(row)]));
    for (const row of data.incoming[kind]) {
      const key = recordKey(kind, row), payload = JSON.stringify(row);
      if (previous.get(key) === payload) continue;
      writes.push({ sql: `INSERT INTO ra_records(user_id,platform_key,shop_key,kind,record_key,order_id,sold_day,paid_day,refund_day,delivered_day,started_day,concluded_day,payload,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,platform_key,shop_key,kind,record_key) DO UPDATE SET
        order_id=excluded.order_id,sold_day=excluded.sold_day,paid_day=excluded.paid_day,refund_day=excluded.refund_day,delivered_day=excluded.delivered_day,
        started_day=excluded.started_day,concluded_day=excluded.concluded_day,payload=excluded.payload,updated_at=excluded.updated_at`,
        args: [...args, kind, key, row.orderId || (kind === "orders" ? row.id : ""), (row.soldAt || row.date || "").slice(0, 10),
          (row.paidAt || "").slice(0, 10), (row.refundAt || "").slice(0, 10), (row.deliveredAt || "").slice(0, 10), (row.startedAt || "").slice(0, 10), (row.api?.closedAt || "").slice(0, 10), payload, timestamp] });
    }
  }
  for (let start = 0; start < writes.length; start += 200) await tx.batch(writes.slice(start, start + 200));
  await tx.execute({ sql: "INSERT INTO ra_imports(id,user_id,platform_key,shop_key,imported_at,summary) VALUES(?,?,?,?,?,?)",
    args: [crypto.randomUUID(), ...args, timestamp, JSON.stringify({ changes: data.changes, sources: data.sources })] });
  return { ok: true, version: timestamp, changes: data.changes, scope: data.selected };
}
function selectors(user, input, alias = "r") {
  const args = [user]; let where = `${alias}.user_id=?`;
  if (input.platformKey) { scope({ platformKey: input.platformKey, shopName: "valid" }); where += ` AND ${alias}.platform_key=?`; args.push(input.platformKey); }
  if (input.shopKey) {
    if (!input.platformKey) fail("ra_platform_required");
    const value = scope(input); where += ` AND ${alias}.shop_key=?`; args.push(value.shopKey);
  }
  return { args, where };
}
function dates(alias, from, to) {
  const fields = ["sold_day", "paid_day", "refund_day", "delivered_day", "started_day", "concluded_day"];
  return { sql: `(${fields.map(field => `${alias}.${field} BETWEEN ? AND ?`).join(" OR ")} OR (${fields.map(field => `${alias}.${field}=''`).join(" AND ")}))`, args: fields.flatMap(() => [from, to]) };
}
async function list(user, input, exportAll = false) {
  const calc = await calculation;
  let filters;
  try { filters = calc.validateFilters(input); } catch { fail("ra_invalid_range"); }
  const tx = await client.transaction("read");
  try {
    const select = selectors(user, input), date = dates("r", filters.from, filters.to), childDate = dates("c", filters.from, filters.to);
    const scopeRows = (await tx.execute({ sql: `SELECT s.platform_key,s.shop_key,s.shop_name,s.version,s.updated_at,
      (SELECT COUNT(*) FROM ra_records r WHERE r.user_id=s.user_id AND r.platform_key=s.platform_key AND r.shop_key=s.shop_key) AS records
      FROM ra_scopes s WHERE s.user_id=? ORDER BY s.platform_key,s.shop_name`, args: [user] })).rows;
    const scopeMap = new Map(scopeRows.map(row => [`${row.platform_key}:${row.shop_key}`, row]));
    // Inclui os pedidos antigos necessários ao cruzamento, sem carregar todo o histórico.
    // Os casos também podem herdar a venda/pagamento do pedido. Inclui o caso
    // mesmo quando todas as movimentações dele ocorreram fora do intervalo.
    const rows = (await tx.execute({ sql: `WITH scoped AS (SELECT r.* FROM ra_records r WHERE ${select.where}),
      chosen_cases AS (SELECT c.* FROM scoped c WHERE c.kind='cases' AND (${childDate.sql} OR EXISTS(
        SELECT 1 FROM scoped p WHERE p.kind='orders' AND p.platform_key=c.platform_key AND p.shop_key=c.shop_key
          AND p.order_id=c.order_id AND (p.sold_day BETWEEN ? AND ? OR p.paid_day BETWEEN ? AND ?))))
      SELECT r.kind,r.payload,r.platform_key,r.shop_key FROM scoped r WHERE
      (r.kind!='cases' AND ${date.sql}) OR
      (r.kind='cases' AND EXISTS(SELECT 1 FROM chosen_cases c WHERE c.platform_key=r.platform_key AND c.shop_key=r.shop_key AND c.record_key=r.record_key)) OR
      (r.kind='orders' AND EXISTS(SELECT 1 FROM chosen_cases c WHERE c.platform_key=r.platform_key AND c.shop_key=r.shop_key AND c.order_id=r.order_id))
      LIMIT 30001`, args: [...select.args, ...childDate.args, filters.from, filters.to, filters.from, filters.to, ...date.args] })).rows;
    if (rows.length > 30000) fail("ra_range_too_large");
    const data = { orders: [], cases: [], stats: [] };
    for (const row of rows) data[row.kind].push({ ...JSON.parse(row.payload), platformKey: row.platform_key, shopKey: row.shop_key,
      shopName: scopeMap.get(`${row.platform_key}:${row.shop_key}`)?.shop_name || row.shop_key });
    const result = calc.analyzeReturns(data, filters);
    const offset = Number(input.offset || 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 30000) fail("ra_invalid_range");
    const tableTotal = result.records.length;
    result.records = exportAll ? result.records : result.records.slice(offset, offset + 50);
    const historySelect = selectors(user, input, "i");
    const histories = (await tx.execute({ sql: `SELECT i.platform_key,i.shop_key,i.imported_at,i.summary FROM ra_imports i
      WHERE ${historySelect.where} ORDER BY i.imported_at DESC LIMIT 12`, args: historySelect.args })).rows;
    await tx.commit();
    return { ...result, tableTotal, offset, nextOffset: offset + 50 < tableTotal ? offset + 50 : null,
      scopes: scopeRows.map(row => ({ platformKey: row.platform_key, shopKey: row.shop_key, shopName: row.shop_name, version: row.version, updatedAt: row.updated_at, records: Number(row.records) })),
      imports: histories.map(row => ({ platformKey: row.platform_key, shopKey: row.shop_key, importedAt: row.imported_at, ...JSON.parse(row.summary) })) };
  } catch (error) { await tx.rollback(); throw error; }
  finally { tx.close(); }
}
async function exportBase(user, input) {
  const selected = scope(input);
  return withTransaction(async tx => {
    const current = await readScope(tx, user, selected);
    return { type: "kanri-returns-analysis", version: 1, exportedAt: new Date().toISOString(), shopName: current.metadata?.shop_name || selected.shopName,
      platformKey: selected.platformKey, data: current.data };
  });
}
async function clear(user, input) {
  const selected = scope(input);
  return withTransaction(async tx => {
    const before = await readScope(tx, user, selected);
    if (!before.metadata || input.expectedVersion !== before.version) fail("ra_preview_expired", 409);
    const args = [user, selected.platformKey, selected.shopKey];
    await tx.execute({ sql: "DELETE FROM ra_records WHERE user_id=? AND platform_key=? AND shop_key=?", args });
    await tx.execute({ sql: "DELETE FROM ra_imports WHERE user_id=? AND platform_key=? AND shop_key=?", args });
    const version = new Date(Math.max(Date.now(), (Date.parse(before.version) || 0) + 1)).toISOString();
    await tx.execute({ sql: "UPDATE ra_scopes SET version=?,updated_at=? WHERE user_id=? AND platform_key=? AND shop_key=?", args: [version, version, ...args] });
    return { ok: true, version };
  });
}
module.exports = { preview, apply, list, exportBase, clear, previewInTransaction, applyInTransaction };
