/* Pedidos e margens passa a valer para todas as plataformas do usuário:
   o pedido é identificado por (usuário, plataforma, número), para que o
   mesmo número de pedido em lojas diferentes não se sobrescreva. Os
   registros existentes vieram da importação do Mercado Livre, por isso o
   padrão retroativo é a chave dessa plataforma. */
module.exports = {
  version: 19,
  name: "order_margins_platforms",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      const hasColumn = async table => {
        const info = await tx.execute(`PRAGMA table_info(${table})`);
        return info.rows.some(row => row.name === "platform_key");
      };
      if (await hasColumn("om_orders")) { await tx.commit(); return; }

      await tx.execute(`ALTER TABLE om_orders ADD COLUMN platform_key TEXT NOT NULL DEFAULT 'mercado-livre'`);
      await tx.execute(`ALTER TABLE om_order_costs ADD COLUMN platform_key TEXT NOT NULL DEFAULT 'mercado-livre'`);

      await tx.execute(`CREATE TABLE om_orders_new (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        platform_key TEXT NOT NULL,
        order_id TEXT NOT NULL,
        date_created TEXT NOT NULL,
        payload TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY(user_id, platform_key, order_id)
      )`);
      await tx.execute(`INSERT INTO om_orders_new(user_id, platform_key, order_id, date_created, payload, imported_at)
        SELECT user_id, platform_key, order_id, date_created, payload, imported_at FROM om_orders`);
      await tx.execute(`DROP TABLE om_orders`);
      await tx.execute(`ALTER TABLE om_orders_new RENAME TO om_orders`);
      await tx.execute(`CREATE INDEX idx_om_orders_date ON om_orders(user_id, date_created)`);
      await tx.execute(`CREATE INDEX idx_om_orders_platform_date ON om_orders(user_id, platform_key, date_created)`);

      await tx.execute(`CREATE TABLE om_order_costs_new (
        user_id TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        platform_key TEXT NOT NULL,
        order_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(user_id, platform_key, order_id)
      )`);
      await tx.execute(`INSERT INTO om_order_costs_new(user_id, platform_key, order_id, payload, updated_at)
        SELECT user_id, platform_key, order_id, payload, updated_at FROM om_order_costs`);
      await tx.execute(`DROP TABLE om_order_costs`);
      await tx.execute(`ALTER TABLE om_order_costs_new RENAME TO om_order_costs`);
      await tx.commit();
    } catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  }
};
