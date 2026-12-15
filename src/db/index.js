const fs = require("fs");
const path = require("path");
const { createClient } = require("@libsql/client");
const config = require("../config/env");
const { DB_FILE } = require("../config/paths");
const logger = require("../utils/logger");

/* Em produção o banco remoto é obrigatório. Fora dela, o app cai num arquivo
   libSQL local (.data/) para que `npm run dev` funcione sem configuração.
   Nos testes, o fallback é um banco em memória e nada é gravado no disco. */
const isProduction = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test";
const localDatabaseUrl = isTest ? "file::memory:" : `file:${DB_FILE}`;
const databaseUrl = config.TURSO_DATABASE_URL || (isProduction ? "" : localDatabaseUrl);

if (!databaseUrl) {
  throw new Error(
    "TURSO_DATABASE_URL não configurada. Em produção, defina TURSO_DATABASE_URL " +
    "(e TURSO_AUTH_TOKEN). Em desenvolvimento, rode sem NODE_ENV=production para " +
    `usar o banco local em ${DB_FILE}.`
  );
}

if (!config.TURSO_DATABASE_URL && !isTest) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  logger.info("Banco local (desenvolvimento)", { path: DB_FILE });
}

const client = createClient({
  url: databaseUrl,
  authToken: config.TURSO_AUTH_TOKEN || undefined
});

/* ═══ MIGRATIONS ═══ */
async function ensureMigrationsTable() {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);
}

async function getAppliedVersions() {
  const result = await client.execute("SELECT version FROM schema_migrations");
  return new Set(result.rows.map((r) => Number(r.version)));
}

async function runMigrations() {
  await ensureMigrationsTable();

  const migrationsDir = path.join(__dirname, "migrations");
  if (!fs.existsSync(migrationsDir)) {
    logger.warn("Pasta de migrations não encontrada — pulando", { path: migrationsDir });
    return;
  }

  const files = fs.readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".js"))
    .sort();

  if (!files.length) {
    logger.warn("Nenhuma migration encontrada");
    return;
  }

  const applied = await getAppliedVersions();

  for (const file of files) {
    const migration = require(path.join(migrationsDir, file));
    if (applied.has(migration.version)) continue;

    logger.info(`Applying migration ${migration.version} - ${migration.name}`);
    try {
      await migration.up(client);
      try {
        await client.execute({
          sql: "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
          args: [migration.version, migration.name, new Date().toISOString()]
        });
      } catch (insertError) {
        // Outra instância aplicou ao mesmo tempo; as migrations são
        // idempotentes, então seguir é seguro.
        if (!/UNIQUE|CONSTRAINT|PRIMARY KEY/i.test(`${insertError.code || ""} ${insertError.message || ""}`)) throw insertError;
        logger.warn(`Migration ${migration.version} já registrada por outra instância`);
      }
    } catch (error) {
      logger.error(`Migration ${migration.version} falhou`, { error: error.message });
      throw error;
    }
  }
}

/* ═══ HELPERS ═══ */
// Executa múltiplos statements em uma transação, com retry em SQLITE_BUSY.
async function withTransaction(fn, mode = "write") {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    const tx = await client.transaction(mode);
    try {
      const result = await fn(tx);
      await tx.commit();
      return result;
    } catch (error) {
      lastError = error;
      try { await tx.rollback(); } catch {}
      const busy = /SQLITE_BUSY|database is locked|SERVER_ERROR/i.test(`${error.code || ""} ${error.message || ""}`);
      if (!busy || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    } finally {
      try { tx.close(); } catch {}
    }
  }
  throw lastError;
}

// Atalho para SELECT que retorna 1 linha
async function queryOne(sql, args = []) {
  const result = await client.execute({ sql, args });
  return result.rows[0] || null;
}

// Atalho para SELECT que retorna várias linhas
async function queryAll(sql, args = []) {
  const result = await client.execute({ sql, args });
  return result.rows;
}

// Atalho para INSERT/UPDATE/DELETE
async function execute(sql, args = []) {
  return client.execute({ sql, args });
}

module.exports = {
  client,
  runMigrations,
  withTransaction,
  queryOne,
  queryAll,
  execute
};
