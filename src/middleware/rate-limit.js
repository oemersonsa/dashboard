const { RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX, TRUST_PROXY_HOPS } = require("../config/env");

const rateLimitMap = new Map();
const isTest = process.env.NODE_ENV === "test";

function getClientIp(req) {
  // Só confia em X-Forwarded-For atrás de proxies explicitamente declarados
  // (TRUST_PROXY_HOPS). Sem isso, um cliente forjaria o IP — inclusive
  // "127.0.0.1" — e escaparia de todo o rate-limit.
  if (TRUST_PROXY_HOPS > 0) {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").map(v => v.trim()).filter(Boolean);
    if (forwarded.length) return forwarded[Math.max(0, forwarded.length - TRUST_PROXY_HOPS)];
  }
  return req.socket?.remoteAddress || "unknown";
}

function checkKey(key, max = RATE_LIMIT_MAX, windowMs = RATE_LIMIT_WINDOW_MS) {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    rateLimitMap.set(key, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count++;
  return true;
}

function check(ip) {
  // Loopback só é dispensado em testes (a suíte faz muitas requisições locais).
  if (isTest && (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1")) return true;
  return checkKey(ip);
}

function startCleanup() {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitMap) {
      if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS * 2) rateLimitMap.delete(key);
    }
  }, 5 * 60_000);
  timer.unref?.();
  return timer;
}

module.exports = { check, checkKey, getClientIp, startCleanup };
