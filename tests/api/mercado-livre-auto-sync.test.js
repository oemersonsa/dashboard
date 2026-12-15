import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { createRequire } from "node:module";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";
const require = createRequire(import.meta.url);
const nativeFetch = globalThis.fetch;
let db, config, automatic, marketplace, dashboard, stateService, info, token, otherToken;
let orders, providerStatus, calls, onOrders;
const base = "/api/integrations/mercado-livre";
const request = (path, { method = "GET", body, auth = token } = {}) => nativeFetch(info.url + base + path, {
  method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {})
});
const cron = secret => nativeFetch(info.url + "/api/cron/mercado-livre", { headers: secret ? { Authorization: `Bearer ${secret}` } : {} });
const enable = () => automatic.configure("daily-user", { enabled: false, platformKey: "ml" });
// Janela móvel de 31 dias em America/Sao_Paulo (mesmo cálculo do antigo serviço automático).
function dateRange(now = new Date()) {
  const to = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const from = new Date(Date.parse(`${to}T12:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  return { from, to, kind: "orders" };
}
// Fluxo manual atual: sincroniza todas as páginas e aplica preview→apply no dashboard.
async function syncAndApply(user = "daily-user", platformKey = "ml") {
  const dates = dateRange();
  let offset = 0;
  for (;;) {
    const result = await marketplace.sync(user, { ...dates, offset });
    if (result.nextOffset === null) break;
    offset = result.nextOffset;
  }
  const preview = await dashboard.preview(user, { ...dates, platformKey });
  return dashboard.apply(user, { ...dates, platformKey, fingerprint: preview.fingerprint });
}
async function sales() {
  return db.queryAll("SELECT p.platform_key, s.month, s.date, s.amount, s.orders_count, s.refund_amount FROM sales s JOIN platforms p ON p.id=s.platform_id ORDER BY p.platform_key, month, date");
}
beforeAll(async () => {
  resetTestDb();
  config = require("../../src/config/env");
  Object.assign(config, { APP_ORIGIN: "https://kanri.example", ML_REDIRECT_URI: "https://kanri.example/api/integrations/mercado-livre/callback",
    ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "private-client-secret", ML_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString("base64") });
  info = await require("../../src/server/index").startServer({ port: 0, host: "127.0.0.1" });
  db = require("../../src/db");
  automatic = require("../../src/services/mercado-livre-auto-sync.service");
  marketplace = require("../../src/services/mercado-livre.service");
  dashboard = require("../../src/services/mercado-livre-dashboard.service");
  stateService = require("../../src/services/state.service");
  for (const username of ["daily-user", "daily-other"]) {
    const response = await nativeFetch(info.url + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password: "safe-password-123" }) });
    const result = await response.json();
    if (username === "daily-user") token = result.sessionToken;
    else otherToken = result.sessionToken;
  }
});
beforeEach(async () => {
  config.CRON_SECRET = "private-cron-secret-at-least-16";
  for (const table of ["ml_auto_sync", "ml_sync_windows", "ml_records", "ml_connections", "ml_oauth_states", "ml_order_costs"]) await db.execute(`DELETE FROM ${table}`);
  await stateService.replaceBusinessState("daily-user", { platforms: [
    { key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffff00" },
    { key: "other", name: "Outra", icon: "OT", color: "#ffffff" }
  ], db: {}, goals: {} });
  const dates = dateRange();
  orders = [{ id: 100, seller: { id: 123 }, date_created: `${dates.to}T12:00:00-03:00`, status: "paid", currency_id: "BRL",
    order_items: [{ quantity: 2, unit_price: 12.34, item: { title: "Produto" } }] }];
  calls = []; providerStatus = 200; onOrders = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    const parsed = new URL(url);
    calls.push(parsed.pathname);
    if (parsed.pathname === "/oauth/token") return new Response(JSON.stringify({ access_token: "private-access", refresh_token: "private-refresh", user_id: 123, expires_in: 3600 }));
    if (parsed.pathname === "/users/me") return new Response(JSON.stringify({ id: 123, nickname: "Loja" }));
    expect(parsed.pathname).toBe("/orders/search");
    if (onOrders) await onOrders(parsed);
    if (providerStatus !== 200) return new Response(JSON.stringify({ message: "PRIVATE_PROVIDER_MESSAGE" }), { status: providerStatus });
    const offset = Number(parsed.searchParams.get("offset"));
    return new Response(JSON.stringify({ results: orders.slice(offset, offset + 50), paging: { total: orders.length } }));
  });
  const started = await marketplace.authorize("daily-user");
  await marketplace.callback(new URLSearchParams({ state: started.state, code: "code" }), started.state);
  calls = [];
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { await require("../../src/server/index").stopServer(); await cleanupTestDb(); });

describe("Mercado Livre manual-only", () => {
  it("rejects automatic enablement and execution while retaining manual configuration", async () => {
    expect((await request("/auto-sync", { auth: null })).status).toBe(401);
    expect((await request("/auto-sync", { method: "POST", auth: otherToken, body: { enabled: true, platformKey: "ml" } })).status).toBe(409);
    expect((await request("/auto-sync", { method: "POST", body: { enabled: true, platformKey: "missing" } })).status).toBe(409);
    expect((await request("/auto-sync", { method: "POST", body: { enabled: "yes" } })).status).toBe(409);
    config.CRON_SECRET = "";
    expect((await request("/auto-sync", { method: "POST", body: { enabled: true, platformKey: "ml" } })).status).toBe(409);
    expect((await request("/auto-sync")).status).toBe(200);
    expect(await automatic.status("daily-user")).toMatchObject({ enabled: false, schedulerConfigured: false });
    expect((await request("/auto-sync/run", { method: "POST" })).status).toBe(409);
    expect(calls).toEqual([]);
    expect(automatic.runUser).toBeUndefined();
    expect(automatic.runDaily).toBeUndefined();
  });
  it("secures cron independently of user sessions and never leaks credentials", async () => {
    await enable();
    expect((await cron()).status).toBe(401);
    expect((await cron(token)).status).toBe(401);
    expect((await cron("wrong")).status).toBe(401);
    config.CRON_SECRET = "";
    expect((await cron()).status).toBe(401);
    config.CRON_SECRET = "private-cron-secret-at-least-16";
    const response = await cron(config.CRON_SECRET);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ disabled: true, reason: "ml_manual_sync_only" });
    expect(calls).toEqual([]);
    expect(await (await request("/auto-sync")).json()).toMatchObject({ enabled: false, pending: false, running: false });
    expect(await (await cron(config.CRON_SECRET)).json()).toMatchObject({ disabled: true });
    const status = JSON.stringify(await (await request("/auto-sync")).json());
    for (const secret of [config.CRON_SECRET, config.ML_CLIENT_SECRET, "private-access", "private-refresh"]) expect(status).not.toContain(secret);
  });
  it("fills sales through manual sync+preview/apply without duplicating on rerun", async () => {
    await enable();
    expect(await syncAndApply()).toMatchObject({ changedDays: 1 });
    expect(await sales()).toMatchObject([{ platform_key: "ml", amount: 24.68, orders_count: 1 }]);
    expect(await syncAndApply()).toMatchObject({ changedDays: 0 });
    expect(await sales()).toHaveLength(1);
    orders[0].status = "cancelled";
    await syncAndApply();
    expect(await sales()).toMatchObject([{ amount: 24.68, refund_amount: 24.68, orders_count: 1 }]);
  });
  it("keeps gross sales and refunds separate through repeat sync, state saves and backup normalization", async () => {
    const template = orders[0];
    orders = [
      { ...template, id: 1, order_items: [{ quantity: 1, unit_price: 23975.98 }] },
      { ...template, id: 2, status: "cancelled", order_items: [{ quantity: 1, unit_price: 3330 }] },
      { ...template, id: 3, status: "cancelled", order_items: [{ quantity: 1, unit_price: 2179 }] },
      { ...template, id: 4, status: "cancelled", cancel_detail: { code: "pack_splitted" }, order_items: [{ quantity: 1, unit_price: 9000 }] },
      { ...template, id: 5, status: "payment_required", order_items: [{ quantity: 1, unit_price: 500 }] }
    ];
    await enable();
    await syncAndApply();
    expect(await sales()).toMatchObject([{ amount: 29484.98, refund_amount: 5509, orders_count: 3 }]);
    const saved = await stateService.getBusinessState("daily-user");
    const { normalizeMonthData } = await import("../../public/scripts/core/state.js");
    const { validateBackup } = await import("../../public/scripts/features/backup/backup.validation.js");
    validateBackup({ version: 3, state: saved });
    const month = Object.keys(saved.db)[0];
    const normalized = { ...saved, db: { ...saved.db, [month]: normalizeMonthData(saved.db[month], saved.platforms) } };
    expect(normalized.db[month].days[0]).toMatchObject({ refunds_ml: 5509, ml: 29484.98 });
    await stateService.replaceBusinessState("daily-user", normalized);
    expect((await stateService.getBusinessState("daily-user")).db[month].days[0]).toMatchObject({ refunds_ml: 5509 });
    const current = await stateService.getBusinessState("daily-user");
    const day = current.db[month].days[0];
    await require("../../src/services/state.patch.service").patchBusinessState("daily-user", {
      months: { [month]: { days: [{ ...day, other: 100, orders_other: 1 }], deletedDays: [], returns: {} } }
    }, current.updatedAt);
    expect((await stateService.getBusinessState("daily-user")).db[month].days[0]).toMatchObject({ refunds_ml: 5509, other: 100 });
    expect(await syncAndApply()).toMatchObject({ changedDays: 0 });
  });
  it("updates refunds independently of gross totals and requires a new complete metric snapshot", async () => {
    await enable();
    await syncAndApply();
    orders[0].payments = [{ transaction_amount_refunded: 100 }];
    expect(await syncAndApply()).toMatchObject({ changedDays: 1 });
    expect(await sales()).toMatchObject([{ amount: 24.68, refund_amount: 24.68 }]);
    await db.execute("UPDATE ml_sync_windows SET metrics_version=0");
    await expect(dashboard.preview("daily-user", { ...dateRange(), platformKey: "ml" })).rejects.toMatchObject({ code: "ml_sync_incomplete" });
    orders[0].payments = [{ transaction_amount_refunded: 5 }];
    await syncAndApply();
    expect(await sales()).toMatchObject([{ amount: 24.68, refund_amount: 5 }]);
  });
  it("preserves other platforms, returns and dates outside the rolling window", async () => {
    const dates = dateRange();
    const today = dates.to.slice(8) + "/" + dates.to.slice(5, 7);
    const months = ["Janeiro", "Fevereiro", "Marco", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    const month = dates.to.slice(0, 4) + "-" + months[Number(dates.to.slice(5, 7)) - 1];
    const platform = await db.queryOne("SELECT id FROM platforms WHERE platform_key='other' AND user_id='daily-user'");
    await db.execute("INSERT INTO sales (user_id,platform_id,month,date,amount,orders_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
      ["daily-user", platform.id, month, today, 200, 2, "now", "now"]);
    const ml = await db.queryOne("SELECT id FROM platforms WHERE platform_key='ml' AND user_id='daily-user'");
    await db.execute("INSERT INTO sales (user_id,platform_id,month,date,amount,orders_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
      ["daily-user", ml.id, "2020-Janeiro", "01/01", 500, 5, "now", "now"]);
    const before = await db.queryAll("SELECT * FROM returns");
    await enable(); await syncAndApply();
    expect(await sales()).toEqual(expect.arrayContaining([
      expect.objectContaining({ platform_key: "other", amount: 200, orders_count: 2 }),
      expect.objectContaining({ platform_key: "ml", month: "2020-Janeiro", amount: 500 })
    ]));
    expect(await db.queryAll("SELECT * FROM returns")).toEqual(before);
  });
  it("keeps incomplete pages out of the dashboard and resumes after failure", async () => {
    orders = Array.from({ length: 51 }, (_, i) => ({ ...orders[0], id: i + 1 }));
    let failPage = true;
    onOrders = async url => { if (Number(url.searchParams.get("offset")) === 50 && failPage) providerStatus = 429; };
    await enable();
    await expect(syncAndApply()).rejects.toMatchObject({ code: "ml_rate_limited" });
    expect(await sales()).toEqual([]);
    failPage = false; providerStatus = 200;
    await syncAndApply();
    expect(await sales()).toMatchObject([{ amount: 1258.68, orders_count: 51 }]);
  });
  it("invalidates stale previews", async () => {
    await enable();
    const dates = dateRange();
    await marketplace.sync("daily-user", { ...dates, offset: 0 });
    const preview = await dashboard.preview("daily-user", { ...dates, platformKey: "ml" });
    await syncAndApply();
    await expect(dashboard.apply("daily-user", { ...dates, platformKey: "ml", fingerprint: preview.fingerprint })).rejects.toMatchObject({ code: "ml_preview_expired" });
  });
  it("disconnects the platform mapping while preserving imported sales and manual costs", async () => {
    await enable(); await syncAndApply();
    await db.execute("INSERT INTO ml_order_costs (user_id,seller_id,order_id,payload,updated_at) VALUES ('daily-user','123','100','{}','now')");
    const before = await sales();
    await marketplace.disconnect("daily-user");
    expect(await db.queryOne("SELECT * FROM ml_auto_sync")).toBeNull();
    // Custos manuais são preservados intencionalmente (ver order-margins.test.js).
    expect(await db.queryOne("SELECT * FROM ml_order_costs")).not.toBeNull();
    expect(await sales()).toEqual(before);
  });
});
