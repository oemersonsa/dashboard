const { queryOne, execute } = require("../index");
const { nowIso } = require("../../utils/dates");

function mapRow(row) {
  if (!row) return null;
  return {
    username: row.username || "",
    email: row.email || "",
    passwordHash: row.password_hash || "",
    recoveryHash: row.recovery_hash || "",
    emailResetHash: row.email_reset_hash || "",
    emailResetExpiresAt: row.email_reset_expires_at || "",
    displayName: row.display_name || "",
    avatarData: row.avatar_data || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function get(username) {
  if (!username) return null;
  const row = await queryOne("SELECT * FROM users WHERE username = ?", [username]);
  return mapRow(row);
}

async function getByEmail(email) {
  if (!email) return null;
  const row = await queryOne("SELECT * FROM users WHERE email = ?", [email]);
  return mapRow(row);
}

/** Cria apenas se não existir (atômico). Retorna false se já havia usuário. */
async function create(username, record) {
  const now = nowIso();
  const result = await execute(`
    INSERT INTO users (username, provider, email, password_hash, recovery_hash, display_name, avatar_data, created_at, updated_at)
    VALUES (?, 'local', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(username) DO NOTHING
  `, [
    username,
    record.email || null,
    record.passwordHash || null,
    record.recoveryHash ?? null,
    record.displayName ?? null,
    record.avatarData ?? null,
    record.createdAt || now,
    record.updatedAt || now
  ]);
  return result.rowsAffected > 0;
}

const FIELD_COLUMNS = {
  email: "email",
  passwordHash: "password_hash",
  recoveryHash: "recovery_hash",
  emailResetHash: "email_reset_hash",
  emailResetExpiresAt: "email_reset_expires_at",
  displayName: "display_name",
  avatarData: "avatar_data"
};

/** Atualiza só as colunas informadas — sem read-modify-write do registro inteiro. */
async function updateFields(username, fields) {
  const sets = [];
  const args = [];
  for (const [field, column] of Object.entries(FIELD_COLUMNS)) {
    if (fields[field] !== undefined) { sets.push(`${column} = ?`); args.push(fields[field]); }
  }
  sets.push("updated_at = ?"); args.push(fields.updatedAt || nowIso());
  args.push(username);
  const result = await execute(`UPDATE users SET ${sets.join(", ")} WHERE username = ?`, args);
  return result.rowsAffected > 0;
}

/**
 * Recuperação de uso único via CAS: só troca a senha se o hash do código
 * ainda for o esperado. Duas requisições paralelas com o mesmo código:
 * apenas a primeira vence.
 */
async function consumeRecovery(username, expectedRecoveryHash, passwordHash, newRecoveryHash, updatedAt) {
  const result = await execute(`
    UPDATE users SET password_hash = ?, recovery_hash = ?, updated_at = ?
    WHERE username = ? AND recovery_hash = ?
  `, [passwordHash, newRecoveryHash, updatedAt || nowIso(), username, expectedRecoveryHash]);
  return result.rowsAffected > 0;
}

/** Mantido para compatibilidade: upsert completo a partir de um snapshot. */
async function save(username, record) {
  const existing = await get(username);
  const merged = {
    email: record.email ?? existing?.email ?? null,
    passwordHash: record.passwordHash ?? existing?.passwordHash ?? null,
    recoveryHash: record.recoveryHash ?? existing?.recoveryHash ?? null,
    displayName: record.displayName ?? existing?.displayName ?? null,
    avatarData: record.avatarData ?? existing?.avatarData ?? null,
    createdAt: record.createdAt || existing?.createdAt,
    updatedAt: record.updatedAt
  };
  if (!existing) return create(username, merged);
  return updateFields(username, merged);
}

module.exports = { get, getByEmail, save, create, updateFields, consumeRecovery };
