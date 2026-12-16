import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";
const require = createRequire(import.meta.url);
const nativeFetch = globalThis.fetch;
const BASE = "/api/order-margins";
let info, token, otherToken;

const order = (id, extra = {}) => ({
  id, day: "2026-10-03", dateCreated: "2026-10-03T12:00:00-03:00", status: "paid", statusText: "Entregue", currency: "BRL",
  grossCents: 10000, refundedCents: 0, refundsKnown: true, saleFeeCents: 1000, shippingCents: 500,
  items: [{ title: "Vestido", sku: "SKU-A", quantity: 2 }], source: "vendas.xlsx", ...extra
});

async function request(path, { method = "GET", body, auth = token } = {}) {
  return nativeFetch(info.url + BASE + path, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}

beforeAll(async () => {
  resetTestDb();
  info = await require("../../src/server/index").startServer({ port: 0, host: "127.0.0.1" });
  for (const username of ["margin-import-user", "margin-import-other"]) {
    const response = await nativeFetch(info.url + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: "safe-password-123" }) });
    const data = await response.json();
    if (username === "margin-import-user") token = data.sessionToken; else otherToken = data.sessionToken;
  }
});
afterAll(async () => { await require("../../src/server/index").stopServer(); await cleanupTestDb(); });

describe("API de pedidos importados por planilha", () => {
  it("importa, lista e não duplica ao reimportar", async () => {
    const first = await request("/import", { method: "POST", body: { orders: [order("111"), order("222", { status: "cancelled", statusText: "Cancelada pelo comprador", grossCents: 8000 })] } });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ imported: 2, total: 2 });
    const again = await request("/import", { method: "POST", body: { orders: [order("111")] } });
    expect(await again.json()).toMatchObject({ imported: 1, total: 2 });
    const list = await (await request("?from=2026-10-01&to=2026-10-31")).json();
    expect(list.total).toBe(2);
    expect(list.summary.calculated).toBe(0);
    expect(list.records.find(row => row.order.id === "111").order.saleFeeCents).toBe(1000);
  });

  it("salva custos, calcula a margem e filtra por resultado", async () => {
    const costs = { productCostCents: 4000, packagingCents: 100, taxCents: 600, otherCents: 100,
      feeOverrideCents: null, shippingOverrideCents: null, productRefundCents: null, includedChargeIds: [], reviewed: true, note: "Conferido" };
    const saved = await request("/111/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } });
    expect(saved.status).toBe(200);
    const data = await saved.json();
    expect(data.calculation).toMatchObject({ ready: true, profitCents: 3700, marginPercent: 37, estimated: false });
    expect(data.calculation.costs).toMatchObject({ feeCents: 1000, shippingCents: 500 });
    const list = await (await request("?from=2026-10-01&to=2026-10-31&margin=profit")).json();
    expect(list.total).toBe(1);
    expect(list.summary).toMatchObject({ profitCents: 3700, marginPercent: 37 });
    const reimported = await request("/import", { method: "POST", body: { orders: [order("111", { grossCents: 12000 })] } });
    expect(await reimported.json()).toMatchObject({ imported: 1, total: 2 });
    const kept = await (await request("/111")).json();
    expect(kept.settings).toMatchObject({ productCostCents: 4000, reviewed: true, note: "Conferido" });
    expect(kept.calculation.profitCents).toBe(5700);
  });

  it("rejeita valores inválidos e conflitos de edição", async () => {
    const costs = { productCostCents: 1000, packagingCents: 0, taxCents: 0, otherCents: 0,
      feeOverrideCents: null, shippingOverrideCents: null, productRefundCents: null, includedChargeIds: [], reviewed: true, note: "" };
    expect((await request("/111/costs", { method: "POST", body: { costs: { ...costs, taxCents: -1 }, expectedUpdatedAt: "" } })).status).toBe(400);
    expect((await request("/111/costs", { method: "POST", body: { costs: { ...costs, includedChargeIds: ["x"] }, expectedUpdatedAt: "" } })).status).toBe(400);
    expect((await request("/111/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } })).status).toBe(409);
  });

  it("isola os dados por usuário e exige autenticação", async () => {
    expect((await request("?from=2026-10-01&to=2026-10-31", { auth: null })).status).toBe(401);
    expect(await (await request("?from=2026-10-01&to=2026-10-31", { auth: otherToken })).json()).toMatchObject({ total: 0 });
    expect((await request("/999", { auth: otherToken })).status).toBe(404);
  });

  it("mantém o mesmo número de pedido em plataformas diferentes e filtra por plataforma", async () => {
    const imported = await request("/import", { method: "POST", body: { orders: [
      order("111", { platformKey: "tiktok", shopName: "TikTok" })
    ] } });
    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({ imported: 1, total: 3 });

    const tiktok = await (await request("?from=2026-10-01&to=2026-10-31&platform=tiktok")).json();
    expect(tiktok.total).toBe(1);
    expect(tiktok.records[0].order).toMatchObject({ id: "111", platformKey: "tiktok", shopName: "TikTok" });
    expect((await (await request("?from=2026-10-01&to=2026-10-31&platform=mercado-livre")).json()).total).toBe(2);
    expect((await (await request("?from=2026-10-01&to=2026-10-31")).json()).total).toBe(3);

    const scoped = await (await request("/tiktok/111")).json();
    expect(scoped.order.platformKey).toBe("tiktok");
    const legacy = await (await request("/111")).json();
    expect(legacy.order).toMatchObject({ platformKey: "mercado-livre", grossCents: 12000 });
  });

  it("salva custos de ads e afiliados na plataforma do pedido", async () => {
    const costs = { productCostCents: 4000, packagingCents: 100, taxCents: 600, otherCents: 100,
      feeOverrideCents: null, shippingOverrideCents: null, productRefundCents: null,
      adsCents: 300, affiliateCents: 200, includedChargeIds: [], reviewed: true, note: "" };
    const saved = await request("/tiktok/111/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } });
    expect(saved.status).toBe(200);
    const data = await saved.json();
    expect(data.calculation.costs).toMatchObject({ adsCents: 300, affiliateCents: 200 });
    expect(data.calculation.profitCents).toBe(3200);
    // A rota legada sem plataforma resolve para a loja padrão, não para a TikTok.
    const legacy = await (await request("/111")).json();
    expect(legacy.settings.adsCents ?? null).toBeNull();
    expect((await request("/import", { method: "POST", body: { orders: [
      order("444", { platformKey: "Plataforma Inválida!" })
    ] } })).status).toBe(400);
  });

  it("exclui somente os pedidos da plataforma filtrada", async () => {
    const cleared = await request("?platform=tiktok", { method: "DELETE" });
    expect(await cleared.json()).toMatchObject({ removed: 1 });
    expect((await (await request("?from=2026-10-01&to=2026-10-31&platform=tiktok")).json()).total).toBe(0);
    expect((await (await request("?from=2026-10-01&to=2026-10-31")).json()).total).toBe(2);
  });

  it("exclui a base importada quando solicitado", async () => {
    const cleared = await request("", { method: "DELETE" });
    expect(await cleared.json()).toMatchObject({ ok: true, removed: 2 });
    expect((await (await request("?from=2026-10-01&to=2026-10-31")).json()).total).toBe(0);
  });

  it("aplica a tarifa padrão da plataforma quando o perfil nunca foi salvo no servidor", async () => {
    // Este usuário nunca salvou pricing no servidor: sem o fallback de
    // preset, a tarifa ficaria pendente mesmo com a plataforma cadastrada.
    const imported = await request("/import", { method: "POST", body: { orders: [
      order("555", { saleFeeCents: null, shippingCents: null })
    ] } });
    expect(imported.status).toBe(200);
    const list = await (await request("?from=2026-10-01&to=2026-10-31")).json();
    const record = list.records.find(row => row.order.id === "555");
    // Mercado Livre: 12% sobre R$ 100,00 + R$ 6,50 de taxa fixa
    expect(record.calculation.costs.feeCents).toBe(1850);
    expect(record.calculation.sources.fee).toBe("platform");
    expect(record.calculation.costs.shippingCents).toBeNull();
    expect(record.calculation.sources.shipping).toBe("none");
  });

  it("conta criados/atualizados na reimportação e registra o histórico", async () => {
    const first = await (await request("/import", { method: "POST", body: { orders: [order("777")] } })).json();
    expect(first).toMatchObject({ imported: 1, created: 1, updated: 0, ignored: 0 });
    const again = await (await request("/import", { method: "POST", body: { orders: [order("777", { grossCents: 11000 })] } })).json();
    expect(again).toMatchObject({ imported: 1, created: 0, updated: 1 });
    const list = await (await request("?from=2026-10-01&to=2026-10-31&q=777")).json();
    expect(list.total).toBe(1);
    const history = await (await request("/imports")).json();
    expect(Array.isArray(history)).toBe(true);
    expect(history[0]).toMatchObject({ orders: 1 });
    expect(history.some(row => row.created === 1 && row.updated === 0)).toBe(true);
    expect(history.some(row => row.created === 0 && row.updated === 1)).toBe(true);
  });

  it("filtra margem abaixo da meta e ordena por lucro", async () => {
    const costs = { productCostCents: 4000, packagingCents: 100, taxCents: 600, otherCents: 100,
      feeOverrideCents: null, shippingOverrideCents: null, productRefundCents: null,
      adsCents: null, affiliateCents: null, includedChargeIds: [], reviewed: true, note: "" };
    const saved = await (await request("/777/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } })).json();
    // gross 11000 (reimportado) - (1000+500+4000+100+600+100) = 4700 -> 42,7%
    expect(saved.calculation.profitCents).toBe(4700);
    const second = await (await request("/import", { method: "POST", body: { orders: [order("888", { grossCents: 20000 })] } })).json();
    expect(second.created).toBe(1);
    await request("/888/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } });

    const db = require("../../src/db");
    await db.execute(
      "INSERT INTO app_settings(user_id, pricing_json, updated_at) VALUES(?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET pricing_json=excluded.pricing_json",
      ["margin-import-user", JSON.stringify({ profiles: { "mercado-livre": { marginGoalPercent: 50, sourceType: "custom" } } }), new Date().toISOString()]
    );
    const belowGoal = await (await request("?from=2026-10-01&to=2026-10-31&margin=below_goal")).json();
    // 888: 13700/20000 = 68,5% (acima da meta); 777: 42,7% (abaixo).
    expect(belowGoal.records.filter(record => ["777", "888"].includes(record.order.id)).map(record => record.order.id)).toEqual(["777"]);
    expect(belowGoal.summary.belowGoalCount).toBeGreaterThanOrEqual(1);
    const sorted = await (await request("?from=2026-10-01&to=2026-10-31&sort=profit")).json();
    const ids = sorted.records.map(record => record.order.id);
    expect(ids.indexOf("888")).toBeLessThan(ids.indexOf("777"));
  });
});
