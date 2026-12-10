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

  it("exclui a base importada quando solicitado", async () => {
    const cleared = await request("", { method: "DELETE" });
    expect(await cleared.json()).toMatchObject({ ok: true, removed: 2 });
    expect((await (await request("?from=2026-10-01&to=2026-10-31")).json()).total).toBe(0);
  });
});
