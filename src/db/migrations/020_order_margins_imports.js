/* Histórico das importações de planilhas (Central de Importação) e despesas
   identificadas por pedido. Os valores da planilha continuam no payload do
   pedido; esta tabela guarda a trilha por despesa (uma linha por tipo de
   custo conhecido), com chave determinística para a reimportação atualizar
   em vez de duplicar. Créditos entram com sinal negativo. */
module.exports = {
  version: 20,
  name: "order_margins_imports",
  async up(client) {
    await client.batch([
      `CREATE TABLE IF NOT EXISTS om_imports (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        platform_key TEXT NOT NULL,
        file_name TEXT NOT NULL DEFAULT '',
        report_type TEXT NOT NULL DEFAULT 'sales',
        orders_count INTEGER NOT NULL DEFAULT 0,
        created_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        ignored_count INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_om_imports_user_date ON om_imports(user_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS om_order_charges (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        platform_key TEXT NOT NULL,
        order_id TEXT NOT NULL,
        charge_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        signed_cents INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'marketplace',
        source_row INTEGER,
        import_id TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(user_id, platform_key, order_id, charge_key)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_om_charges_order ON om_order_charges(user_id, platform_key, order_id)`
    ], "write");
  }
};
