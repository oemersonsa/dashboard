import { beforeAll, beforeEach, afterAll, afterEach, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";
import { mlFixture } from "../fixtures/returns-analysis-ml.js";
const require = createRequire(import.meta.url), nativeFetch = globalThis.fetch;
const BASE = "/api/return-analysis", ML = BASE + "/mercado-livre";
let info, db, service, ml, token, otherToken, seller, fixture, calls, errorPath, errorStatus, orderTotal, onProvider;
const input = { sellerId: "123", platformKey: "ml", from: "2026-10-01", to: "2026-10-31" };
async function request(path, { method = "GET", data, auth = token } = {}) {
  const res = await nativeFetch(info.url + path, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: res.status, data: await res.json() };
}
async function connect(id, user = "ra-ml") { seller = id; const auth = await ml.authorize(user); await ml.callback(new URLSearchParams({ state: auth.state, code: "code" }), auth.state); }
async function drain(run) {
  for (let i = 0; i < 120 && run.status === "collecting"; i++) run = await service.step("ra-ml", { runId: run.id, expectedVersion: run.version });
  expect(run.status).toBe("ready"); return run;
}
async function prepared() {
  const run = await drain(await service.step("ra-ml", input));
  return { run, preview: await service.preview("ra-ml", { runId: run.id }) };
}
beforeAll(async () => {
  resetTestDb();
  Object.assign(require("../../src/config/env"), { APP_ORIGIN: "https://kanri.example", ML_CLIENT_ID: "app", ML_CLIENT_SECRET: "secret", ML_REDIRECT_URI: "https://kanri.example/api/integrations/mercado-livre/callback", ML_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") });
  info = await require("../../src/server/index").startServer({ port: 0, host: "127.0.0.1" }); db = require("../../src/db"); service = require("../../src/services/returns-analysis-ml.service"); ml = require("../../src/services/mercado-livre.service");
  for (const user of ["ra-ml", "ra-ml-other"]) {
    const auth = await request("/api/auth/register", { method: "POST", data: { username: user, password: "safe-password-1234" }, auth: "" });
    if (user === "ra-ml") token = auth.data.sessionToken; else otherToken = auth.data.sessionToken;
    expect((await request("/api/state", { method: "POST", auth: auth.data.sessionToken, data: { state: { platforms: [{ key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe600" }], db: {}, currentMonth: "2026-Outubro", currentScreen: "hub" } } })).status).toBe(200);
  }
});
beforeEach(async () => {
  for (const table of ["ra_ml_stage", "ra_ml_runs", "ra_imports", "ra_records", "ra_scopes", "ml_connections", "ml_oauth_states"]) await db.execute(`DELETE FROM ${table}`);
  fixture = mlFixture(); calls = []; errorPath = ""; errorStatus = 200; orderTotal = undefined; onProvider = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    const parsed = new URL(url); expect(parsed.origin).toBe("https://api.mercadolibre.com"); calls.push({ parsed, options });
    if (onProvider) await onProvider(parsed);
    if (parsed.pathname === errorPath) return Response.json({ message: "PRIVATE_PROVIDER_MESSAGE" }, { status: errorStatus });
    if (parsed.pathname === "/oauth/token") return Response.json({ access_token: `access-${seller}`, refresh_token: `refresh-${seller}`, user_id: seller, expires_in: 7200 });
    const id = options.headers.Authorization.split("-").at(-1);
    if (parsed.pathname === "/users/me") return Response.json({ id, nickname: `Loja ${id}` });
    const data = id === "123" ? fixture : mlFixture(id);
    const page = values => values.slice(Number(parsed.searchParams.get("offset") || 0), Number(parsed.searchParams.get("offset") || 0) + 50);
    if (parsed.pathname === "/orders/search") {
      expect(parsed.searchParams.get("seller")).toBe(id);
      const from = Date.parse(parsed.searchParams.get("order.date_created.from")), to = Date.parse(parsed.searchParams.get("order.date_created.to"));
      const values = Object.values(data.orders).filter(row => Date.parse(row.date_created) >= from && Date.parse(row.date_created) <= to);
      return Response.json({ results: page(values), paging: { total: orderTotal ?? values.length } });
    }
    if (parsed.pathname === "/post-purchase/v1/claims/search") {
      expect(parsed.searchParams.get("players.user_id")).toBe(id); expect(parsed.searchParams.get("players.role")).toBe("respondent");
      const match = /^(date_created|last_updated):after:(.*),before:(.*)$/.exec(parsed.searchParams.get("range")); expect(match).toBeTruthy();
      const values = Object.values(data.claims).filter(row => Date.parse(row[match[1]]) >= Date.parse(match[2]) && Date.parse(row[match[1]]) <= Date.parse(match[3]));
      return Response.json({ data: page(values), paging: { total: values.length } });
    }
    const claim = /^\/post-purchase\/v1\/claims\/(\d+)$/.exec(parsed.pathname);
    if (claim) return Response.json(data.claims[claim[1]] || {}, { status: data.claims[claim[1]] ? 200 : 404 });
    const returned = /^\/post-purchase\/v2\/claims\/(\d+)\/returns$/.exec(parsed.pathname);
    if (returned) return Response.json(data.returns[returned[1]] || {}, { status: data.returns[returned[1]] ? 200 : 404 });
    if (parsed.pathname.startsWith("/post-purchase/v1/claims/reasons/")) return Response.json({ id: "PDD1", detail: "Tamanho não serviu", name: "size" });
    const review = /^\/post-purchase\/v1\/returns\/(\d+)\/reviews$/.exec(parsed.pathname);
    if (review) return Response.json(data.reviews[review[1]] || { reviews: [] });
    const shipment = /^\/shipments\/(\d+)$/.exec(parsed.pathname); if (shipment) return Response.json(data.shipments[shipment[1]]);
    const order = /^\/orders\/(\d+)$/.exec(parsed.pathname); if (order) return Response.json(data.orders[order[1]]);
    throw new Error("Unexpected provider endpoint: " + parsed.pathname);
  });
  await connect("123"); calls = [];
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { await require("../../src/server/index").stopServer(); await cleanupTestDb(); });

it("exige autenticação e isola checkpoints por usuário e conta", async () => {
  for (const suffix of ["", "/sync", "/preview", "/import", "/cancel"]) expect((await request(ML + suffix, { auth: "", method: suffix ? "POST" : "GET", data: suffix ? {} : undefined })).status).toBe(401);
  const start = await request(ML + "/sync", { method: "POST", data: input }); expect(start.status).toBe(200);
  const before = calls.length;
  expect((await request(ML + "/sync", { method: "POST", auth: otherToken, data: { runId: start.data.id, expectedVersion: 0 } })).status).toBe(404);
  expect((await request(ML, { auth: otherToken })).data.runs).toEqual([]); expect(calls).toHaveLength(before);
  await expect(service.step("ra-ml", { ...input, sellerId: "999" })).rejects.toMatchObject({ code: "ml_not_connected" });
});
it("consulta criação e atualização, cruza pedido antigo e confirma sem alterar dashboard/cache existente", async () => {
  const before = (await request("/api/state")).data.state;
  const { run, preview } = await prepared();
  expect(preview.groups).toMatchObject({ completed: 2, refundOnly: 1, returnedPending: 1, review: 1, cancelled: 1 });
  expect(preview.linkage.missingOrders).toBe(0); expect(preview.counts.orders).toBe(6);
  expect(await db.queryAll("SELECT * FROM ra_records")).toEqual([]);
  expect(calls.some(call => call.parsed.pathname === "/orders/1001")).toBe(true);
  expect(calls.filter(call => call.parsed.pathname.endsWith("claims/search")).map(call => call.parsed.searchParams.get("range").split(":")[0])).toEqual(["date_created", "last_updated"]);
  const applied = await request(ML + "/import", { method: "POST", data: { runId: run.id, fingerprint: preview.fingerprint } }); expect(applied.status).toBe(200);
  const result = (await request(BASE + "?from=2026-10-01&to=2026-10-31&platformKey=ml&shopKey=ml-123")).data;
  expect(result.groups.completed.cases).toBe(2); expect(result.groups.completed.refundCents).toBeNull();
  expect(result.reconciliation.api.refundedCents).toBe(50000);
  expect((await request("/api/state")).data.state).toEqual(before);
  expect(await db.queryAll("SELECT * FROM ml_records")).toEqual([]);
  expect(await db.queryAll("SELECT * FROM ra_ml_stage")).toEqual([]);
  const saved = JSON.stringify(await db.queryAll("SELECT payload FROM ra_records"));
  expect(saved).not.toContain("PRIVATE_"); expect(saved).not.toContain("access-"); expect(saved).not.toContain("refresh-");
  expect(calls.every(call => !call.options.method || call.options.method === "GET")).toBe(true);
});
it("retoma após 429, rejeita páginas parciais e não avança a versão quando uma página falha", async () => {
  let run = await service.step("ra-ml", input);
  await expect(service.preview("ra-ml", { runId: run.id })).rejects.toMatchObject({ code: "ra_ml_sync_incomplete" });
  errorPath = "/orders/search"; errorStatus = 429;
  await expect(service.step("ra-ml", { runId: run.id, expectedVersion: run.version })).rejects.toMatchObject({ code: "ml_rate_limited" });
  expect((await service.status("ra-ml")).runs[0].version).toBe(run.version);
  expect((await db.queryOne("SELECT lock_id FROM ra_ml_runs WHERE id=?", [run.id])).lock_id).toBeNull();
  errorPath = ""; run = await drain((await service.status("ra-ml")).runs[0]);
  expect((await service.preview("ra-ml", { runId: run.id })).groups.completed).toBe(2);
});
it("não duplica ao repetir consulta e atualiza pendências conhecidas mesmo fora da busca", async () => {
  let { run, preview } = await prepared(); await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  ({ run, preview } = await prepared()); expect(preview.changes.cases).toEqual({ added: 0, updated: 0, unchanged: 6 });
  await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  fixture.claims["105"].date_created = "2026-08-01T12:00:00.000-03:00"; fixture.claims["105"].last_updated = "2026-09-01T12:00:00.000-03:00"; fixture.claims["105"].stage = "claim";
  ({ run, preview } = await prepared()); expect(preview.groups.completed).toBe(3);
  expect(preview.transitions).toContainEqual({ id: "ml-return-205-1005", before: "review", after: "completed" });
});
it("encontra reclamação antiga atualizada no intervalo sem mover a venda para o mês atual", async () => {
  fixture.claims["101"].date_created = "2026-09-30T10:00:00.000-03:00";
  const { run, preview } = await prepared(); expect(preview.groups.completed).toBe(2);
  await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  const result = (await request(BASE + "?from=2026-10-01&to=2026-10-31&basis=sale")).data;
  expect(result.groups.completed.cases).toBe(1);
});

it("indexa o encerramento mesmo quando venda, pagamento, envio e recebimento são de outro mês", async () => {
  fixture.orders["1001"].date_closed = "2026-09-30T23:31:00.000-03:00";
  fixture.claims["101"].date_created = "2026-09-30T23:40:00.000-03:00";
  fixture.claims["101"].last_updated = "2026-10-01T00:20:00.000-03:00";
  fixture.returns["101"].date_created = fixture.claims["101"].date_created;
  fixture.returns["101"].date_closed = fixture.claims["101"].last_updated;
  fixture.shipments["301"].status_history.date_delivered = "2026-09-30T23:50:00.000-03:00";
  const { run, preview } = await prepared(); await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  const result = (await request(BASE + "?from=2026-10-01&to=2026-10-01")).data;
  expect(result.groups.completed.cases).toBe(1); expect(result.records[0]).toMatchObject({ orderId: "1001", linkedOrder: true, date: "2026-10-01T00:20:00" });
});
it("mantém permissões e evidências ausentes como conferência, nunca finalizadas", async () => {
  errorPath = "/shipments/301"; errorStatus = 403;
  const { run, preview } = await prepared(); expect(preview.groups.completed).toBe(1); expect(preview.groups.review).toBe(2);
  expect(JSON.stringify(preview)).not.toContain("PRIVATE_PROVIDER_MESSAGE");
  await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  const row = JSON.parse((await db.queryOne("SELECT payload FROM ra_records WHERE kind='cases' AND record_key='ml-return-201-1001'")).payload);
  expect(row.api.issues).toContain("shipment:ml_permission_denied");
});

it("substitui referências provisórias pela devolução identificada sem duplicar casos", async () => {
  errorPath = "/post-purchase/v2/claims/101/returns"; errorStatus = 404;
  let { run, preview } = await prepared(); await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  expect(await db.queryOne("SELECT record_key FROM ra_records WHERE record_key='ml-claim-101-1001'")).toBeTruthy();
  errorPath = "";
  ({ run, preview } = await prepared()); expect(preview.changes.cases.removed).toBe(1); expect(preview.groups.completed).toBe(2);
  await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  expect(await db.queryOne("SELECT record_key FROM ra_records WHERE record_key='ml-claim-101-1001'")).toBeNull();
  expect((await db.queryAll("SELECT record_key FROM ra_records WHERE kind='cases'")).length).toBe(6);
});

it("percorre páginas de 50 e blocos de 31 dias antes de habilitar a prévia", async () => {
  for (let i = 0; i < 51; i++) fixture.orders[String(2000 + i)] = { ...structuredClone(fixture.orders["1002"]), id: String(2000 + i) };
  const run = await drain(await service.step("ra-ml", { ...input, from: "2026-09-01" }));
  const preview = await service.preview("ra-ml", { runId: run.id }); expect(preview.counts.orders).toBe(57);
  expect(calls.some(call => call.parsed.pathname === "/orders/search" && call.parsed.searchParams.get("offset") === "50")).toBe(true);
  expect(new Set(calls.filter(call => call.parsed.pathname === "/orders/search").map(call => call.parsed.searchParams.get("order.date_created.from"))).size).toBe(2);
});

it("permissão negada na busca essencial não produz uma prévia aplicável", async () => {
  let run = await service.step("ra-ml", input); run = await service.step("ra-ml", { runId: run.id, expectedVersion: run.version });
  errorPath = "/post-purchase/v1/claims/search"; errorStatus = 403;
  await expect(service.step("ra-ml", { runId: run.id, expectedVersion: run.version })).rejects.toMatchObject({ code: "ml_permission_denied" });
  await expect(service.preview("ra-ml", { runId: run.id })).rejects.toMatchObject({ code: "ra_ml_sync_incomplete" });
  expect(await db.queryAll("SELECT * FROM ra_records")).toEqual([]);
});
it("bloqueia prévia obsoleta, alteração da conta, lease concorrente e checkpoint expirado", async () => {
  let run = await service.step("ra-ml", input);
  await db.execute("UPDATE ra_ml_runs SET lock_id='other',lock_until=? WHERE id=?", [Date.now() + 60000, run.id]);
  await expect(service.step("ra-ml", { runId: run.id, expectedVersion: run.version })).rejects.toMatchObject({ code: "ra_ml_run_busy" });
  await db.execute("UPDATE ra_ml_runs SET lock_until=0 WHERE id=?", [run.id]);
  run = await service.step("ra-ml", { runId: run.id, expectedVersion: run.version });
  await expect(service.step("ra-ml", { runId: run.id, expectedVersion: 0 })).rejects.toMatchObject({ code: "ra_ml_run_changed" });
  run = await drain(run); const preview = await service.preview("ra-ml", { runId: run.id });
  const analysis = require("../../src/services/returns-analysis.service"), incoming = { platformKey: "ml", shopKey: "ml-123", shopName: "Loja 123 (123)", data: { orders: [], cases: [], stats: [{ date: "2026-10-01", view: "placed", orders: 0, cancelledOrders: 0, returnedOrders: 0 }] } };
  const independent = await analysis.preview("ra-ml", incoming); await analysis.apply("ra-ml", { ...incoming, fingerprint: independent.fingerprint });
  await expect(service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint })).rejects.toMatchObject({ code: "ra_preview_expired" });
  await db.execute("UPDATE ml_connections SET generation='reconnected' WHERE user_id='ra-ml'");
  await expect(service.preview("ra-ml", { runId: run.id })).rejects.toMatchObject({ code: "ml_connection_changed" });
  await service.cancel("ra-ml", { runId: run.id });
  run = await service.step("ra-ml", input); await db.execute("UPDATE ra_ml_runs SET expires_at=0 WHERE id=?", [run.id]);
  await expect(service.preview("ra-ml", { runId: run.id })).rejects.toMatchObject({ code: "ra_ml_run_expired" });
});
it("descarta respostas em voo após desconexão e preserva a base já confirmada", async () => {
  const { run, preview } = await prepared(); await service.apply("ra-ml", { runId: run.id, fingerprint: preview.fingerprint });
  const next = await service.step("ra-ml", input);
  onProvider = async parsed => { if (parsed.pathname === "/orders/search") { onProvider = null; await ml.disconnect("ra-ml", "123"); } };
  await expect(service.step("ra-ml", { runId: next.id, expectedVersion: next.version })).rejects.toMatchObject({ code: "ra_ml_run_not_found" });
  expect(await db.queryAll("SELECT * FROM ra_ml_stage")).toEqual([]);
  expect((await db.queryAll("SELECT * FROM ra_records WHERE kind='cases'")).length).toBe(6);
});
it("mantém lojas diferentes separadas e valida intervalos, destino e limites", async () => {
  await connect("456");
  const first = await prepared(); await service.apply("ra-ml", { runId: first.run.id, fingerprint: first.preview.fingerprint });
  const other = await drain(await service.step("ra-ml", { ...input, sellerId: "456" }));
  const preview = await service.preview("ra-ml", { runId: other.id }); await service.apply("ra-ml", { runId: other.id, fingerprint: preview.fingerprint });
  expect((await request(BASE + "?from=2026-10-01&to=2026-10-31")).data.groups.completed.cases).toBe(4);
  expect((await request(BASE + "?from=2026-10-01&to=2026-10-31&platformKey=ml&shopKey=ml-456")).data.groups.completed.cases).toBe(2);
  for (const bad of [{ ...input, from: "2026-02-30" }, { ...input, from: "2026-01-01" }, { ...input, platformKey: "unknown" }]) await expect(service.step("ra-ml", bad)).rejects.toBeTruthy();
  const run = await service.step("ra-ml", input); orderTotal = 10000;
  await expect(service.step("ra-ml", { runId: run.id, expectedVersion: run.version })).rejects.toMatchObject({ code: "ml_range_too_large" });
});
