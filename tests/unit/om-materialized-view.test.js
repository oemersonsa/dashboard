import { describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { materializedFrom } = require("../../src/services/order-margins.service.js");

const ORDER_COLS = ["gross_cents", "seller_discount_cents", "fee_cents", "shipping_cents",
  "tax_cents", "product_cents", "packaging_cents", "other_cents", "ads_cents",
  "affiliate_cents", "product_refund_cents", "credit_cents", "extra_charges_cents"];

async function freshDb() {
  const db = createClient({ url: "file::memory:" });
  for (const name of ["001_initial", "017_order_margins_import", "019_order_margins_platforms", "020_order_margins_imports"]) {
    await require(`../../src/db/migrations/${name}.js`).up(db);
  }
  await db.execute("INSERT INTO users(username,created_at,updated_at) VALUES ('u1','v1','v1')");
  return db;
}

function orderRow(id, payloadExtra, cols) {
  const payload = JSON.stringify({
    id, platformKey: "mercado-livre", day: "2026-10-03", status: "paid", currency: "BRL",
    grossCents: 10000, sellerDiscountCents: 0, saleFeeCents: 1000, shippingCents: 500,
    taxCents: 600, refundedCents: 0, refundsKnown: true, returnState: "none",
    items: [{ title: "Vestido", sku: "SKU-A", quantity: 2 }], ...payloadExtra
  });
  const values = ORDER_COLS.map(column => cols[column] ?? null);
  return {
    sql: `INSERT INTO om_orders(user_id, platform_key, order_id, date_created, payload, imported_at, ${ORDER_COLS.join(", ")})
          VALUES('u1','mercado-livre',?,'2026-10-03',?,'v1'${values.map(() => ",?").join("")})`,
    args: [id, payload, ...values]
  };
}

const FULL = {
  gross_cents: 10000, seller_discount_cents: 0, fee_cents: 1000, shipping_cents: 500,
  tax_cents: 600, product_cents: 4000, packaging_cents: 100, other_cents: 100,
  ads_cents: 0, affiliate_cents: 0, product_refund_cents: 0, credit_cents: 0, extra_charges_cents: 0
};

describe("migration 022 (backfill direto) + materializedFrom", () => {
  it("preenche campos diretos do payload sem inventar os resolvidos", async () => {
    const db = await freshDb();
    try {
      const payload = JSON.stringify({
        id: "A1", platformKey: "mercado-livre", day: "2026-10-03", status: "paid", currency: "BRL",
        grossCents: 10000, sellerDiscountCents: 0, saleFeeCents: 1000, shippingCents: 500,
        taxCents: 600, refundedCents: 0, refundsKnown: true, returnState: "none",
        items: [{ title: "Vestido", sku: "SKU-A", quantity: 2 }]
      });
      await db.execute({
        sql: "INSERT INTO om_orders(user_id, platform_key, order_id, date_created, payload, imported_at) VALUES('u1','mercado-livre','A1','2026-10-03',?,'v1')",
        args: [payload]
      });
      await require("../../src/db/migrations/022_om_materialized.js").up(db);
      const row = (await db.execute("SELECT gross_cents, fee_cents, tax_cents, product_cents, credit_cents, extra_charges_cents FROM om_orders WHERE order_id = 'A1'")).rows[0];
      expect(Number(row.gross_cents)).toBe(10000);
      expect(Number(row.fee_cents)).toBe(1000);
      expect(Number(row.tax_cents)).toBe(600);
      expect(row.product_cents).toBeNull();
      expect(Number(row.credit_cents)).toBe(0);
      expect(Number(row.extra_charges_cents)).toBe(0);
    } finally { db.close(); }
  });

  it("resolve tarifa de perfil quando a planilha não informa, e imposto embutido não duplica", () => {
    const base = {
      platformKey: "mercado-livre", grossCents: 10000, saleFeeCents: null, shippingCents: null,
      taxCents: null, taxIncludedInFee: false, refundsKnown: true, refundedCents: 0,
      items: [{ title: "X", sku: "S", quantity: 1 }]
    };
    const pricing = {
      products: [],
      profiles: { "mercado-livre": { commissionRate: 12, fixedFee: 6.5, sourceType: "estimated" } }
    };
    const fromProfile = materializedFrom(base, {}, pricing);
    expect(fromProfile.fee_cents).toBe(1850); // 12% de 100,00 + R$ 6,50

    const included = materializedFrom(
      { ...base, taxIncludedInFee: true, saleFeeCents: 1600 },
      { productCostCents: 3000, packagingCents: 100, otherCents: 0, reviewed: true },
      { products: [], profiles: { "mercado-livre": { commissionRate: 12, fixedFee: 6.5, taxRate: 10, sourceType: "estimated" } } }
    );
    expect(included.tax_cents).toBe(0); // embutido na tarifa: estimativa não soma
    expect(included.fee_cents).toBe(1600);
  });
});

describe("migration 023 (v_order_margin)", () => {
  it("calcula resultado, pendência e elegibilidade na view", async () => {
    const db = await freshDb();
    try {
      await require("../../src/db/migrations/022_om_materialized.js").up(db);
      await require("../../src/db/migrations/023_order_margin_view.js").up(db);
      const reviewed = JSON.stringify({ reviewed: true, includedChargeIds: [], note: "" });
      await db.batch([
        orderRow("OK1", {}, FULL),
        orderRow("CANC", { status: "cancelled" }, FULL),
        orderRow("SEM-CUSTO", {}, { ...FULL, product_cents: null }),
        orderRow("NAO-REV", {}, {
          ...FULL, gross_cents: 20000, fee_cents: 2000, shipping_cents: 1000,
          product_cents: 5000, tax_cents: 1200
        })
      ], "write");
      await db.execute({
        sql: "INSERT INTO om_order_costs(user_id, platform_key, order_id, payload, updated_at) VALUES('u1','mercado-livre','OK1',?,'v1')",
        args: [reviewed]
      });
      await db.execute({
        sql: "INSERT INTO om_order_costs(user_id, platform_key, order_id, payload, updated_at) VALUES('u1','mercado-livre','CANC',?,'v1')",
        args: [reviewed]
      });
      await db.execute({
        sql: "INSERT INTO om_order_costs(user_id, platform_key, order_id, payload, updated_at) VALUES('u1','mercado-livre','SEM-CUSTO',?,'v1')",
        args: [reviewed]
      });
      // NAO-REV sem linha em om_order_costs: não revisado.

      const rows = (await db.execute("SELECT order_id, result_cents, net_revenue_cents, pending FROM v_order_margin ORDER BY order_id")).rows;
      const byId = Object.fromEntries(rows.map(row => [row.order_id, row]));
      expect(Number(byId.OK1.result_cents)).toBe(3700);
      expect(Number(byId.OK1.net_revenue_cents)).toBe(10000);
      expect(Number(byId.OK1.pending)).toBe(0);
      expect(byId.CANC.result_cents).toBeNull();
      expect(Number(byId.CANC.pending)).toBe(0);
      expect(byId["SEM-CUSTO"].result_cents).toBeNull();
      expect(Number(byId["SEM-CUSTO"].pending)).toBe(1);
      expect(byId["NAO-REV"].result_cents).toBeNull();
      expect(Number(byId["NAO-REV"].pending)).toBe(1);
    } finally { db.close(); }
  });
});
