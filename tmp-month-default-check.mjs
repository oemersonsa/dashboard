import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const PORT = 37233, HOST = "127.0.0.1";
const dbFile = path.resolve(".data-e2e", `month-default-${Date.now()}.sqlite`);
const env = { ...process.env, PORT: String(PORT), HOST, NODE_ENV: "test", TURSO_DATABASE_URL: pathToFileURL(dbFile).href, TURSO_AUTH_TOKEN: "" };
const server = spawn(process.execPath, ["src/server.js"], { env, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", d => process.stderr.write(d));
for (let i = 0; i < 200; i++) { try { const r = await fetch(`http://${HOST}:${PORT}/api/state`); if (r.status) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
const username = `monthdef_${Date.now()}`, password = "senha-segura-1234";
const reg = await fetch(`http://${HOST}:${PORT}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
const { sessionToken } = await reg.json();
const headers = { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` };
const base = { currency: "BRL", refundsKnown: true, refundedCents: 0, sellerDiscountCents: null, marketplaceCreditCents: null, shippingRevenueCents: null, advertising: false, source: "check.csv", sourceRow: 1, platformKey: "mercado-livre", shopName: "Mercado Livre", status: "paid", statusText: "Entregue", grossCents: 30000, saleFeeCents: 5000, shippingCents: 1000, taxCents: null, taxIncludedInFee: true, items: [{ title: "Vestido", sku: "VST-1", quantity: 1 }] };
const orders = [
  { ...base, id: "DEC001", day: "2026-12-22", dateCreated: "2026-12-22T12:00:00-03:00" },
  { ...base, id: "NOV001", day: "2026-11-20", dateCreated: "2026-11-20T12:00:00-03:00" }
];
await fetch(`http://${HOST}:${PORT}/api/state`, { method: "POST", headers, body: JSON.stringify({ state: { platforms: [{ key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#ffe600" }], currentMonth: "2026-Dezembro", activeTab: "orders", currentScreen: "dashboard", goals: {}, pricing: { productCost: 35, packagingCost: 2 }, db: { "2026-Dezembro": { days: [], returns: {} } } } }) });
const imp = await fetch(`http://${HOST}:${PORT}/api/order-margins/import`, { method: "POST", headers, body: JSON.stringify({ fileName: "check.csv", reportType: "sales", marketplace: "", orders }) });
console.log("import", imp.status);

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage();
page.on("pageerror", e => console.log("PAGEERROR", e.message));
await page.addInitScript(({ username, sessionToken }) => {
  localStorage.setItem("dashboard-vendas-session-v1", JSON.stringify({ username, provider: "local", serverSessionToken: sessionToken, expiresAt: Date.now() + 86400000 }));
  localStorage.setItem("dashboard-vendas-auth-v2", JSON.stringify({ auth: { username, provider: "local" }, currentScreen: "dashboard" }));
  localStorage.setItem("dashboard-vendas-theme-v1", "light");
}, { username, sessionToken });
const outDir = path.resolve("output/monthdef"); fs.mkdirSync(outDir, { recursive: true });
await page.setViewportSize({ width: 1586, height: 1000 });
await page.goto(`http://${HOST}:${PORT}/#/dashboard/orders?month=2026-Dezembro`);
await page.reload();
await page.waitForSelector("#orderMarginRows > tr", { timeout: 15000 });
await page.waitForTimeout(600);
console.log("range value:", await page.locator("#orderMarginRange").inputValue());
console.log("trigger label:", await page.locator("#orderMarginRangePicker").innerText());
console.log("count:", await page.locator("#orderMarginCount").innerText());
console.log("rows:", await page.locator("#orderMarginRows").innerText().then(t => t.replace(/\n/g, " | ").slice(0, 220)));
await page.locator(".orders-toolbar").screenshot({ path: path.join(outDir, "toolbar.png"), animations: "disabled" });
await browser.close();
server.kill();
console.log("done");
