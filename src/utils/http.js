/* ═══════════════════════════════════════════════════════════════
   utils/http.js — respostas HTTP padronizadas dos handlers.

   Centraliza os cabeçalhos para que rotas, router e o handler da
   Vercel respondam sempre do mesmo jeito (JSON sem cache).
   ═══════════════════════════════════════════════════════════════ */

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

module.exports = { sendJson, sendText };
