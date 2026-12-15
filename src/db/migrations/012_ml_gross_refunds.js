const { addColumn } = require("../add-column");
module.exports = {
  version: 12,
  name: "ml_gross_sales_and_daily_refunds",
  async up(client) {
    await addColumn(client, "sales", "refund_amount", "refund_amount REAL NOT NULL DEFAULT 0");
    await addColumn(client, "ml_sync_windows", "metrics_version", "metrics_version INTEGER NOT NULL DEFAULT 0");
  }
};
