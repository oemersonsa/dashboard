const { APP_ORIGIN } = require("../config/env");

const LOCALHOST = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;

function originAllowed(origin) {
  if (!origin) return false;
  if (origin === APP_ORIGIN) return true;
  // Em desenvolvimento, qualquer porta local (Electron, Vite etc.).
  if (process.env.NODE_ENV !== "production" && LOCALHOST.test(origin)) return true;
  return false;
}

function setCorsHeaders(res, req) {
  const requestOrigin = req ? String(req.headers["origin"] || "") : "";
  if (requestOrigin === "" || requestOrigin === "null" || requestOrigin === "file://") {
    // Sem origem (curl, Electron file://): "*" sem credenciais.
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (originAllowed(requestOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  } else {
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

module.exports = { setCorsHeaders, originAllowed };
