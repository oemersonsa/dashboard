const { URL } = require("url");
const { setCorsHeaders } = require("../middleware/cors");
const rateLimit = require("../middleware/rate-limit");
const authMiddleware = require("../middleware/auth");
const staticServer = require("./static");
const { APP_ORIGIN } = require("../config/env");
const { client } = require("../db");
const logger = require("../utils/logger");
const { sendJson, sendText } = require("../utils/http");

const authRoutes = require("../routes/auth.routes");
const stateRoutes = require("../routes/state.routes");
const returnsAnalysisRoutes = require("../routes/returns-analysis.routes");
const orderMarginsRoutes = require("../routes/order-margins.routes");
const mercadoLivreRoutes = require("../routes/mercado-livre.routes");
const cronRoutes = require("../routes/cron.routes");

let healthCache = { at: 0, ok: false };

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url, APP_ORIGIN);
  } catch {
    return sendJson(res, 400, { error: "invalid_url" });
  }
  const ip = rateLimit.getClientIp(req);
  const startedAt = Date.now();
  const requestId = Math.random().toString(36).slice(2, 10);
  res.setHeader("X-Request-Id", requestId);

  setCorsHeaders(res, req);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const isApi = url.pathname.startsWith("/api/");
  if ((isApi || url.pathname.startsWith("/health")) && !rateLimit.check(ip)) {
    return sendJson(res, 429, { error: "too_many_requests" });
  }

  try {
    if (req.method === "GET" && url.pathname === "/api/cron/mercado-livre") return await cronRoutes.handle(req, res);
    // ─── Healthcheck ───────────────────────────────────────────────────
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { status: "ok" });
    }
    if (req.method === "GET" && url.pathname === "/health/database") {
      try {
        // Cache curto: healthcheck público não deve virar martelada no banco.
        if (Date.now() - healthCache.at > 5000 || !healthCache.ok) {
          await client.execute("SELECT 1 AS ok");
          healthCache = { at: Date.now(), ok: true };
        }
        return sendJson(res, 200, { status: "ok", database: "ok" });
      } catch (error) {
        healthCache = { at: Date.now(), ok: false };
        logger.error("Database health check failed", {
          code: error.code || "",
          causeCode: error.cause?.code || ""
        });
        return sendJson(res, 503, { status: "degraded", database: "unavailable" });
      }
    }

    // ─── Public auth routes ────────────────────────────────────────────
    if (req.method === "GET" && url.pathname === `${mercadoLivreRoutes.BASE}/callback`) {
      return await mercadoLivreRoutes.callback(req, res, url);
    }
    if (req.method === "POST" && url.pathname === "/api/auth/register") {
      return await authRoutes.register(req, res);
    }
    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      return await authRoutes.login(req, res);
    }
    if (req.method === "POST" && url.pathname === "/api/auth/recover") {
      return await authRoutes.recoverPassword(req, res);
    }
    if (req.method === "GET" && url.pathname === "/api/auth/session") {
      return await authRoutes.session(req, res);
    }
    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      return await authRoutes.logout(req, res);
    }

    // ─── Protected routes ──────────────────────────────────────────────
    const authenticatedUser = await authMiddleware.validate(req, url);   // ⬅️ await

    if (req.method === "GET" && url.pathname === "/api/auth/profile") {
      if (!authenticatedUser) return sendJson(res, 401, { error: "unauthorized" });
      return await authRoutes.getProfile(req, res, authenticatedUser);
    }
    if (req.method === "PATCH" && url.pathname === "/api/auth/profile") {
      if (!authenticatedUser) return sendJson(res, 401, { error: "unauthorized" });
      return await authRoutes.updateProfile(req, res, authenticatedUser);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/change-password") {
      if (!authenticatedUser) return sendJson(res, 401, { error: "unauthorized" });
      return await authRoutes.changePassword(req, res, authenticatedUser);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/recovery-code") {
      if (!authenticatedUser) return sendJson(res, 401, { error: "unauthorized" });
      return await authRoutes.createRecoveryCode(req, res, authenticatedUser);
    }

    if (url.pathname.startsWith("/api/")) {
      if (!authenticatedUser) return sendJson(res, 401, { error: "unauthorized" });

      if (url.pathname === mercadoLivreRoutes.BASE || url.pathname.startsWith(`${mercadoLivreRoutes.BASE}/`)) {
        return await mercadoLivreRoutes.handle(req, res, authenticatedUser, url);
      }
      if (url.pathname === returnsAnalysisRoutes.BASE || url.pathname.startsWith(`${returnsAnalysisRoutes.BASE}/`)) {
        return await returnsAnalysisRoutes.handle(req, res, authenticatedUser, url);
      }
      if (url.pathname === orderMarginsRoutes.BASE || url.pathname.startsWith(`${orderMarginsRoutes.BASE}/`)) {
        return await orderMarginsRoutes.handle(req, res, authenticatedUser, url);
      }

      if (req.method === "GET" && url.pathname === "/api/state") {
        return await stateRoutes.getState(req, res, authenticatedUser);
      }
      if (req.method === "POST" && url.pathname === "/api/state") {
        return await stateRoutes.saveState(req, res, authenticatedUser);
      }
      if (req.method === "PATCH" && url.pathname === "/api/state") {
        return await stateRoutes.patchState(req, res, authenticatedUser);
      }
    }

    // ─── Static files ──────────────────────────────────────────────────
    if (req.method === "GET" || req.method === "HEAD") {
      return await staticServer.serve(req, res, url);
    }

    if (url.pathname.startsWith("/api/")) {
      return sendJson(res, 404, { error: "not_found" });
    }
    sendText(res, 404, "Not found");
  } catch (error) {
    const statusCode = error.statusCode || 500;
    logger.error("Unhandled error", {
      message: error.message,
      stack: statusCode === 500 ? error.stack : undefined,
      code: error.code || "",
      causeCode: error.cause?.code || "",
      path: url.pathname,
      requestId
    });
    if (res.headersSent) { res.destroy(); return; }
    const safeMessage = statusCode === 500 ? "internal_server_error" : (error.code || error.message);
    sendJson(res, statusCode, { error: safeMessage });
  } finally {
    if (isApi) logger.info("Request", { method: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - startedAt, requestId });
  }
}

module.exports = { handleRequest };
