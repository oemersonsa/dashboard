const { addColumn } = require("../add-column");
module.exports = {
  version: 16,
  name: "user_recovery_code",
  async up(client) {
    await addColumn(client, "users", "recovery_hash", "recovery_hash TEXT");
  }
};
