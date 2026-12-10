module.exports = {
  version: 17,
  name: "order_margins_import",
  async up(client) {
    await client.batch([
      `CREATE TABLE IF NOT EXISTS om_orders (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        order_id TEXT NOT NULL,
        date_created TEXT NOT NULL,
        payload TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY(user_id, order_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_om_orders_date ON om_orders(user_id, date_created)`,
      `CREATE TABLE IF NOT EXISTS om_order_costs (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        order_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(user_id, order_id)
      )`
    ], "write");
  }
};
