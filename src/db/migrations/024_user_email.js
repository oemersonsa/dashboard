const { addColumn } = require("../add-column");
module.exports = {
  version: 24,
  name: "user_email",
  async up(client) {
    await addColumn(client, "users", "email", "email TEXT");
    await addColumn(client, "users", "email_reset_hash", "email_reset_hash TEXT");
    await addColumn(client, "users", "email_reset_expires_at", "email_reset_expires_at TEXT");
    await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL AND email <> ''");
  }
};
