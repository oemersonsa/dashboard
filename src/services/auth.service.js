const crypto = require("crypto");
const { promisify } = require("util");
const scrypt = promisify(crypto.scrypt);
const usersRepo = require("../db/repositories/users.repo");

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scrypt(String(password || ""), salt, 64)).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

async function verifyPassword(password, passwordHash) {
  const [scheme, salt, storedHash] = String(passwordHash || "").split(":");
  if (scheme !== "scrypt" || !salt || !storedHash) return false;
  const candidate = await scrypt(String(password || ""), salt, 64);
  const expected = Buffer.from(storedHash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

/* ═══ CÓDIGO DE RECUPERAÇÃO ═══ */
// Alfabeto sem caracteres ambíguos (0/O, 1/I) para facilitar a digitação.
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECOVERY_LENGTH = 12;

function generateRecoveryCode() {
  const bytes = crypto.randomBytes(RECOVERY_LENGTH);
  let code = "";
  for (let index = 0; index < RECOVERY_LENGTH; index += 1) {
    code += RECOVERY_ALPHABET[bytes[index] % RECOVERY_ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

function normalizeRecoveryCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function hashRecoveryCode(code) {
  return hashPassword(normalizeRecoveryCode(code));
}

async function verifyRecoveryCode(code, recoveryHash) {
  return verifyPassword(normalizeRecoveryCode(code), recoveryHash);
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

async function getUser(username) {
  return usersRepo.get(username);
}

async function getUserByEmail(email) {
  return usersRepo.getByEmail(normalizeEmail(email));
}

async function saveUser(username, record) {
  return usersRepo.save(username, record);
}

async function createUser(username, record) {
  return usersRepo.create(username, record);
}

async function updateUserFields(username, fields) {
  return usersRepo.updateFields(username, fields);
}

async function consumeRecovery(username, expectedHash, passwordHash, newRecoveryHash) {
  return usersRepo.consumeRecovery(username, expectedHash, passwordHash, newRecoveryHash);
}

// Hash fictício para equalizar o tempo de resposta quando o usuário não
// existe (evita oráculo de timing na enumeração de contas).
let dummyHashPromise = null;
function dummyVerify(password) {
  dummyHashPromise ||= hashPassword("dummy-password-for-timing-equalization");
  return dummyHashPromise.then(hash => verifyPassword(password, hash));
}

module.exports = {
  hashPassword,
  verifyPassword,
  dummyVerify,
  generateRecoveryCode,
  hashRecoveryCode,
  verifyRecoveryCode,
  normalizeEmail,
  isValidEmail,
  getUser,
  getUserByEmail,
  saveUser,
  createUser,
  updateUserFields,
  consumeRecovery
};