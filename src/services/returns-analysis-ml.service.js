const crypto = require("node:crypto");
const { queryAll, queryOne, execute, withTransaction } = require("../db");
const ml = require("./mercado-livre.service");
const analysis = require("./returns-analysis.service");
const calc = import("../../public/scripts/features/returns-analysis/returns-analysis-ml.calc.mjs");
const { fail } = require("../utils/fail");
const read = (path, account) => ml.remote(path, { headers: { Authorization: `Bearer ${account.accessToken}`, "x-format-new": "true" }, signal: AbortSignal.timeout(6000) });
const blocks = (from, to) => {
  const result = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += 31 * 86400000) result.push({ from: new Date(day).toISOString().slice(0, 10), to: new Date(Math.min(Date.parse(to), day + 30 * 86400000)).toISOString().slice(0, 10) });
  return result;
};
async function load(tx, user, id) {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) fail("ra_ml_run_required");
  const run = (await tx.execute({ sql: "SELECT * FROM ra_ml_runs WHERE user_id=? AND id=?", args: [user, id] })).rows[0];
  if (!run) fail("ra_ml_run_not_found", 404);
  if (Number(run.expires_at) <= Date.now()) fail("ra_ml_run_expired", 409);
  const account = await ml.accountFor(user, run.seller_id, tx);
  if (account.generation !== run.connection_generation) fail("ml_connection_changed", 409);
  return run;
}
function publicRun(run) { return { id: run.id, sellerId: run.seller_id, platformKey: run.platform_key, shopKey: run.shop_key, shopName: run.shop_name,
  from: run.from_date, to: run.to_date, version: Number(run.version), status: run.status, progress: JSON.parse(run.cursor), expiresAt: Number(run.expires_at) }; }
async function status(user) {
  const connection = await ml.status(user);
  const runs = await queryAll("SELECT * FROM ra_ml_runs WHERE user_id=? AND expires_at>? AND status IN ('collecting','ready') ORDER BY created_at DESC LIMIT 4", [user, Date.now()]);
  return { ...connection, runs: runs.map(publicRun) };
}
async function start(user, input) {
  const dates = ml.range(input, 93);
  const account = await ml.connection(user, input.sellerId);
  return withTransaction(async tx => {
    const current = await ml.accountFor(user, account.seller_id, tx);
    if (current.generation !== account.generation) fail("ml_connection_changed", 409);
    const platform = (await tx.execute({ sql: "SELECT platform_key FROM platforms WHERE user_id=? AND platform_key=? AND archived=0", args: [user, String(input.platformKey || "")] })).rows[0];
    if (!platform) fail("ra_platform_required");
    // Só checkpoints expirados do próprio usuário são descartados.
    const expired = (await tx.execute({ sql: "SELECT id FROM ra_ml_runs WHERE user_id=? AND expires_at<=?", args: [user, Date.now()] })).rows;
    for (const row of expired) {
      await tx.execute({ sql: "DELETE FROM ra_ml_stage WHERE run_id=?", args: [row.id] });
      await tx.execute({ sql: "DELETE FROM ra_ml_runs WHERE id=?", args: [row.id] });
    }
    const existing = (await tx.execute({ sql: "SELECT * FROM ra_ml_runs WHERE user_id=? AND seller_id=? AND status IN ('collecting','ready')", args: [user, account.seller_id] })).rows;
    if (existing.length) fail("ra_ml_run_exists", 409);
    const run = { id: crypto.randomUUID(), user_id: user, seller_id: account.seller_id, platform_key: platform.platform_key, shop_key: `ml-${account.seller_id}`,
      shop_name: `${account.nickname || "Mercado Livre"} (${account.seller_id})`.slice(0, 80), connection_generation: account.generation,
      from_date: dates.from, to_date: dates.to, cursor: JSON.stringify({ phase: "orders", block: 0, offset: 0, orders: 0, claims: 0, details: 0 }),
      version: 0, status: "collecting", expires_at: Date.now() + 3600000, created_at: new Date().toISOString() };
    await tx.execute({ sql: `INSERT INTO ra_ml_runs(id,user_id,seller_id,platform_key,shop_key,shop_name,connection_generation,from_date,to_date,cursor,expires_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, args: [run.id, user, run.seller_id, run.platform_key, run.shop_key, run.shop_name, run.connection_generation, run.from_date, run.to_date, run.cursor, run.expires_at, run.created_at] });
    return publicRun(run);
  });
}
const stageWrite = (run, kind, key, payload, done = 0) => ({ sql: `INSERT INTO ra_ml_stage(run_id,kind,record_key,payload,done) VALUES(?,?,?,?,?)
  ON CONFLICT(run_id,kind,record_key) DO UPDATE SET payload=excluded.payload,done=excluded.done`, args: [run.id, kind, key, JSON.stringify(payload), done] });
const placeholder = (run, kind, id) => ({ sql: "INSERT OR IGNORE INTO ra_ml_stage(run_id,kind,record_key,payload,done) VALUES(?,?,?,'{}',0)", args: [run.id, kind, id] });
async function optional(path, account, parse, issues, code) {
  try { return parse(await read(path, account)); }
  catch (error) {
    if (["ml_rate_limited", "ml_reconnect_required", "ml_connection_busy"].includes(error.code)) throw error;
    issues.push(`${code}:${["ml_permission_denied", "ml_resource_not_found", "ml_unavailable"].includes(error.code) ? error.code : "unavailable"}`);
    return null;
  }
}
async function detail(run, account, id) {
  const c = await calc, raw = await read(`/post-purchase/v1/claims/${id}`, account), claim = c.mlClaim(raw, run.seller_id);
  if (claim.id !== id) fail("ml_invalid_response", 502);
  const issues = [];
  const returned = claim.hasReturn ? await optional(`/post-purchase/v2/claims/${id}/returns`, account, value => c.mlReturn(value, id), issues, "return") : null;
  let reason = claim.reasonId;
  if (/^[a-z0-9_-]{1,80}$/i.test(claim.reasonId)) {
    const value = await optional(`/post-purchase/v1/claims/reasons/${claim.reasonId}`, account, row => {
      if (row.id !== claim.reasonId) fail("ml_invalid_response", 502);
      return String(row.detail || row.name || claim.reasonId).slice(0, 350);
    }, issues, "reason");
    if (value) reason = `${claim.reasonId} — ${value}`;
  }
  const reviews = returned?.reviewRequired ? await optional(`/post-purchase/v1/returns/${returned.id}/reviews`, account, c.mlReviews, issues, "reviews") : [];
  const shipments = [];
  const references = returned?.shipments || [];
  for (let i = 0; i < references.length; i += 2) {
    // Duas leituras independentes por vez, mantendo a chamada abaixo de 55 s.
    const values = await Promise.all(references.slice(i, i + 2).map(async ref => await optional(`/shipments/${ref.id}`, account, row => c.mlShipment(row, ref), issues, "shipment") || ref));
    shipments.push(...values);
  }
  return { claim, returned, reason, reviews: reviews || [], shipments, issues };
}
async function work(run, account) {
  const c = await calc, cursor = JSON.parse(run.cursor), windows = blocks(run.from_date, run.to_date), writes = [];
  if (["orders", "claims_created", "claims_updated"].includes(cursor.phase)) {
    const window = windows[cursor.block], dates = ml.range(window, 31), orders = cursor.phase === "orders";
    const params = new URLSearchParams({ limit: "50", offset: String(cursor.offset) });
    if (orders) {
      params.set("seller", run.seller_id); params.set("order.status", "paid,cancelled"); params.set("sort", "date_asc");
      params.set("order.date_created.from", dates.start); params.set("order.date_created.to", dates.end);
    } else {
      const field = cursor.phase === "claims_created" ? "date_created" : "last_updated";
      params.set("players.user_id", run.seller_id); params.set("players.role", "respondent"); params.set("sort", `${field}:asc`);
      params.set("range", `${field}:after:${dates.start},before:${dates.end}`);
    }
    const page = await read(`${orders ? "/orders/search" : "/post-purchase/v1/claims/search"}?${params}`, account), records = orders ? page.results : page.data;
    if (!Array.isArray(records) || records.length > 50 || !Number.isInteger(page.paging?.total) || page.paging.total < 0 || !records.length && cursor.offset < page.paging.total) fail("ml_invalid_response", 502);
    if (page.paging.total > 9950) fail("ml_range_too_large");
    for (const raw of records) {
      const value = orders ? c.mlOrder(raw, run.seller_id) : c.mlClaim(raw, run.seller_id);
      const date = orders ? value.soldAt : cursor.phase === "claims_created" ? value.createdAt : value.updatedAt;
      if (!date || date.slice(0, 10) < window.from || date.slice(0, 10) > window.to) fail("ml_invalid_response", 502);
      writes.push(orders ? stageWrite(run, "orders", value.id, value, 1) : placeholder(run, "claims", value.id));
    }
    if (orders) cursor.orders += records.length;
    else cursor.claims += records.length;
    if (cursor.offset + records.length < page.paging.total) cursor.offset += records.length;
    else if (++cursor.block < windows.length) cursor.offset = 0;
    else { cursor.phase = orders ? "claims_created" : cursor.phase === "claims_created" ? "claims_updated" : "known"; cursor.block = 0; cursor.offset = 0; }
  } else if (cursor.phase === "known") {
    const rows = await queryAll("SELECT payload FROM ra_records WHERE user_id=? AND platform_key=? AND shop_key=? AND kind='cases'", [run.user_id, run.platform_key, run.shop_key]);
    for (const row of rows) {
      const value = JSON.parse(row.payload);
      if (value.api?.provider === "mercadoLivre" && value.api.sellerId === run.seller_id) for (const claim of value.api.claims) writes.push(placeholder(run, "claims", c.mlId(claim.id)));
    }
    cursor.phase = "details";
  } else if (cursor.phase === "details") {
    const count = await queryOne("SELECT COUNT(*) AS n FROM ra_ml_stage WHERE run_id=? AND kind='claims'", [run.id]);
    if (Number(count.n) > 2000) fail("ml_range_too_large");
    const next = await queryOne("SELECT record_key FROM ra_ml_stage WHERE run_id=? AND kind='claims' AND done=0 ORDER BY record_key LIMIT 1", [run.id]);
    if (!next) cursor.phase = "linked_orders";
    else {
      const bundle = await detail(run, account, next.record_key);
      writes.push(stageWrite(run, "bundles", bundle.claim.id, bundle, 1), stageWrite(run, "claims", bundle.claim.id, { id: bundle.claim.id }, 1));
      const orderIds = new Set((bundle.returned?.orders || []).map(row => row.orderId));
      if (bundle.claim.resource === "order") orderIds.add(bundle.claim.resourceId);
      for (const id of orderIds) writes.push(placeholder(run, "orders", c.mlId(id)));
      for (const id of bundle.returned?.claimIds || []) writes.push(placeholder(run, "claims", id));
      cursor.details++;
    }
  } else if (cursor.phase === "linked_orders") {
    const next = await queryOne("SELECT record_key FROM ra_ml_stage WHERE run_id=? AND kind='orders' AND done=0 ORDER BY record_key LIMIT 1", [run.id]);
    if (!next) cursor.phase = "ready";
    else {
      const order = c.mlOrder(await read(`/orders/${next.record_key}`, account), run.seller_id);
      if (order.id !== next.record_key) fail("ml_invalid_response", 502);
      writes.push(stageWrite(run, "orders", order.id, order, 1));
    }
  }
  return { cursor, writes, status: cursor.phase === "ready" ? "ready" : "collecting" };
}
async function step(user, input) {
  if (!input?.runId) return start(user, input);
  const lease = crypto.randomUUID();
  const run = await withTransaction(async tx => {
    const run = await load(tx, user, input.runId);
    if (Number(run.version) !== input.expectedVersion) fail("ra_ml_run_changed", 409);
    if (run.status !== "collecting") return run;
    if (Number(run.lock_until) > Date.now()) fail("ra_ml_run_busy", 409);
    await tx.execute({ sql: "UPDATE ra_ml_runs SET lock_id=?,lock_until=? WHERE id=?", args: [lease, Date.now() + 55000, run.id] });
    return run;
  });
  if (run.status !== "collecting") return publicRun(run);
  // Heartbeat: renova o lease enquanto um claim lento está em andamento,
  // evitando que o progresso seja descartado e refeito em loop.
  const heartbeat = setInterval(() => {
    execute("UPDATE ra_ml_runs SET lock_until=? WHERE id=? AND lock_id=?", [Date.now() + 55000, run.id, lease]).catch(() => {});
  }, 20000);
  heartbeat.unref?.();
  try {
    const account = await ml.connection(user, run.seller_id);
    if (account.generation !== run.connection_generation) fail("ml_connection_changed", 409);
    const result = await work(run, account);
    return await withTransaction(async tx => {
      const fresh = await load(tx, user, run.id);
      if (fresh.lock_id !== lease || Number(fresh.version) !== Number(run.version) || Number(fresh.lock_until) <= Date.now()) fail("ra_ml_run_changed", 409);
      if (result.writes.length) await tx.batch(result.writes);
      const count = (await tx.execute({ sql: "SELECT COUNT(*) AS n FROM ra_ml_stage WHERE run_id=?", args: [run.id] })).rows[0];
      if (Number(count.n) > 19000) fail("ra_limit");
      fresh.cursor = JSON.stringify(result.cursor); fresh.status = result.status; fresh.version = Number(run.version) + 1;
      await tx.execute({ sql: "UPDATE ra_ml_runs SET cursor=?,status=?,version=?,lock_id=NULL,lock_until=0 WHERE id=?", args: [fresh.cursor, fresh.status, fresh.version, run.id] });
      return publicRun(fresh);
    });
  } finally {
    clearInterval(heartbeat);
    await execute("UPDATE ra_ml_runs SET lock_id=NULL,lock_until=0 WHERE user_id=? AND id=? AND lock_id=?", [user, run.id, lease]).catch(() => {});
  }
}
async function snapshot(tx, user, run) {
  if (run.status !== "ready") fail("ra_ml_sync_incomplete", 409);
  const rows = (await tx.execute({ sql: "SELECT kind,payload FROM ra_ml_stage WHERE run_id=? AND done=1 ORDER BY kind,record_key", args: [run.id] })).rows;
  const orders = rows.filter(row => row.kind === "orders").map(row => JSON.parse(row.payload)), bundles = rows.filter(row => row.kind === "bundles").map(row => JSON.parse(row.payload));
  const cases = (await calc).mlCases(bundles, orders, run.seller_id), ids = new Set(cases.map(row => row.id)), refreshed = new Set(bundles.map(row => row.claim.id));
  const existing = (await tx.execute({ sql: "SELECT record_key,payload FROM ra_records WHERE user_id=? AND platform_key=? AND shop_key=? AND kind='cases'", args: [user, run.platform_key, run.shop_key] })).rows;
  const pruneCaseIds = existing.filter(row => {
    const value = JSON.parse(row.payload);
    return !ids.has(row.record_key) && value.api?.sellerId === run.seller_id && value.api?.provider === "mercadoLivre" && value.api.claims.some(claim => refreshed.has(claim.id));
  }).map(row => row.record_key);
  return { input: { platformKey: run.platform_key, shopKey: run.shop_key, shopName: run.shop_name, data: { orders, cases, stats: [] } }, options: { allowEmpty: true, pruneCaseIds },
    warnings: [...new Set(["Período de criação dos pedidos; reclamações são buscadas por criação e última atualização. Casos já importados também são revisados.",
      "O reembolso total do pedido pode incluir frete e outros casos. Ele não é rateado nem atribuído automaticamente a uma devolução.",
      ...(cases.some(row => row.api.issues.length) ? ["Há evidências indisponíveis ou itens sem associação segura. Esses casos ficam para conferência, fora do ranking finalizado."] : [])])] };
}
async function preview(user, input) {
  return withTransaction(async tx => {
    const run = await load(tx, user, input?.runId), data = await snapshot(tx, user, run);
    const result = await analysis.previewInTransaction(tx, user, data.input, data.options);
    await tx.execute({ sql: "UPDATE ra_ml_runs SET fingerprint=? WHERE id=?", args: [result.fingerprint, run.id] });
    return { ...result, run: publicRun(run), warnings: data.warnings, sample: data.input.data.cases.slice(0, 20).map(row => ({ id: row.id, orderId: row.orderId, status: row.status, reason: row.reason, issues: row.api.issues })) };
  });
}
async function apply(user, input) {
  return withTransaction(async tx => {
    const run = await load(tx, user, input?.runId);
    if (!run.fingerprint || input.fingerprint !== run.fingerprint) fail("ra_preview_expired", 409);
    const data = await snapshot(tx, user, run);
    const result = await analysis.applyInTransaction(tx, user, { ...data.input, fingerprint: input.fingerprint }, data.options);
    await tx.execute({ sql: "DELETE FROM ra_ml_stage WHERE run_id=?", args: [run.id] });
    await tx.execute({ sql: "DELETE FROM ra_ml_runs WHERE id=?", args: [run.id] });
    return { ...result, from: run.from_date, to: run.to_date };
  });
}
async function cancel(user, input) {
  return withTransaction(async tx => {
    // Permite descartar inclusive um checkpoint invalidado por reconexão.
    const run = (await tx.execute({ sql: "SELECT id FROM ra_ml_runs WHERE user_id=? AND id=?", args: [user, String(input?.runId || "")] })).rows[0];
    if (!run) fail("ra_ml_run_not_found", 404);
    await tx.execute({ sql: "DELETE FROM ra_ml_stage WHERE run_id=?", args: [run.id] });
    await tx.execute({ sql: "DELETE FROM ra_ml_runs WHERE id=?", args: [run.id] });
    return { ok: true };
  });
}
module.exports = { status, step, preview, apply, cancel };
