module.exports = {
  version: 15,
  name: "returns_analysis_ml",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      // Mantém a migration repetível em bancos de desenvolvimento já alterados.
      const columns = (await tx.execute("PRAGMA table_info(ra_records)")).rows;
      if (!columns.some(column => column.name === "concluded_day")) {
        await tx.execute("ALTER TABLE ra_records ADD COLUMN concluded_day TEXT NOT NULL DEFAULT ''");
      }
      await tx.execute("CREATE INDEX IF NOT EXISTS idx_ra_concluded_day ON ra_records(user_id,kind,concluded_day)");
      await tx.execute(`CREATE TABLE IF NOT EXISTS ra_ml_runs (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        seller_id TEXT NOT NULL, platform_key TEXT NOT NULL, shop_key TEXT NOT NULL, shop_name TEXT NOT NULL,
        connection_generation TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
        cursor TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'collecting',
        fingerprint TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL,
        lock_id TEXT, lock_until INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
        FOREIGN KEY(user_id,seller_id) REFERENCES ml_connections(user_id,seller_id) ON DELETE CASCADE
      )`);
      await tx.execute(`CREATE TABLE IF NOT EXISTS ra_ml_stage (
        run_id TEXT NOT NULL REFERENCES ra_ml_runs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('orders','claims','bundles')), record_key TEXT NOT NULL,
        payload TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(run_id,kind,record_key)
      )`);
      await tx.execute("CREATE INDEX IF NOT EXISTS idx_ra_ml_owner ON ra_ml_runs(user_id,seller_id,created_at)");
      await tx.commit();
    } catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  }
};
