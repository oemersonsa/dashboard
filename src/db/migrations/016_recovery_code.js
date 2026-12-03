module.exports = {
  version: 16,
  name: "user_recovery_code",
  async up(client) {
    await client.execute("ALTER TABLE users ADD COLUMN recovery_hash TEXT");
  }
};
