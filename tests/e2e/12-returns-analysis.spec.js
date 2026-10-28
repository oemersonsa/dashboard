import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { fixtureFiles, fixtureData } from "../fixtures/returns-analysis.js";
const XLSX = require("../../public/vendor/xlsx.full.min.js");
const BASE = "/api/return-analysis";
const panel = "#dashboard-panel-returnsAnalysis";

async function account(page, request) {
  const username = `return_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const registered = await request.post("/api/auth/register", { data: { username, password: "senha-segura-1234" } });
  const { sessionToken } = await registered.json();
  const headers = { Authorization: `Bearer ${sessionToken}` };
  const saved = await request.post("/api/state", { headers, data: { state: {
    platforms: [{ key: "shopee", name: "Shopee", icon: "SH", color: "#ee4d2d" }], db: {}, goals: {}, currentMonth: "2026-Outubro", currentScreen: "dashboard", activeTab: "returnsAnalysis"
  } } }); expect(saved.ok()).toBeTruthy();
  await page.addInitScript(({ username, sessionToken }) => {
    localStorage.setItem("dashboard-vendas-session-v1", JSON.stringify({ username, provider: "local", serverSessionToken: sessionToken, expiresAt: Date.now() + 86400000 }));
    localStorage.setItem("dashboard-vendas-auth-v2", JSON.stringify({ auth: { username, provider: "local" }, currentScreen: "dashboard" }));
  }, { username, sessionToken });
  return headers;
}
function uploads() {
  return fixtureFiles().map(file => {
    const wb = XLSX.utils.book_new();
    for (const sheet of file.sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name);
    const biff = file.name.endsWith(".xls");
    return { name: file.name, mimeType: biff ? "application/vnd.ms-excel" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(XLSX.write(wb, { type: "buffer", bookType: biff ? "biff8" : "xlsx" })) };
  });
}
async function ready(page) { await expect(page.locator(panel)).toHaveAttribute("aria-busy", "false"); }
async function prepare(page, files = uploads()) {
  await page.locator("#raOpenImport").click();
  await page.locator("#raFiles").setInputFiles(files);
  await page.locator("#raPrepare").click();
  await expect(page.locator("#raPreview")).toContainText("Confira antes de gravar");
  await ready(page);
}
async function fullRange(page) { await page.locator("#raTo").fill("2026-10-27"); await page.locator("#raTo").blur(); await ready(page); }

test("devoluções: importa arquivos reais sintéticos em worker, confere, filtra e persiste", async ({ page, request }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1586, height: 1000 });
  const headers = await account(page, request), errors = [], sent = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (req.url().includes(BASE + "/preview")) sent.push(req.postData()); });
  await page.goto("/#/dashboard/returnsAnalysis?month=2026-Outubro");
  await expect(page.locator("#dashboardPageTitle")).toHaveText("Análise de devoluções");
  await ready(page); await expect(page.locator("#raEmpty")).toBeVisible();
  await expect(page.locator(".dashboard-period-controls")).toBeHidden();
  await prepare(page);
  await expect(page.locator("#raPreview")).toContainText("Devolução física finalizada: 2");
  expect(sent.join(" ")).not.toContain("PESSOA_NAO_IMPORTAR");
  expect(sent.join(" ")).not.toContain("123.456.789-00");
  const before = await request.get(BASE + "?from=2026-10-01&to=2026-10-27", { headers });
  expect((await before.json()).total).toBe(0);
  await page.locator("#raConfirm").click();
  await expect(page.locator("#raNotice")).toContainText("Importação salva");
  await fullRange(page);
  await expect(page.locator("#raKpis .ra-kpi:first-child > strong")).toHaveText("2");
  await expect(page.locator("#raKpis")).toContainText("300,00");
  await expect(page.locator("#raRows > tr")).toHaveCount(2);
  await expect(page.locator("#raProducts")).toContainText("5 unidade(s)");
  await page.locator("#raProductMode").selectOption("sku"); await expect(page.locator("#raProducts .ra-rank")).toHaveCount(3);
  await page.locator("#raReasonMode").selectOption("official"); await ready(page);
  await expect(page.locator("#raReasons")).toContainText("Não informado no campo oficial");
  await page.locator("#raReasonMode").selectOption("suggested"); await ready(page);
  await expect(page.locator("#raReasons")).toContainText("Tamanho/caimento + Atraso");
  await expect(page.locator("#raReconciliation")).toContainText("Diferença: R$ 30,00");
  await page.locator("#raView").selectOption("paid"); await ready(page);
  await expect(page.locator("#raReconciliation > tr:first-child td").first()).toHaveText("8");
  await page.locator("#raBasis").selectOption("sale"); await ready(page);
  await expect(page.locator("#raRows > tr")).toHaveCount(1);
  await page.locator("#raBasis").selectOption("completion"); await ready(page);
  await page.getByRole("button", { name: "Conferir devolução R-OLD", exact: true }).click();
  await expect(page.locator("#raDetail")).toContainText("Order.all.previous.xlsx");
  await expect(page.locator("#raDetail")).toContainText("30/09/2026");
  await page.locator("#raSearch").fill("SKU-OLD");
  await expect(page.locator("#raRows > tr")).toHaveCount(1);
  await expect(page.locator("#raRows")).toContainText("R-OLD");
  await page.locator("#raSearch").fill(""); await expect(page.locator("#raRows > tr")).toHaveCount(2);
  await page.locator('[data-ra-category="review"]').click(); await ready(page);
  await expect(page.locator("#raRows")).toContainText("R-REVIEW");
  await page.getByRole("button", { name: "Conferir devolução R-REVIEW", exact: true }).click();
  await expect(page.locator("#raDetail")).toContainText("Não recebi a mercadoria");
  await page.locator("#raCategory").selectOption("completed"); await ready(page);
  await prepare(page); await expect(page.locator("#raPreview tbody tr:nth-child(2)")).toContainText("8");
  await page.locator("#raConfirm").click(); await expect(page.locator("#raNotice")).toContainText("Importação salva"); await fullRange(page);
  await expect(page.locator("#raKpis .ra-kpi:first-child > strong")).toHaveText("2");
  await page.locator("#raImportBox > summary").click();
  await page.locator(panel).screenshot({ path: "output/design/returns-analysis-desktop.png" });
  await page.reload(); await ready(page);
  await expect(page.locator("#raRows > tr")).toHaveCount(2);
  await expect(page.locator("#raEmpty")).toBeHidden();
  await page.locator("#raPlatform").selectOption("shopee"); await ready(page);
  await page.locator("#raShop").selectOption("loja_teste"); await ready(page);
  const baseDownload = page.waitForEvent("download"); await page.locator("#raExportBase").click();
  const backup = JSON.parse(await fs.readFile(await (await baseDownload).path(), "utf8"));
  expect(backup.type).toBe("kanri-returns-analysis"); expect(backup.data.cases).toHaveLength(8);
  const csvDownload = page.waitForEvent("download"); await page.locator("#raExportCsv").click();
  const csv = await fs.readFile(await (await csvDownload).path(), "utf8"); expect(csv).toContain("R-NEW"); expect(csv).not.toContain("R-REVIEW");
  const state = await (await request.get("/api/state", { headers })).json(); expect(state.state.db).toEqual({});
  expect(errors).toEqual([]);
});

test("devoluções: modelo CSV seguro, base JSON, exclusão e layout mobile", async ({ page, request }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await account(page, request);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/#/dashboard/returnsAnalysis?month=2026-Outubro"); await ready(page);
  await page.locator("#mobileBottomNav [data-mobile-nav='more']").click();
  await page.locator('#mobileMore [data-mobile-tab="returnsAnalysis"]').click();
  await expect(page.locator("#mobilePageTitle")).toHaveText("Análise de devoluções");
  await expect(page.locator("#mobilePeriodSelect")).toBeHidden();
  await page.locator("#raOpenImport").click();
  const templateDownload = page.waitForEvent("download"); await page.locator("#raTemplate").click();
  const header = (await fs.readFile(await (await templateDownload).path(), "utf8")).trim();
  const values = ["CSV-1", "P-1", "2026-10-01", "2026-10-05", "2026-10-04", "Aprovada", "Retorno e Reembolso", "Devolução concluída", '=HYPERLINK("x") <img src=x onerror=alert(1)>', "SKU-CSV", "", "", "1", "100,50", "Mudei de ideia", "Ficou grande; contato x@example.test", "", ""];
  const content = header + "\r\n" + values.map(value => `"${value.replace(/"/g, '""')}"`).join(";");
  await page.locator("#raImportShop").fill("Loja CSV");
  await page.locator("#raFiles").setInputFiles({ name: "modelo.csv", mimeType: "text/csv", buffer: Buffer.from(content) });
  await page.locator("#raPrepare").click(); await expect(page.locator("#raPreview")).toContainText("Confira antes de gravar");
  await page.locator("#raConfirm").click(); await expect(page.locator("#raNotice")).toContainText("Importação salva");
  await expect(page.locator("#raRows")).toContainText('=HYPERLINK("x")');
  await expect(page.locator("#raRows img")).toHaveCount(0);
  const csvDownload = page.waitForEvent("download"); await page.locator("#raExportCsv").click();
  const exported = await fs.readFile(await (await csvDownload).path(), "utf8"); expect(exported).toContain("'=HYPERLINK");
  for (const width of [390, 320, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#raImportBox > summary").click();
  await page.screenshot({ path: "output/design/returns-analysis-mobile.png", fullPage: true });
  const baseDownload = page.waitForEvent("download"); await page.locator("#raExportBase").click();
  const backup = await fs.readFile(await (await baseDownload).path(), "utf8"); expect(backup).not.toContain("x@example.test");
  page.once("dialog", dialog => dialog.dismiss()); await page.locator("#raClear").click(); await ready(page); await expect(page.locator("#raRows")).toContainText("CSV-1");
  page.once("dialog", dialog => dialog.accept()); await page.locator("#raClear").click();
  await expect(page.locator("#raNotice")).toContainText("Base da análise excluída"); await expect(page.locator("#raEmpty")).toBeVisible();
  await prepare(page, [{ name: "base.json", mimeType: "application/json", buffer: Buffer.from(backup) }]);
  await page.locator("#raConfirm").click(); await expect(page.locator("#raRows")).toContainText("CSV-1");
  expect(errors).toEqual([]);
});

test("devoluções: prévia obsoleta é rejeitada sem sobrescrever a base", async ({ page, request }) => {
  await account(page, request); await page.goto("/#/dashboard/returnsAnalysis?month=2026-Outubro"); await ready(page);
  await prepare(page);
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-vendas-session-v1")).serverSessionToken);
  const headers = { Authorization: `Bearer ${token}` }, body = { platformKey: "shopee", shopName: "loja_teste", data: fixtureData() };
  body.data.cases[0].status = "Solicitação cancelada";
  const preview = await (await request.post(BASE + "/preview", { headers, data: body })).json();
  expect((await request.post(BASE + "/import", { headers, data: { ...body, fingerprint: preview.fingerprint } })).ok()).toBeTruthy();
  await page.locator("#raConfirm").click();
  await expect(page.locator("#raNotice")).toContainText("A base mudou em outra sessão");
  await expect(page.locator("#raConfirm")).toBeDisabled();
  const result = await (await request.get(BASE + "?from=2026-10-01&to=2026-10-27", { headers })).json();
  expect(result.groups.completed.cases).toBe(1);
});
