/* A integração via API do Mercado Livre foi removida do produto.
   As tabelas da API (conexões OAuth, registros sincronizados, janelas de
   sync, financeiros/custos da API, mapa de auto-sync e staging da coleta
   de devoluções via API) são descartadas. Dados importados por planilha
   (sales, om_orders, ra_records etc.) não são afetados. */
module.exports = {
  version: 18,
  name: "drop_mercado_livre_api",
  async up(database) {
    const tx = await database.transaction("write");
    try {
      for (const table of [
        "ra_ml_stage",
        "ra_ml_runs",
        "ml_financials",
        "ml_order_costs",
        "ml_records",
        "ml_sync_windows",
        "ml_oauth_states",
        "ml_connections",
        "ml_auto_sync"
      ]) {
        await tx.execute(`DROP TABLE IF EXISTS ${table}`);
      }
      await tx.commit();
    } catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  }
};
