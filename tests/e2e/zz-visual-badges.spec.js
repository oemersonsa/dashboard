import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "test-results", "visual-badges");
fs.mkdirSync(OUT, { recursive: true });

test("visual: badges de melhor dia e cores do ícone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await page.click("#authModeCreateButton");
  await page.fill("#authUsername", `badges_${Date.now()}`);
  await page.fill("#authPassword", "senha-segura-1234");
  await page.click("#authSubmitButton");
  await page.waitForFunction(() => !document.getElementById("setupScreen").hidden);
  for (const p of [{ name: "Mercado Livre", short: "ML" }, { name: "Shopee", short: "SH" }]) {
    await page.fill("#platformName", p.name);
    await page.fill("#platformShort", p.short);
    await page.click("#addPlatformConfigButton");
  }
  await page.click("#finishSetupButton");
  await page.waitForFunction(() => !document.getElementById("hubScreen").hidden);

  await page.evaluate(async () => {
    const app = window.dashboard;
    await app.ensureHistory();
    const names = [
      ["mercado-livre", "Mercado Livre"],
      ["shopee", "Shopee"],
      ["shein", "Shein"],
      ["magalu", "Magalu"],
      ["nuvem-shop", "Nuvem Shop"],
      ["tiktok", "TikTok"],
      ["kwai", "Kwai"],
      ["amazon", "Amazon"]
    ];
    app.state.platforms = names.map(([key, name], index) => ({
      key, name, color: "#378ADD", icon: name.slice(0, 2).toUpperCase(), archived: false, order: index
    }));
    const days = [];
    for (let day = 1; day <= 30; day++) {
      const entry = { d: `${String(day).padStart(2, "0")}/11` };
      const returns = {};
      names.forEach(([key], index) => {
        const spike = day === 3 + index * 3 ? 9000 : 0;
        entry[key] = 700 + ((day * 173 + index * 311) % 1800) + spike;
        entry[`orders_${key}`] = 4 + ((day + index) % 9);
        returns[key] = 20 + ((day + index) % 30);
      });
      days.push(entry);
    }
    app.state.db = { "2026-Novembro": { days, returns: Object.fromEntries(names.map(([key]) => [key, 120])) } };
    app.state.periods = Object.keys(app.state.db);
    app.state.currentMonth = "2026-Novembro";
    app.state.activeTab = "analytics";
    app.setActiveScreen("dashboard");
    app.renderScreen();
  });

  const panel = page.locator("#dashboard-panel-analytics");
  await expect(panel.locator("#analyticsChart")).toBeVisible();
  await page.waitForTimeout(500);
  await panel.screenshot({ path: `${OUT}/analytics-1440.png` });
  const info = await page.evaluate(() => ({
    topBadges: document.querySelectorAll("#analyticsShare .sales-analytics-top-badge").length,
    dayBadges: document.querySelectorAll("#analyticsBreakdownTable .sales-analytics-best-day-badge").length,
    tableTop: document.querySelectorAll("#analyticsPlatformTable .sales-analytics-top-badge").length,
    tableBest: document.querySelectorAll("#analyticsPlatformTable .sales-analytics-best-day").length,
    colors: [...document.querySelectorAll("#analyticsShare .marketplace-track i")].map((el) => el.style.background)
  }));
  console.log("INFO", JSON.stringify(info));
  expect(info.topBadges).toBe(1);
  expect(info.tableTop).toBe(1);
  expect(info.tableBest).toBe(8);
  expect(info.dayBadges).toBe(8);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.locator("#dashboard-panel-analytics").screenshot({ path: `${OUT}/analytics-390.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
