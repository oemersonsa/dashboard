import { describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

describe("migration 021 daily_cents", () => {
  it("backfilla centavos a partir dos REAL existentes e é idempotente", async () => {
    const db = createClient({ url: "file::memory:" });
    try {
      await require("../../src/db/migrations/001_initial.js").up(db);
      // Efeito da 012 sobre sales (refund_amount), sem as tabelas ML da 008-011.
      await db.execute("ALTER TABLE sales ADD COLUMN refund_amount REAL NOT NULL DEFAULT 0");
      await db.batch([
        "INSERT INTO users(username,created_at,updated_at) VALUES ('u1','v1','v1')",
        "INSERT INTO platforms(user_id,platform_key,name,icon,color,created_at,updated_at) VALUES ('u1','ml','ML','ML','#ffe600','v1','v1')",
        "INSERT INTO sales(user_id,platform_id,month,date,amount,orders_count,refund_amount,created_at,updated_at) VALUES ('u1',1,'2026-Outubro','01/10',850.5,3,20.25,'v1','v1')",
        "INSERT INTO sales(user_id,platform_id,month,date,amount,orders_count,refund_amount,created_at,updated_at) VALUES ('u1',1,'2026-Outubro','02/10',0.1,1,0,'v1','v1')",
        "INSERT INTO returns(user_id,platform_id,month,amount,created_at,updated_at) VALUES ('u1',1,'2026-Outubro',123.456,'v1','v1')"
      ], "write");

      const migration = require("../../src/db/migrations/021_daily_cents.js");
      await migration.up(db);
      // Segunda execução não duplica nem altera (colunas já existem).
      await migration.up(db);

      const sales = (await db.execute("SELECT amount, amount_cents, refund_cents FROM sales ORDER BY date")).rows;
      expect(sales).toHaveLength(2);
      expect(Number(sales[0].amount_cents)).toBe(85050);
      expect(Number(sales[0].refund_cents)).toBe(2025);
      expect(Number(sales[1].amount_cents)).toBe(10);
      expect(Number(sales[1].refund_cents)).toBe(0);

      const returns = (await db.execute("SELECT amount, amount_cents FROM returns")).rows;
      expect(Number(returns[0].amount_cents)).toBe(12346);

      // REAL permanece intacto (rollback simples continua possível).
      expect(Number(sales[0].amount)).toBeCloseTo(850.5);
    } finally {
      db.close();
    }
  });
});
