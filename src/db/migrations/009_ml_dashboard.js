const { addColumn } = require("../add-column");
module.exports = {
  version: 9,
  name: "ml_dashboard_sync_windows",
  async up(client) {
    await addColumn(client, "ml_records", "sync_id", "sync_id TEXT NOT NULL DEFAULT ''");
    await client.execute(`CREATE TABLE IF NOT EXISTS ml_sync_windows (
      user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
      seller_id TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
      run_id TEXT NOT NULL, next_offset INTEGER, completed_at TEXT,
      PRIMARY KEY(user_id, seller_id, from_date, to_date)
    )`);
  }
};
