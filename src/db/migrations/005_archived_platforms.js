const { addColumn } = require("../add-column");
module.exports = {
  version: 5,
  name: "archived_platforms",
  async up(client) {
    await addColumn(client, "platforms", "archived", "archived INTEGER NOT NULL DEFAULT 0");
  }
};
