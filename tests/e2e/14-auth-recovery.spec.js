import { test, expect } from "@playwright/test";

const PASSWORD = "senha-segura-1234";
const NEW_PASSWORD = "senha-recuperada-5678";

async function createAccount(page) {
  const username = "recovery_" + Date.now();
  await page.click("#authModeCreateButton");
  await page.fill("#authUsername", username);
  await page.fill("#authPassword", PASSWORD);
  await page.click("#authSubmitButton");

  await page.waitForFunction(() => {
    const screen = document.getElementById("setupScreen");
    return screen && !screen.hidden;
  }, { timeout: 10000 });

  await page.fill("#platformName", "Mercado Livre");
  await page.fill("#platformShort", "ML");
  await page.click("#addPlatformConfigButton");
  await page.click("#finishSetupButton");
  await page.waitForFunction(() => {
    const screen = document.getElementById("hubScreen");
    return screen && !screen.hidden;
  }, { timeout: 10000 });

  return username;
}

test.describe("Login e recuperação de senha", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(
      () => window.dashboard && typeof window.dashboard.renderScreen === "function"
    );
  });

  test("mostra e oculta a senha no formulário de login", async ({ page }) => {
    await createAccount(page);
    await page.evaluate(() => window.dashboard.handleLogout());
    await expect(page.locator("#authScreen")).toBeVisible();

    const password = page.locator("#authPassword");
    const toggle = page.locator("#authPasswordToggle");
    await expect(password).toHaveAttribute("type", "password");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    await toggle.click();
    await expect(password).toHaveAttribute("type", "password");
    await expect(toggle).toHaveAttribute("aria-label", "Mostrar senha");
  });

  test("gera código, recupera a senha e entra com a nova senha", async ({ page }) => {
    const username = await createAccount(page);

    await page.evaluate(() => {
      window.dashboard.setActiveScreen("account");
      window.dashboard.renderScreen();
    });
    await expect(page.locator("#accountRecoveryStatus")).toBeVisible();

    await page.click("#accountGenerateRecoveryButton");
    await page.fill("#accountRecoveryPassword", PASSWORD);
    await page.click("#accountConfirmRecoveryButton");
    await expect(page.locator("#accountRecoveryResult")).toBeVisible();
    const recoveryCode = (await page.locator("#accountRecoveryCode").textContent() || "").trim();
    expect(recoveryCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    await page.evaluate(() => window.dashboard.handleLogout());
    await expect(page.locator("#authScreen")).toBeVisible();

    await page.click("#authForgotButton");
    await expect(page.locator("#authRecoveryPanel")).toBeVisible();
    await page.fill("#recoveryUsername", username);
    await page.fill("#recoveryCode", recoveryCode);
    await page.fill("#recoveryPassword", NEW_PASSWORD);
    await page.fill("#recoveryPasswordConfirm", NEW_PASSWORD);
    await page.click("#recoverySubmitButton");

    await expect(page.locator("#authRecoveryDonePanel")).toBeVisible();
    const nextCode = (await page.locator("#recoveryNewCode").textContent() || "").trim();
    expect(nextCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(nextCode).not.toBe(recoveryCode);

    await page.click("#recoveryDoneButton");
    await expect(page.locator("#authNormalPanel")).toBeVisible();
    await expect(page.locator("#authUsername")).toHaveValue(username);

    await page.fill("#authPassword", NEW_PASSWORD);
    await page.click("#authSubmitButton");
    await page.waitForFunction(() => {
      const screen = document.getElementById("hubScreen");
      return screen && !screen.hidden;
    }, { timeout: 10000 });
  });
});
