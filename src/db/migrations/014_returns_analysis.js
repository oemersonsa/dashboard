module.exports = {
  version: 14,
  name: "returns_analysis",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      await tx.execute(`CREATE TABLE IF NOT EXISTS ra_scopes (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        platform_key TEXT NOT NULL, shop_key TEXT NOT NULL, shop_name TEXT NOT NULL,
        version TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY(user_id, platform_key, shop_key)
      )`);
      // A chave da plataforma é estável mesmo quando um backup recria seus IDs.
      // Estes dados não alteram sales/returns nem são apagados por um save global.
      await tx.execute(`CREATE TABLE IF NOT EXISTS ra_records (
        user_id TEXT NOT NULL, platform_key TEXT NOT NULL, shop_key TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('orders','cases','stats')), record_key TEXT NOT NULL,
        order_id TEXT NOT NULL DEFAULT '', sold_day TEXT NOT NULL DEFAULT '', paid_day TEXT NOT NULL DEFAULT '',
        refund_day TEXT NOT NULL DEFAULT '', delivered_day TEXT NOT NULL DEFAULT '', started_day TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY(user_id, platform_key, shop_key, kind, record_key),
        FOREIGN KEY(user_id, platform_key, shop_key) REFERENCES ra_scopes(user_id, platform_key, shop_key) ON DELETE CASCADE
      )`);
      await tx.execute(`CREATE TABLE IF NOT EXISTS ra_imports (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, platform_key TEXT NOT NULL, shop_key TEXT NOT NULL,
        imported_at TEXT NOT NULL, summary TEXT NOT NULL,
        FOREIGN KEY(user_id, platform_key, shop_key) REFERENCES ra_scopes(user_id, platform_key, shop_key) ON DELETE CASCADE
      )`);
      for (const field of ["sold_day", "paid_day", "refund_day", "delivered_day", "started_day", "order_id"]) {
        await tx.execute(`CREATE INDEX IF NOT EXISTS idx_ra_${field} ON ra_records(user_id, kind, ${field})`);
      }
      await tx.commit();
    } catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  }
};
