/* ═══════════════════════════════════════════════════════════════
   routes/cron.routes.js — STUB de agendamento (mantido de propósito).

   O Mercado Livre passou a ser sincronizado apenas manualmente pela
   tela de Conexões. O endpoint `GET /api/cron/mercado-livre` continua
   existindo para que schedulers já configurados (Render/Railway/cron
   externo) recebam uma resposta explícita em vez de 404, e para que a
   variável CRON_SECRET continue validada.

   Um chamador autenticado recebe 200 com `{ disabled: true }`; sem o
   segredo correto, 401. Não há agendamento ativo no servidor.
   ═══════════════════════════════════════════════════════════════ */
const crypto = require("crypto");
const config = require("../config/env");

const DISABLED_REASON = "ml_manual_sync_only";

function authorized(req) {
  const expected = Buffer.from(`Bearer ${config.CRON_SECRET}`);
  const actual = Buffer.from(String(req.headers.authorization || ""));
  return config.CRON_SECRET.length >= 16 &&
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);
}

async function handle(req, res) {
  const allowed = authorized(req);
  const result = allowed
    ? { disabled: true, reason: DISABLED_REASON }
    : { error: "unauthorized" };
  res.writeHead(allowed ? 200 : 401, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(result));
}

module.exports = { handle, DISABLED_REASON };
