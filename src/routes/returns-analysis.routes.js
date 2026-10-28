const service = require("../services/returns-analysis.service");
const mercadoLivre = require("../services/returns-analysis-ml.service");
const { readJsonBody } = require("../middleware/body-parser");
const BASE = "/api/return-analysis";
async function handle(req, res, user, url) {
  const suffix = url.pathname.slice(BASE.length), input = Object.fromEntries(url.searchParams);
  let result;
  if (req.method === "GET" && suffix === "/mercado-livre") result = await mercadoLivre.status(user);
  else if (req.method === "POST" && suffix === "/mercado-livre/sync") result = await mercadoLivre.step(user, await readJsonBody(req));
  else if (req.method === "POST" && suffix === "/mercado-livre/preview") result = await mercadoLivre.preview(user, await readJsonBody(req));
  else if (req.method === "POST" && suffix === "/mercado-livre/import") result = await mercadoLivre.apply(user, await readJsonBody(req));
  else if (req.method === "POST" && suffix === "/mercado-livre/cancel") result = await mercadoLivre.cancel(user, await readJsonBody(req));
  else if (req.method === "GET" && !suffix) result = await service.list(user, input, input.export === "1");
  else if (req.method === "GET" && suffix === "/export") result = await service.exportBase(user, input);
  else if (req.method === "POST" && suffix === "/preview") result = await service.preview(user, await readJsonBody(req));
  else if (req.method === "POST" && suffix === "/import") result = await service.apply(user, await readJsonBody(req));
  else if (req.method === "DELETE" && !suffix) result = await service.clear(user, await readJsonBody(req));
  else { res.writeHead(404, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "not_found" })); return; }
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(result));
}
module.exports = { BASE, handle };
