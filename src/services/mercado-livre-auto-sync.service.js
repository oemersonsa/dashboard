
const { queryOne, withTransaction } = require("../db");
const marketplace = require("./mercado-livre.service");
const { httpError } = require("../utils/fail");
const fail = (code, statusCode = 409) => { throw httpError(code, statusCode); };

/* O Mercado Livre é sincronizado apenas manualmente (tela de Conexões).
   Este serviço mantém somente o vínculo conta ML → plataforma (`ml_auto_sync`
   como mapa) usado por `configure/status` e pela checagem de ocupação no
   dashboard. A execução automática (runUser/runDaily) foi removida: as rotas
   respondem 409 `ml_manual_sync_only` para qualquer tentativa de ativação. */

async function status(user, sellerId) {
  const account = await marketplace.accountFor(user, sellerId).catch(error => { if (error.code === "ml_not_connected" && !sellerId) return null; throw error; });
  const row = account ? await queryOne("SELECT * FROM ml_auto_sync WHERE user_id = ? AND seller_id = ?", [user, account.seller_id]) : null;
  return { schedulerConfigured: false, enabled: false,
    platformKey: row?.platform_key || "", lastAttemptAt: null, lastSuccessAt: null,
    lastError: null, pending: false, running: false, lastChangedDays: 0 };
}
async function configure(user, input) {
  if (typeof input?.enabled !== "boolean") fail("ml_invalid_auto_sync_settings", 400);
  await withTransaction(async tx => {
    const account = await marketplace.accountFor(user, input.sellerId, tx);
    if (!input.enabled && !input.platformKey) {
      await tx.execute({ sql: `UPDATE ml_auto_sync SET enabled=0, lock_id=NULL, lock_until=0,
        from_date=NULL, to_date=NULL, next_offset=0, last_error=NULL WHERE user_id=? AND seller_id=?`,
        args: [user, account.seller_id] });
      return;
    }
    const platform = (await tx.execute({ sql: "SELECT platform_key FROM platforms WHERE user_id = ? AND platform_key = ? AND archived = 0",
      args: [user, String(input.platformKey || "")] })).rows[0];
    if (!platform) fail("ml_platform_required", 400);
    const occupied = (await tx.execute({ sql: "SELECT seller_id FROM ml_auto_sync WHERE user_id=? AND platform_key=? AND seller_id<>?", args: [user, platform.platform_key, account.seller_id] })).rows[0];
    if (occupied) fail("ml_platform_in_use", 409);
    await tx.execute({ sql: `INSERT INTO ml_auto_sync (user_id, seller_id, platform_key, enabled)
      VALUES (?, ?, ?, 0) ON CONFLICT(user_id, seller_id) DO UPDATE SET
      platform_key=excluded.platform_key, enabled=0, lock_id=NULL, lock_until=0,
      from_date=NULL, to_date=NULL, next_offset=0, last_error=NULL, last_success_at=NULL, last_to_date=NULL`,
      args: [user, account.seller_id, platform.platform_key] });
  });
  return status(user, input.sellerId);
}
module.exports = { status, configure };
