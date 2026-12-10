const service = require("../services/order-margins.service");
const { readJsonBody } = require("../middleware/body-parser");
const { sendJson } = require("../utils/http");
const BASE = "/api/order-margins";

async function handle(req, res, user, url) {
  const suffix = url.pathname.slice(BASE.length);
  const input = Object.fromEntries(url.searchParams);
  let result;
  if (req.method === "GET" && !suffix) result = await service.list(user, input);
  else if (req.method === "POST" && suffix === "/import") result = await service.importOrders(user, await readJsonBody(req));
  else if (req.method === "DELETE" && !suffix) result = await service.clear(user);
  else {
    const match = suffix.match(/^\/([^/]+)(\/costs)?$/);
    if (match && req.method === "GET" && !match[2]) result = await service.detail(user, decodeURIComponent(match[1]));
    else if (match && req.method === "POST" && match[2]) result = await service.saveCosts(user, decodeURIComponent(match[1]), await readJsonBody(req));
    else return sendJson(res, 404, { error: "not_found" });
  }
  sendJson(res, 200, result);
}

module.exports = { BASE, handle };
