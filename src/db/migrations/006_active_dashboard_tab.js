const { addColumn } = require("../add-column");
module.exports = {
  version: 6,
  name: "active_dashboard_tab",
  async up(client) {
    await addColumn(client, "app_settings", "active_tab", "active_tab TEXT NOT NULL DEFAULT 'overview'");
  }
};
