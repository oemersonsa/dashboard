/* Backfill das colunas materiais de margem (F2 do plano de margem SQL).
   Para cada pedido já importado, roda a resolução atual
   (order-margin.calc) uma vez e persiste os centavos em om_orders.
   Uso: node scripts/backfill-om-margem.cjs
   A migration 022 precisa ter rodado antes (o script roda as migrations). */
const { client, runMigrations, queryAll } = require("../src/db");
const { materializedFrom, MATERIALIZED_COLUMNS, pricingFor } = require("../src/services/order-margins.service");

const parse = value => (value ? JSON.parse(value) : {});

(async () => {
  try {
    await runMigrations();
    const users = (await queryAll("SELECT DISTINCT user_id FROM om_orders")).map(row => row.user_id);
    let total = 0;
    for (const user of users) {
      const pricing = await pricingFor(user);
      const rows = await queryAll(
        `SELECT o.platform_key, o.order_id, o.payload AS order_json, c.payload AS costs_json
         FROM om_orders o
         LEFT JOIN om_order_costs c ON c.user_id = o.user_id AND c.platform_key = o.platform_key AND c.order_id = o.order_id
         WHERE o.user_id = ? ORDER BY o.platform_key, o.order_id`,
        [user]
      );
      const statements = rows.map(row => {
        const order = { ...parse(row.order_json), platformKey: row.platform_key };
        const mat = materializedFrom(order, parse(row.costs_json), pricing);
        return {
          sql: `UPDATE om_orders SET ${MATERIALIZED_COLUMNS.map(column => `${column} = ?`).join(", ")}
                WHERE user_id = ? AND platform_key = ? AND order_id = ?`,
          args: [...MATERIALIZED_COLUMNS.map(column => mat[column]), user, row.platform_key, row.order_id]
        };
      });
      for (let i = 0; i < statements.length; i += 200) {
        await client.batch(statements.slice(i, i + 200), "write");
      }
      total += statements.length;
      console.log(`Usuário ${user}: ${statements.length} pedidos`);
    }
    console.log(`Backfill concluído: ${total} pedidos materializados.`);
  } catch (error) {
    console.error("Falha no backfill:", error.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
})();
