const path = require("path");

const IS_ELECTRON = !!process.versions?.electron;
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

const DATA_DIR = process.env.SQLITE_DATA_DIR ||
                 (process.env.RAILWAY_ENVIRONMENT ? "/data" : path.join(PROJECT_ROOT, ".data"));

const DB_FILE = process.env.SQLITE_DATABASE_PATH ||
                path.join(DATA_DIR, "dashboard-vendas.sqlite");
const PUBLIC_DIR = path.join(PROJECT_ROOT, "public");
const DIST_DIR = path.join(PROJECT_ROOT, "dist");

module.exports = {
  IS_ELECTRON,
  PROJECT_ROOT,
  DATA_DIR,
  DB_FILE,
  PUBLIC_DIR,
  DIST_DIR
};
