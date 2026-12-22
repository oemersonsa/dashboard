const { readJsonBody } = require("../middleware/body-parser");
const { sendJson } = require("../utils/http");
const auth = require("../services/auth.service");
const mail = require("../services/mail.service");
const sessions = require("../services/sessions.service");
const rateLimit = require("../middleware/rate-limit");
const { extractToken } = require("../middleware/auth");

const MAX_USERNAME = 64;
const MAX_PASSWORD = 256;

// Freio por conta (além do freio por IP do router): 10 tentativas/min por IP+usuário.
function accountLimited(req, username) {
  return !rateLimit.checkKey(`auth:${rateLimit.getClientIp(req)}:${String(username).toLowerCase()}`, 10, 60_000);
}

function tooLong(username, password) {
  return username.length > MAX_USERNAME || password.length > MAX_PASSWORD;
}

/* Resolve login/recuperação por nome de usuário ou por e-mail. */
async function resolveUser(identifier) {
  const value = String(identifier || "").trim();
  if (!value) return null;
  if (value.includes("@")) return auth.getUserByEmail(value);
  return auth.getUser(value);
}

/* ═══ LOGIN ═══ */
async function login(req, res) {
  const body = await readJsonBody(req);
  const identifier = String(body?.email || body?.username || "").trim();
  const password = String(body?.password || "");

  if (!identifier || !password) {
    return sendJson(res, 400, { error: "username_and_password_required" });
  }
  if (tooLong(identifier, password)) {
    return sendJson(res, 400, { error: "credential_too_long" });
  }
  if (accountLimited(req, identifier)) {
    return sendJson(res, 429, { error: "too_many_requests" });
  }

  const user = await resolveUser(identifier);
  if (!user) {
    await auth.dummyVerify(password); // equaliza o tempo (anti-enumeração)
    return sendJson(res, 401, { error: "invalid_credentials" });
  }
  if (!await auth.verifyPassword(password, user.passwordHash)) {
    return sendJson(res, 401, { error: "invalid_credentials" });
  }

  const token = await sessions.create(user.username);
  sendJson(res, 200, { sessionToken: token, username: user.username });
}

/* ═══ REGISTER ═══ */
async function register(req, res) {
  const body = await readJsonBody(req);
  const username = String(body?.username || "").trim();
  const password = String(body?.password || "");
  const email = auth.normalizeEmail(body?.email || "");

  if (!username || !password) {
    return sendJson(res, 400, { error: "username_and_password_required" });
  }
  if (email && (!auth.isValidEmail(email) || email.length > 254)) {
    return sendJson(res, 400, { error: "invalid_email" });
  }
  if (password.length < 12) {
    return sendJson(res, 400, { error: "password_too_short" });
  }
  if (tooLong(username, password)) {
    return sendJson(res, 400, { error: "credential_too_long" });
  }
  if (accountLimited(req, username)) {
    return sendJson(res, 429, { error: "too_many_requests" });
  }
  if (email && await auth.getUserByEmail(email)) {
    return sendJson(res, 409, { error: "email_already_exists" });
  }

  // Criação atômica: dois registros concorrentes do mesmo usuário geram um 409.
  let created;
  try {
    created = await auth.createUser(username, {
      email: email || null,
      passwordHash: await auth.hashPassword(password),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    if (String(error?.message || error).toLowerCase().includes("unique") || String(error?.code || "").toUpperCase().includes("CONSTRAINT")) {
      return sendJson(res, 409, { error: "email_already_exists" });
    }
    throw error;
  }
  if (!created) {
    return sendJson(res, 409, { error: "user_already_exists" });
  }

  const token = await sessions.create(username);
  sendJson(res, 200, { sessionToken: token, username });
}

/* ═══ RECUPERAR SENHA (PÚBLICO) ═══ */
async function recoverPassword(req, res) {
  const body = await readJsonBody(req);
  const username = String(body?.username || "").trim();
  const recoveryCode = String(body?.recoveryCode || "");
  const newPassword = String(body?.newPassword || "");

  if (!username || !recoveryCode || !newPassword) {
    return sendJson(res, 400, { error: "username_recovery_and_new_password_required" });
  }
  if (newPassword.length < 12) {
    return sendJson(res, 400, { error: "password_too_short" });
  }
  if (tooLong(username, newPassword) || recoveryCode.length > 64) {
    return sendJson(res, 400, { error: "credential_too_long" });
  }
  if (accountLimited(req, username)) {
    return sendJson(res, 429, { error: "too_many_requests" });
  }

  // Erro uniforme: não revelar se o usuário existe ou tem código configurado.
  // Aceita código de recuperação da conta ou código enviado por e-mail (válido por 30 min).
  const user = await resolveUser(username);
  const emailResetValid = Boolean(user?.emailResetHash && user.emailResetExpiresAt
    && new Date(user.emailResetExpiresAt).getTime() > Date.now());
  const codeMatches = user && (await auth.verifyRecoveryCode(recoveryCode, user.recoveryHash || "")
    || (emailResetValid && await auth.verifyRecoveryCode(recoveryCode, user.emailResetHash)));
  if (!user || !codeMatches) {
    return sendJson(res, 401, { error: "invalid_recovery_code" });
  }
  const accountUsername = user.username;

  // Uso único via CAS: requisições paralelas com o mesmo código — só a 1ª vence.
  const nextRecoveryCode = auth.generateRecoveryCode();
  const consumed = await auth.consumeRecovery(
    accountUsername,
    user.recoveryHash,
    await auth.hashPassword(newPassword),
    await auth.hashRecoveryCode(nextRecoveryCode)
  );
  if (!consumed) {
    return sendJson(res, 401, { error: "invalid_recovery_code" });
  }
  if (emailResetValid) {
    await auth.updateUserFields(accountUsername, { emailResetHash: null, emailResetExpiresAt: null });
  }
  await sessions.removeAllForUser(accountUsername);

  sendJson(res, 200, { ok: true, recoveryCode: nextRecoveryCode });
}

/* ═══ SOLICITAR CÓDIGO DE RECUPERAÇÃO POR E-MAIL (PÚBLICO) ═══ */
// Resposta uniforme: não revelar se o e-mail tem conta (como no Dash_seller).
async function requestEmailReset(req, res) {
  const body = await readJsonBody(req);
  const email = auth.normalizeEmail(body?.email || "");
  if (!auth.isValidEmail(email) || email.length > 254) {
    return sendJson(res, 400, { error: "invalid_email" });
  }
  if (accountLimited(req, email)) {
    return sendJson(res, 429, { error: "too_many_requests" });
  }

  const user = await auth.getUserByEmail(email);
  if (user) {
    const code = auth.generateRecoveryCode();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    await auth.updateUserFields(user.username, {
      emailResetHash: await auth.hashRecoveryCode(code),
      emailResetExpiresAt: expiresAt,
      updatedAt: new Date().toISOString()
    });
    await mail.sendEmail({
      to: email,
      subject: "Código para redefinir sua senha no Kanri",
      text: `Use o código ${code} na tela de recuperação para redefinir sua senha. Ele é válido por 30 minutos.\nSe você não solicitou isso, ignore este e-mail.`
    });
  }

  sendJson(res, 200, { ok: true });
}

/* ═══ GERAR/ROTACIONAR CÓDIGO DE RECUPERAÇÃO (AUTENTICADO) ═══ */
async function createRecoveryCode(req, res, authenticatedUser) {
  const body = await readJsonBody(req);
  const password = String(body?.password || "");

  if (!password) {
    return sendJson(res, 400, { error: "password_required" });
  }

  const user = await auth.getUser(authenticatedUser);
  if (!user) {
    return sendJson(res, 404, { error: "local_user_not_found" });
  }
  if (!await auth.verifyPassword(password, user.passwordHash)) {
    return sendJson(res, 401, { error: "invalid_current_password" });
  }

  const recoveryCode = auth.generateRecoveryCode();
  await auth.updateUserFields(authenticatedUser, {
    recoveryHash: await auth.hashRecoveryCode(recoveryCode),
    updatedAt: new Date().toISOString()
  });

  sendJson(res, 200, { recoveryCode });
}

/* ═══ LOGOUT ═══ */
async function logout(req, res) {
  const token = extractToken(req);
  if (token) await sessions.remove(token);
  sendJson(res, 200, { ok: true });
}

/* ═══ PROFILE ═══ */
async function getProfile(req, res, authenticatedUser) {
  const user = await auth.getUser(authenticatedUser);
  if (!user) return sendJson(res, 404, { error: "user_not_found" });
  sendJson(res, 200, {
    profile: {
      displayName: user.displayName || "",
      email: user.email || "",
      avatarData: user.avatarData || "",
      hasRecoveryCode: Boolean(user.recoveryHash)
    }
  });
}

async function updateProfile(req, res, authenticatedUser) {
  const body = await readJsonBody(req);
  const rawName = String(body?.displayName ?? "").trim();
  const email = body?.email === undefined ? undefined : auth.normalizeEmail(body.email);
  if (rawName.length > 60) {
    return sendJson(res, 400, { error: "display_name_too_long" });
  }

  const rawAvatar = body?.avatarData == null ? "" : String(body.avatarData);
  if (rawAvatar.length > 600_000) {
    return sendJson(res, 413, { error: "avatar_too_large" });
  }
  if (rawAvatar && !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(rawAvatar)) {
    return sendJson(res, 400, { error: "invalid_avatar_format" });
  }
  if (rawAvatar) {
    const encoded = rawAvatar.slice(rawAvatar.indexOf(",") + 1);
    if (Buffer.from(encoded, "base64").byteLength > 450_000) {
      return sendJson(res, 413, { error: "avatar_too_large" });
    }
  }

  const user = await auth.getUser(authenticatedUser);
  if (!user) return sendJson(res, 404, { error: "user_not_found" });
  if (email !== undefined) {
    if (email && (!auth.isValidEmail(email) || email.length > 254)) {
      return sendJson(res, 400, { error: "invalid_email" });
    }
    if (email && email !== auth.normalizeEmail(user.email || "")) {
      const owner = await auth.getUserByEmail(email);
      if (owner && owner.username !== authenticatedUser) {
        return sendJson(res, 409, { error: "email_already_exists" });
      }
    }
  }
  await auth.updateUserFields(authenticatedUser, {
    ...(email !== undefined ? { email: email || null } : {}),
    displayName: rawName,
    avatarData: rawAvatar,
    updatedAt: new Date().toISOString()
  });
  sendJson(res, 200, {
    profile: {
      displayName: rawName,
      email: email === undefined ? (user.email || "") : email,
      avatarData: rawAvatar,
      hasRecoveryCode: Boolean(user.recoveryHash)
    }
  });
}

/* ═══ CHANGE PASSWORD ═══ */
async function changePassword(req, res, authenticatedUser) {
  const body = await readJsonBody(req);
  const username = String(body?.username || "").trim();
  const currentPassword = String(body?.currentPassword || "");
  const newPassword = String(body?.newPassword || "");

  if (!username || !currentPassword || !newPassword) {
    return sendJson(res, 400, { error: "username_current_and_new_password_required" });
  }
  if (authenticatedUser !== username) {
    return sendJson(res, 403, { error: "forbidden" });
  }
  if (newPassword.length < 12) {
    return sendJson(res, 400, { error: "password_too_short" });
  }
  if (tooLong(username, newPassword) || currentPassword.length > MAX_PASSWORD) {
    return sendJson(res, 400, { error: "credential_too_long" });
  }

  const user = await auth.getUser(username);
  if (!user) {
    return sendJson(res, 404, { error: "local_user_not_found" });
  }
  if (!await auth.verifyPassword(currentPassword, user.passwordHash)) {
    return sendJson(res, 401, { error: "invalid_current_password" });
  }

  await auth.updateUserFields(username, {
    passwordHash: await auth.hashPassword(newPassword),
    updatedAt: new Date().toISOString()
  });

  // Remove todas as sessões antigas (força novo login)
  await sessions.removeAllForUser(username);

  sendJson(res, 200, { ok: true });
}

/* ═══ SESSION ═══ */
async function session(req, res) {
  const username = await sessions.validate(extractToken(req));
  if (!username) return sendJson(res, 401, { error: "unauthorized" });
  sendJson(res, 200, { username });
}

module.exports = {
  login,
  register,
  recoverPassword,
  requestEmailReset,
  createRecoveryCode,
  logout,
  getProfile,
  updateProfile,
  changePassword,
  session
};
