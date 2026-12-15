const fs = require("fs");
const path = require("path");
const { PROJECT_ROOT } = require("./paths");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const sep = trimmed.indexOf("=");
    if (sep <= 0) return;
    const key = trimmed.slice(0, sep).trim();
    let value = trimmed.slice(sep + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  });
}

loadEnvFile(path.join(PROJECT_ROOT, ".env"));

function validOrigin(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.origin : "";
  } catch { return ""; }
}

const rawOrigin = String(process.env.APP_ORIGIN || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${process.env.PORT || 3000}`)).replace(/\/$/, "");
const APP_ORIGIN = validOrigin(rawOrigin) || `http://localhost:${process.env.PORT || 3000}`;
if (APP_ORIGIN !== rawOrigin) {
  console.warn(`[config] APP_ORIGIN inválida ("${rawOrigin}"); usando ${APP_ORIGIN}`);
}

const config = {
  PORT: Number(process.env.PORT || 3000),
  HOST: String(process.env.HOST || "0.0.0.0"),
  APP_ORIGIN,
  ML_CLIENT_ID: String(process.env.ML_CLIENT_ID || "").trim(),
  ML_CLIENT_SECRET: String(process.env.ML_CLIENT_SECRET || "").trim(),
  ML_REDIRECT_URI: String(process.env.ML_REDIRECT_URI || "").trim(),
  ML_TOKEN_ENCRYPTION_KEY: String(process.env.ML_TOKEN_ENCRYPTION_KEY || "").trim(),
  CRON_SECRET: String(process.env.CRON_SECRET || "").trim(),

  // ─── Turso (banco remoto) ────────────────────────────────────────────
  TURSO_DATABASE_URL: String(process.env.TURSO_DATABASE_URL || "").trim(),
  TURSO_AUTH_TOKEN: String(process.env.TURSO_AUTH_TOKEN || "").trim(),
  // ─── Sessões ─────────────────────────────────────────────────────────
  // 30 dias (o token é guardado com hash no banco; ver sessions.service.js).
  SESSION_TTL_MS: 30 * 24 * 60 * 60 * 1000,
  SESSION_MAX_PER_USER: 10,

  // ─── Rate limit ──────────────────────────────────────────────────────
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX: 30,
  // Nº de proxies confiáveis à frente do app. 0 = nunca confiar em
  // X-Forwarded-For (usa o endereço do socket). Atrás de Render/Vercel,
  // defina TRUST_PROXY_HOPS=1.
  TRUST_PROXY_HOPS: Math.max(0, Math.floor(Number(process.env.TRUST_PROXY_HOPS || 0)) || 0),

  // ─── HTTP ────────────────────────────────────────────────────────────
  MAX_BODY_BYTES: 10 * 1024 * 1024
};

module.exports = config;
