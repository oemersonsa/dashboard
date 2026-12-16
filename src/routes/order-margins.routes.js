const service = require("../services/order-margins.service");
const { readJsonBody } = require("../middleware/body-parser");
const { sendJson } = require("../utils/http");
const BASE = "/api/order-margins";

async function handle(req, res, user, url) {
  const suffix = url.pathname.slice(BASE.length);
  const input = Object.fromEntries(url.searchParams);
  let result;
  if (req.method === "GET" && !suffix) result = await service.list(user, input);
  else if (req.method === "GET" && suffix === "/imports") result = await service.listImports(user);
  else if (req.method === "POST" && suffix === "/import") result = await service.importOrders(user, await readJsonBody(req));
  else if (req.method === "DELETE" && !suffix) result = await service.clear(user, input.platform || "all");
  else {
    // /:platformKey/:orderId[/costs] (atual) e /:orderId[/costs] (legado,
    // resolvido na plataforma padrão com busca nas demais como fallback).
    const scoped = suffix.match(/^\/([^/]+)\/([^/]+)(\/costs)?$/);
    const legacy = suffix.match(/^\/([^/]+)(\/costs)?$/);
    if (scoped && req.method === "GET" && !scoped[3]) result = await service.detail(user, decodeURIComponent(scoped[2]), decodeURIComponent(scoped[1]));
    else if (scoped && req.method === "POST" && scoped[3]) result = await service.saveCosts(user, decodeURIComponent(scoped[2]), await readJsonBody(req), decodeURIComponent(scoped[1]));
    else if (legacy && req.method === "GET" && !legacy[2]) result = await service.detail(user, decodeURIComponent(legacy[1]));
    else if (legacy && req.method === "POST" && legacy[2]) result = await service.saveCosts(user, decodeURIComponent(legacy[1]), await readJsonBody(req));
    else return sendJson(res, 404, { error: "not_found" });
  }
  sendJson(res, 200, result);
}

module.exports = { BASE, handle };
