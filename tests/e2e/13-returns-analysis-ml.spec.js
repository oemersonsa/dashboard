import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { mlData } from "../fixtures/returns-analysis-ml.js";
import { normalizeData } from "../../public/scripts/features/returns-analysis/returns-analysis.calc.mjs";
const BASE = "/api/return-analysis", ML = BASE + "/mercado-livre";
const headersFor = sessionToken => ({ Authorization: `Bearer ${sessionToken}` });
async function setup(page, request) {
  const username = `raml_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const { sessionToken } = await (await request.post("/api/auth/register", { data: { username, password: "safe-password-1234" } })).json();
  const headers = headersFor(sessionToken);
  expect((await request.post("/api/state", { headers, data: { state: { platforms: [{ key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#ffe600" }], db: {}, goals: {}, currentScreen: "dashboard", activeTab: "returnsAnalysis", currentMonth: "2026-Outubro" } } })).ok()).toBeTruthy();
  await page.addInitScript(({ username, sessionToken }) => {
    localStorage.setItem("dashboard-vendas-session-v1", JSON.stringify({ username, serverSessionToken: sessionToken, provider: "local", expiresAt: Date.now() + 86400000 }));
    localStorage.setItem("dashboard-vendas-auth-v2", JSON.stringify({ auth: { username, provider: "local" }, currentScreen: "dashboard" }));
  }, { username, sessionToken });
  const data = normalizeData(mlData().data), state = { job: null, release: null, hold: false, rateLimit: false };
  const body = { platformKey: "mercado-livre", shopKey: "ml-123", shopName: "Loja 123 (123)", data };
  await page.route("**/api/return-analysis/mercado-livre**", async route => {
    const path = new URL(route.request().url()).pathname, input = route.request().postDataJSON();
    const respond = (data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    if (path === ML) return respond({ configured: true, connected: true, accounts: [{ sellerId: "123", nickname: "Loja 123" }, { sellerId: "456", nickname: "Loja 456" }], runs: state.job ? [state.job] : [] });
    if (path === ML + "/sync") {
      if (!input.runId) {
        expect(input.sellerId).toBe("123"); expect(input.platformKey).toBe("mercado-livre");
        state.job = { id: "11111111-1111-4111-8111-111111111111", sellerId: "123", platformKey: "mercado-livre", shopKey: "ml-123", shopName: "Loja 123 (123)", from: input.from, to: input.to, status: "collecting", version: 0, progress: { phase: "orders", orders: 0, details: 0 }, expiresAt: Date.now() + 3600000 };
      } else {
        expect(input.expectedVersion).toBe(state.job.version);
        if (state.hold) { state.hold = false; await new Promise(resolve => { state.release = resolve; }); }
        if (state.rateLimit) { state.rateLimit = false; return respond({ error: "ml_rate_limited" }, 429); }
        state.job.version++;
        state.job.progress = { phase: state.job.version >= 3 ? "ready" : "details", orders: 5, details: state.job.version >= 3 ? 6 : 1 };
        state.job.status = state.job.version >= 3 ? "ready" : "collecting";
      }
      return respond(state.job);
    }
    if (path === ML + "/preview") {
      const preview = await request.post(BASE + "/preview", { headers, data: body }); expect(preview.ok()).toBeTruthy();
      return respond({ ...await preview.json(), run: state.job, warnings: ["Reembolso do pedido não é atribuído automaticamente à devolução."], sample: data.cases.map(row => ({ id: row.id, orderId: row.orderId, status: row.status, reason: row.reason, issues: row.api.issues })) });
    }
    if (path === ML + "/import") {
      const applied = await request.post(BASE + "/import", { headers, data: { ...body, fingerprint: input.fingerprint } });
      const result = await applied.json();
      if (applied.ok()) { const job = state.job; state.job = null; return respond({ ...result, from: job.from, to: job.to }); }
      return respond(result, applied.status());
    }
    if (path === ML + "/cancel") { state.job = null; return respond({ ok: true }); }
    throw new Error("Unexpected path " + path);
  });
  return { headers, body, state };
}
async function ready(page) { await expect(page.locator("#dashboard-panel-returnsAnalysis")).toHaveAttribute("aria-busy", "false"); }
async function open(page) {
  await page.locator("#raOpenMl").click();
  await page.locator("#raMlSeller").selectOption("123");
  await page.locator("#raMlPlatform").selectOption("mercado-livre");
  await page.locator("#raMlTo").fill("2026-10-31");
}

test("API ML: pausa, recarga, prévia, confirmação, evidências e exportação", async ({ page, request }) => {
  await page.setViewportSize({ width: 1586, height: 1000 });
  const { headers, state } = await setup(page, request), errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/#/dashboard/returnsAnalysis?month=2026-Outubro"); await ready(page);
  await open(page); state.hold = true;
  await page.locator("#raMlGo").click();
  await expect.poll(() => Boolean(state.release)).toBe(true);
  await page.locator("#raMlPause").click(); state.release();
  await ready(page); await expect(page.locator("#raMlProgress")).toContainText("Consulta pausada");
  await expect(page.locator("#raMlConfirm")).toBeDisabled();
  expect((await (await request.get(BASE + "?from=2026-10-01&to=2026-10-31", { headers })).json()).total).toBe(0);
  await page.reload(); await ready(page); await page.locator("#raOpenMl").click();
  await page.locator("#raMlSeller").selectOption("123");
  await expect(page.locator("#raMlGo")).toHaveText("Continuar consulta");
  await expect(page.locator("#raMlFrom")).toBeDisabled();
  await page.locator("#raMlGo").click();
  await expect(page.locator("#raMlPreview")).toContainText("Devolução física finalizada: 2"); await ready(page);
  await expect(page.locator("#raKpis .ra-kpi:first-child > strong")).toHaveText("0");
  await page.locator("#raMlConfirm").click();
  await expect(page.locator("#raMlProgress")).toContainText("Dados da API salvos"); await ready(page);
  await expect(page.locator("#raKpis .ra-kpi:first-child > strong")).toHaveText("2");
  await expect(page.locator("#raKpis .ra-kpi:nth-child(2) > strong")).toHaveText("—");
  await expect(page.locator("#raKpis .ra-kpi:nth-child(2)")).toContainText("Nenhum valor por devolução informado");
  await expect(page.locator("#raProducts")).toContainText("Vestido de teste");
  await expect(page.locator("#raRows > tr")).toHaveCount(2); await expect(page.locator("#raRows img")).toHaveCount(0);
  await expect(page.locator("#raReasons")).toContainText("Tamanho não serviu");
  await expect(page.locator("#raReconciliation")).toContainText("API Mercado Livre — reembolso total dos pedidos");
  await page.getByRole("button", { name: "Conferir devolução ml-return-201-1001", exact: true }).click();
  await expect(page.locator("#raDetail")).toContainText("30/09/2026"); await expect(page.locator("#raDetail")).toContainText("não é data de crédito");
  await expect(page.locator("#raDetail")).toContainText("Reembolso total do pedido (não atribuído ao caso)");
  await expect(page.locator("#raDetail")).not.toContainText("PRIVATE_");
  await page.screenshot({ path: "output/design/returns-analysis-ml-desktop.png", fullPage: true });
  const download = page.waitForEvent("download"); await page.locator("#raExportBase").click();
  const backup = JSON.parse(await fs.readFile(await (await download).path(), "utf8")); expect(backup.data.cases[0].api.provider).toBe("mercadoLivre");
  expect(JSON.stringify(backup)).not.toContain("PRIVATE_");
  expect((await (await request.get("/api/state", { headers })).json()).state.db).toEqual({});
  for (const width of [768, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width); }
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator("#raMlBox").screenshot({ path: "output/design/returns-analysis-ml-mobile.png" });
  expect(errors).toEqual([]);
});

test("API ML: limite temporário e prévia alterada não aplicam resultados parciais", async ({ page, request }) => {
  const { state, body, headers } = await setup(page, request);
  await page.goto("/#/dashboard/returnsAnalysis?month=2026-Outubro"); await ready(page); await open(page);
  state.rateLimit = true; await page.locator("#raMlGo").click();
  await expect(page.locator("#raNotice")).toContainText("limitou as consultas"); await ready(page);
  await expect(page.locator("#raMlGo")).toHaveText("Continuar consulta"); await expect(page.locator("#raMlConfirm")).toBeDisabled();
  await page.locator("#raMlGo").click(); await expect(page.locator("#raMlPreview")).toContainText("Confira antes de gravar"); await ready(page);
  const changed = structuredClone(body); changed.data.cases[0].status = "Outra fotografia";
  const preview = await (await request.post(BASE + "/preview", { headers, data: changed })).json();
  expect((await request.post(BASE + "/import", { headers, data: { ...changed, fingerprint: preview.fingerprint } })).ok()).toBeTruthy();
  await page.locator("#raMlConfirm").click(); await expect(page.locator("#raNotice")).toContainText("A base mudou em outra sessão");
  await expect(page.locator("#raMlConfirm")).toBeDisabled();
  await page.locator("#raMlGo").click(); await expect(page.locator("#raMlPreview")).toContainText("Confira antes de gravar"); await ready(page);
  await page.locator("#raMlConfirm").click(); await expect(page.locator("#raMlProgress")).toContainText("Dados da API salvos");
  await expect(page.locator("#raRows > tr")).toHaveCount(2);
});
