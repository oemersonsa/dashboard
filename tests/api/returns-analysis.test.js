import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";
import { fixtureData, range } from "../fixtures/returns-analysis.js";

const BASE = "/api/return-analysis";
const platforms = [{ key: "shopee", name: "Shopee", icon: "SH", color: "#ee4d2d", iconText: "#ffffff" }, { key: "outro", name: "Outro canal", icon: "O", color: "#378add" }];
let server, token, otherToken;
beforeAll(async () => {
  resetTestDb();
  server = await (await import("../../src/server/index.js")).startServer({ port: 0, host: "127.0.0.1" });
  for (const other of [false, true]) {
    const response = await fetch(`${server.url}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: `ra_${other}_${Date.now()}`, password: "senha-segura-1234" }) });
    const auth = await response.json(); expect(response.status).toBe(200);
    if (other) otherToken = auth.sessionToken; else token = auth.sessionToken;
    const saved = await req("/api/state", { method: "POST", data: { state: { platforms, db: {}, currentMonth: "2026-Outubro", currentScreen: "hub" } }, auth: auth.sessionToken });
    expect(saved.status).toBe(200);
  }
});
afterAll(async () => {
  await (await import("../../src/server/index.js")).stopServer();
  await cleanupTestDb();
});
async function req(path, { method = "GET", data, auth = token } = {}) {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: response.status, data: await response.json() };
}
function query(shopKey, options = {}) { return `${BASE}?${new URLSearchParams({ ...range, platformKey: "shopee", shopKey, ...options })}`; }
async function importData(shopName, data = fixtureData(), extra = {}) {
  const body = { platformKey: "shopee", shopName, data, ...extra };
  const preview = await req(`${BASE}/preview`, { method: "POST", data: body }); expect(preview.status).toBe(200);
  const applied = await req(`${BASE}/import`, { method: "POST", data: { ...body, fingerprint: preview.data.fingerprint } }); expect(applied.status).toBe(200);
  return { body, preview: preview.data, applied: applied.data };
}

describe("API de análise de devoluções", () => {
  it("exige autenticação em leitura, prévia, gravação, exportação e exclusão", async () => {
    for (const [method, suffix] of [["GET", ""], ["GET", "/export"], ["POST", "/preview"], ["POST", "/import"], ["DELETE", ""]]) {
      expect((await req(BASE + suffix, { method, auth: "", ...(method !== "GET" ? { data: {} } : {}) })).status).toBe(401);
    }
  });
  it("a prévia não grava e a confirmação valida o conteúdo e a versão", async () => {
    const body = { platformKey: "shopee", shopName: "previa", data: fixtureData() };
    const preview = await req(`${BASE}/preview`, { method: "POST", data: body });
    expect(preview.status).toBe(200); expect(preview.data.counts).toEqual({ orders: 8, cases: 8, stats: 4 });
    expect((await req(query("previa"))).data.total).toBe(0);
    expect((await req(`${BASE}/import`, { method: "POST", data: body })).data.error).toBe("ra_preview_required");
    const changed = structuredClone(body); changed.data.cases[0].refundCents++;
    const tampered = await req(`${BASE}/import`, { method: "POST", data: { ...changed, fingerprint: preview.data.fingerprint } });
    expect(tampered.status).toBe(409);
    const saved = await req(`${BASE}/import`, { method: "POST", data: { ...body, fingerprint: preview.data.fingerprint } });
    expect(saved.status).toBe(200);
    const repeated = await req(`${BASE}/import`, { method: "POST", data: { ...body, fingerprint: preview.data.fingerprint } });
    expect(repeated.status).toBe(409);
    expect((await req(query("previa"))).data.groups.completed.cases).toBe(2);
  });
  it("reimporta sem duplicar e atualiza situações pelo mesmo ID", async () => {
    const first = await importData("idempotencia");
    const again = await importData("idempotencia");
    expect(again.applied.version).toBe(first.applied.version);
    expect(again.applied.changes.cases).toEqual({ added: 0, updated: 0, unchanged: 8 });
    const updated = fixtureData(); const row = updated.cases.find(row => row.id === "R-PENDING");
    row.status = "Aprovada"; row.refundAt = "2026-10-10";
    const batch = { orders: [], cases: [row], stats: [] };
    const next = await importData("idempotencia", batch);
    expect(next.preview.transitions).toEqual([{ id: row.id, before: "returnedPending", after: "completed" }]);
    const result = (await req(query("idempotencia"))).data;
    expect(result.total).toBe(8); expect(result.groups.completed.cases).toBe(3);
    expect(result.imports).toHaveLength(2);
  });
  it("isola usuário, plataforma e loja, inclusive quando os IDs são iguais", async () => {
    await importData("isolada"); await importData("isolada-2"); await importData("isolada", fixtureData(), { platformKey: "outro" });
    const other = await req(query("isolada"), { auth: otherToken });
    expect(other.data.total).toBe(0); expect(other.data.scopes).toEqual([]); expect(other.data.imports).toEqual([]);
    const result = (await req(query("isolada"))).data;
    expect(result.groups.completed.cases).toBe(2); expect(result.products).toHaveLength(1);
    expect(result.imports.every(item => item.shopKey === "isolada" && item.platformKey === "shopee")).toBe(true);
    const exported = await req(`${BASE}/export?platformKey=shopee&shopKey=isolada`, { auth: otherToken });
    expect(exported.data.data.cases).toEqual([]);
  });
  it("busca e pagina sem limitar os totais; exporta o filtro inteiro", async () => {
    const base = fixtureData(), example = base.cases[0];
    const cases = Array.from({ length: 55 }, (_, index) => ({ ...example, id: `PAGE-${String(index).padStart(2, "0")}` }));
    await importData("paginas", { ...base, cases });
    const first = (await req(query("paginas"))).data;
    expect(first.tableTotal).toBe(55); expect(first.records).toHaveLength(50); expect(first.nextOffset).toBe(50); expect(first.groups.completed.cases).toBe(55);
    const second = (await req(query("paginas", { offset: 50 }))).data;
    expect(second.records).toHaveLength(5); expect(second.nextOffset).toBeNull();
    expect((await req(query("paginas", { export: 1 }))).data.records).toHaveLength(55);
    const filtered = (await req(query("paginas", { q: "page-00", category: "completed" }))).data;
    expect(filtered.records).toHaveLength(1); expect(filtered.reconciliation).toEqual(first.reconciliation);
  });
  it("busca casos pela venda/pagamento herdados, mesmo com conclusão fora do período", async () => {
    const data = fixtureData(); data.cases = [data.cases.find(row => row.id === "R-NEW")];
    data.cases[0].soldAt = ""; data.cases[0].refundAt = "2026-11-10"; data.cases[0].deliveredAt = "2026-11-09"; data.cases[0].startedAt = "2026-11-05";
    await importData("datas-herdadas", data);
    const sale = (await req(query("datas-herdadas", { basis: "sale" }))).data;
    expect(sale.groups.completed.cases).toBe(1); expect(sale.missingOrders).toBe(0);
    expect(sale.reconciliation.detailed.refundDatedCents).toBe(20000);
    const completion = (await req(query("datas-herdadas", { from: "2026-11-01", to: "2026-11-30" }))).data;
    expect(completion.groups.completed.cases).toBe(1); expect(completion.records[0].linkedOrder).toBe(true);
    expect((await req(query("datas-herdadas"))).data.groups.completed.cases).toBe(0);
  });
  it("preserva os dados de análise em saves completos e parciais do negócio", async () => {
    const beforeState = (await req("/api/state")).data.state;
    await importData("independente");
    expect((await req("/api/state")).data.state).toEqual(beforeState);
    const state = { ...beforeState, db: { "2026-Outubro": { days: [{ d: "01/10", shopee: 1234, orders_shopee: 3, outro: 0, orders_outro: 0 }], returns: { shopee: 50, outro: 0 } } }, currentMonth: "2026-Outubro" };
    expect((await req("/api/state", { method: "POST", data: { state } })).status).toBe(200);
    expect((await req(query("independente"))).data.groups.completed.cases).toBe(2);
    const version = (await req("/api/state")).data.state.updatedAt;
    expect((await req("/api/state", { method: "PATCH", data: { expectedUpdatedAt: version, changes: { months: {
      "2026-Outubro": { days: state.db["2026-Outubro"].days, deletedDays: [], returns: state.db["2026-Outubro"].returns }
    } } } })).status).toBe(200);
    expect((await req(query("independente"))).data.groups.completed.cases).toBe(2);
    expect((await req("/api/state")).data.state.db).toEqual(state.db);
  });
  it("exporta JSON sanitizado e o reimporta em outra loja", async () => {
    const data = fixtureData(); data.cases[0].cpf = "12345678900"; data.cases[0].note = "Ficou grande; meu sogro passou por cirurgia";
    await importData("exportavel", data);
    const backup = (await req(`${BASE}/export?platformKey=shopee&shopKey=exportavel`)).data;
    expect(backup).toMatchObject({ type: "kanri-returns-analysis", version: 1, platformKey: "shopee" });
    expect(JSON.stringify(backup)).not.toContain("12345678900"); expect(JSON.stringify(backup)).not.toContain("cirurgia");
    await importData("copia", backup.data);
    expect((await req(`${BASE}/export?platformKey=shopee&shopKey=copia`)).data.data).toEqual(backup.data);
  });
  it("exclui só a loja confirmada e rejeita versão antiga, preservando lançamentos", async () => {
    const { applied } = await importData("excluir"), before = (await req("/api/state")).data.state;
    const wrong = await req(BASE, { method: "DELETE", data: { platformKey: "shopee", shopKey: "excluir", expectedVersion: "antiga" } }); expect(wrong.status).toBe(409);
    const cleared = await req(BASE, { method: "DELETE", data: { platformKey: "shopee", shopKey: "excluir", expectedVersion: applied.version } }); expect(cleared.status).toBe(200);
    expect((await req(query("excluir"))).data.total).toBe(0);
    expect((await req(query("exportavel"))).data.total).toBe(8);
    expect((await req("/api/state")).data.state).toEqual(before);
    expect((await req(BASE, { method: "DELETE", data: { platformKey: "shopee", shopKey: "excluir", expectedVersion: applied.version } })).status).toBe(409);
  });
  it("valida destino, dados e intervalo, sem gravação parcial", async () => {
    for (const bad of [{ platformKey: "inexistente", shopName: "X", data: fixtureData() }, { platformKey: "shopee", shopName: "!", data: fixtureData() }, { platformKey: "shopee", shopName: "X", data: {} }, { platformKey: "shopee", shopName: "X", data: { orders: [], cases: [], stats: [] } }]) {
      expect((await req(`${BASE}/preview`, { method: "POST", data: bad })).status).toBe(400);
    }
    expect((await req(query("x", { from: "2026-02-30" }))).status).toBe(400);
    expect((await req(query("x", { offset: -1 }))).status).toBe(400);
    expect((await req(BASE + "/desconhecido")).status).toBe(404);
    expect((await req(query("x"))).data.total).toBe(0);
  });
});
