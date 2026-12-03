import { test, expect } from "@playwright/test";

const USER = { username: "liquid_themes", password: "senha-segura-1234" };
const SKIN_KEY = "dashboard-vendas-theme-skin-v1";

async function createAccount(page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await page.click("#authModeCreateButton");
  await page.fill("#authUsername", USER.username + "_" + Date.now());
  await page.fill("#authPassword", USER.password);
  await page.click("#authSubmitButton");
  await page.waitForFunction(() => { const s = document.getElementById("setupScreen"); return s && !s.hidden; });
  await page.fill("#platformName", "Mercado Livre");
  await page.fill("#platformShort", "ML");
  await page.click("#addPlatformConfigButton");
  await page.click("#finishSetupButton");
  await page.waitForFunction(() => { const s = document.getElementById("hubScreen"); return s && !s.hidden; });
}

test("temas liquid glass: seleção isolada e persistente", async ({ page }) => {
  await createAccount(page);

  const html = page.locator("html");
  const body = page.locator("body");
  const summary = page.locator(".hub-month-summary");

  await page.click('[data-screen-nav="account"]');
  await expect(page.locator('[data-skin-choice="default"]')).toHaveAttribute("aria-pressed", "true");

  await page.click('[data-skin-choice="liquid-clean"]');
  await expect(html).toHaveAttribute("data-theme", "liquid-clean");
  await expect(body).toHaveClass(/light-theme/);
  await expect(page.locator('[data-skin-choice="liquid-clean"]')).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate((key) => localStorage.getItem(key), SKIN_KEY)).toBe("liquid-clean");

  await page.click('[data-screen-nav="hub"]');
  await expect(summary).toHaveCSS("backdrop-filter", /blur/);

  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await expect(html).toHaveAttribute("data-theme", "liquid-clean");
  await expect(body).toHaveClass(/light-theme/);

  await page.click('[data-screen-nav="account"]');
  await expect(page.locator('[data-skin-choice="liquid-clean"]')).toHaveAttribute("aria-pressed", "true");
  await page.click('[data-skin-choice="liquid-dark"]');
  await expect(html).toHaveAttribute("data-theme", "liquid-dark");
  await expect(body).toHaveClass(/dark-theme/);
  await expect(page.locator('[data-skin-choice="liquid-dark"]')).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await expect(html).toHaveAttribute("data-theme", "liquid-dark");
  await expect(body).toHaveClass(/dark-theme/);

  await page.click('[data-screen-nav="account"]');
  await page.click('[data-skin-choice="default"]');
  expect(await page.evaluate(() => document.documentElement.hasAttribute("data-theme"))).toBe(false);
  await expect(body).toHaveClass(/dark-theme/);
  await expect(page.locator('[data-skin-choice="default"]')).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate((key) => localStorage.getItem(key), SKIN_KEY)).toBe("default");
});
