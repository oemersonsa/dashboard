const { addColumn } = require("../add-column");
module.exports = {
  version: 4,
  name: "user_profile_fields",
  async up(client) {
    await addColumn(client, "users", "display_name", "display_name TEXT");
    await addColumn(client, "users", "avatar_data", "avatar_data TEXT");
  }
};
