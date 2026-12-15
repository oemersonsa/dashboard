const crypto = require("crypto");
const { queryAll, execute } = require("../db");
const config = require("../config/env");
const logger = require("../utils/logger");

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function expiresIso() {
  return new Date(Date.now() + config.SESSION_TTL_MS).toISOString();
}

async function create(username) {
  const token = crypto.randomBytes(32).toString("hex");
  // Guarda só o hash: vazamento do banco não expõe sessões utilizáveis.
  await execute(`
    INSERT INTO sessions (token, username, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `, [hashToken(token), username, nowIso(), expiresIso()]);
  // Limpa expiradas do usuário e limita o nº de sessões simultâneas.
  await execute("DELETE FROM sessions WHERE username = ? AND expires_at < ?", [username, nowIso()]).catch(() => {});
  const rows = await queryAll(
    "SELECT token FROM sessions WHERE username = ? ORDER BY created_at DESC", [username]
  ).catch(() => []);
  const excess = rows.slice(config.SESSION_MAX_PER_USER).map(row => row.token);
  for (const stale of excess) {
    await execute("DELETE FROM sessions WHERE token = ?", [stale]).catch(() => {});
  }
  return token;
}

async function validate(token) {
  if (!token) return null;
  const hashed = hashToken(token);
  const row = await queryAll(
    "SELECT username, expires_at FROM sessions WHERE token = ?", [hashed]
  ).then(rows => rows[0] || null);

  if (!row) return null;

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await execute("DELETE FROM sessions WHERE token = ?", [hashed]);
    return null;
  }

  return row.username;
}

async function remove(token) {
  if (!token) return;
  await execute("DELETE FROM sessions WHERE token = ?", [hashToken(token)]);
}

async function removeAllForUser(username) {
  await execute("DELETE FROM sessions WHERE username = ?", [username]);
}

async function cleanupExpired() {
  try {
    await execute("DELETE FROM sessions WHERE expires_at < ?", [nowIso()]);
  } catch (error) {
    logger.error("Falha ao limpar sessões expiradas", { error: error.message });
  }
}

module.exports = { create, validate, remove, removeAllForUser, cleanupExpired, hashToken };
