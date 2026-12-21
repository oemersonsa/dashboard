import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";
const require = createRequire(import.meta.url);
const nativeFetch = globalThis.fetch;
const BASE = "/api/order-margins";
let info, token;

const order = (id, extra = {}) => ({
  id, day: "2026-10-03", dateCreated: "2026-10-03T12:00:00-03:00", status: "paid", statusText: "Entregue", currency: "BRL",
  grossCents: 10000, refundedCents: 0, refundsKnown: true, saleFeeCents: 1000, shippingCents: 500,
  items: [{ title: "Vestido", sku: "SKU-A", quantity: 2 }], source: "vendas.xlsx", ...extra
});

async function request(path, { method = "GET", body, auth = token } = {}) {
  return nativeFetch(info.url + BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

beforeAll(async () => {
  process.env.OM_MARGIN_SOURCE = "view";
  resetTestDb();
  info = await require("../../src/server/index").startServer({ port: 0, host: "127.0.0.1" });
  const response = await nativeFetch(info.url + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "margin-view-user", password: "safe-password-123" })
  });
  token = (await response.json()).sessionToken;
});
afterAll(async () => {
  delete process.env.OM_MARGIN_SOURCE;
  await require("../../src/server/index").stopServer();
  await cleanupTestDb();
});

describe("OM_MARGIN_SOURCE=view (F4)", () => {
  it("lista e detalha pela margem materializada/view com os mesmos números do calc", async () => {
    const imported = await request("/import", {
      method: "POST",
      body: { orders: [order("111"), order("222", { status: "cancelled", statusText: "Cancelada" })] }
    });
    expect(imported.status).toBe(200);

    const costs = {
      productCostCents: 4000, packagingCents: 100, taxCents: 600, otherCents: 100,
      feeOverrideCents: null, shippingOverrideCents: null, productRefundCents: null,
      includedChargeIds: [], reviewed: true, note: "Conferido"
    };
    const saved = await request("/111/costs", { method: "POST", body: { costs, expectedUpdatedAt: "" } });
    expect(saved.status).toBe(200);
    const detail = await saved.json();
    expect(detail.calculation).toMatchObject({ ready: true, profitCents: 3700, marginPercent: 37 });
    expect(detail.calculation.costs).toMatchObject({ feeCents: 1000, shippingCents: 500, productCostCents: 4000 });

    const list = await (await request("?from=2026-10-01&to=2026-10-31")).json();
    expect(list.summary).toMatchObject({ calculated: 1, profitCents: 3700, marginPercent: 37 });

    // Reimportação com novo bruto: a materialização acompanha (3700 -> 5700).
    const reimported = await request("/import", { method: "POST", body: { orders: [order("111", { grossCents: 12000 })] } });
    expect(reimported.status).toBe(200);
    const after = await (await request("?from=2026-10-01&to=2026-10-31")).json();
    expect(after.summary).toMatchObject({ profitCents: 5700 });
  });

  it("cancelado não entra como calculado nem como pendente", async () => {
    const list = await (await request("?from=2026-10-01&to=2026-10-31")).json();
    const cancelled = list.records.find(row => row.order.id === "222");
    expect(cancelled.calculation).toMatchObject({ ready: false, profitCents: null });
    expect(list.summary.pending).toBe(0);
  });
});
