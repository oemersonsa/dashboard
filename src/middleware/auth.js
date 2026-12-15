const sessions = require("../services/sessions.service");

function extractToken(req) {
  const auth = String(req.headers["authorization"] || "");
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  // Token NÃO é aceito via query string: URL vaza em logs de proxy/histórico.
  return null;
}

async function validate(req) {
  return sessions.validate(extractToken(req));
}

module.exports = { extractToken, validate };
