import { test, expect } from "@playwright/test";

const USER = { username: "violet_themes", password: "senha-segura-1234" };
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

test("temas violeta: seleção isolada, persistente e folha própria", async ({ page }) => {
  await createAccount(page);

  const html = page.locator("html");
  const body = page.locator("body");

  await page.click('[data-screen-nav="account"]');
  await page.click('[data-skin-choice="violet-clean"]');
  await expect(html).toHaveAttribute("data-theme", "violet-clean");
  await expect(body).toHaveClass(/light-theme/);
  await expect(page.locator('[data-skin-choice="violet-clean"]')).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate((key) => localStorage.getItem(key), SKIN_KEY)).toBe("violet-clean");
  expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--accent").trim()))
    .toBe("#7c3aed");
  expect(await page.evaluate(() => document.getElementById("violetStylesheet").disabled)).toBe(false);
  expect(await page.evaluate(() => document.getElementById("liquidGlassStylesheet").disabled)).toBe(true);

  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await expect(html).toHaveAttribute("data-theme", "violet-clean");
  await expect(body).toHaveClass(/light-theme/);

  await page.click('[data-screen-nav="account"]');
  await page.click('[data-skin-choice="violet-dark"]');
  await expect(html).toHaveAttribute("data-theme", "violet-dark");
  await expect(body).toHaveClass(/dark-theme/);
  expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--accent").trim()))
    .toBe("#8b5cf6");

  await page.reload();
  await page.waitForFunction(() => window.dashboard && typeof window.dashboard.renderScreen === "function");
  await expect(html).toHaveAttribute("data-theme", "violet-dark");
  await expect(body).toHaveClass(/dark-theme/);

  // Voltar ao padrão desliga as duas folhas de tema opcional.
  await page.click('[data-screen-nav="account"]');
  await page.click('[data-skin-choice="default"]');
  expect(await page.evaluate(() => document.documentElement.hasAttribute("data-theme"))).toBe(false);
  expect(await page.evaluate(() => document.getElementById("violetStylesheet").disabled)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("dashboard-vendas-theme-skin-v1"))).toBe("default");
});
