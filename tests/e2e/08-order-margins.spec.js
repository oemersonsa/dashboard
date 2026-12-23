import { test, expect } from "@playwright/test";

const BASE = "/api/order-margins";
const headersFor = sessionToken => ({ Authorization: `Bearer ${sessionToken}` });

async function account(page, request) {
  const username = `margin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const registered = await request.post("/api/auth/register", { data: { username, password: "senha-segura-1234" } });
  const { sessionToken } = await registered.json();
  const headers = headersFor(sessionToken);
  const saved = await request.post("/api/state", { headers, data: {
    state: { platforms: [{ key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#ffff00" }], db: {}, goals: {},
      currentMonth: "2026-Outubro", currentScreen: "dashboard", activeTab: "orders" }
  } });
  expect(saved.ok()).toBeTruthy();
  await page.addInitScript(({ username, sessionToken }) => {
    localStorage.setItem("dashboard-vendas-session-v1", JSON.stringify({ username, provider: "local", serverSessionToken: sessionToken, expiresAt: Date.now() + 86400000 }));
    localStorage.setItem("dashboard-vendas-auth-v2", JSON.stringify({ auth: { username, provider: "local" }, currentScreen: "dashboard" }));
  }, { username, sessionToken });
  return headers;
}

// A exportação de vendas do Mercado Livre é lida no navegador pelo worker.
function salesCsv() {
  return [
    "N.º de venda,Data de venda,Estado,Unidades,Receita por produtos (BRL),Preço unitário de venda do anúncio (BRL),Cancelamentos e reembolsos (BRL),Título do anúncio,SKU,Tarifa (BRL),Frete (BRL)",
    '111,03/10/2026 12:00,Entregue,2,100.00,50.00,,Vestido Longo Festa Elegante Tomara Que Caia Fenda Madrinha Versátil <script>alert(1)</script>,SKU-A,15.00,5.00',
    "222,04/10/2026 12:00,Entregue,1,80.00,80.00,,Pedido com prejuízo,SKU-B,,",
    "333,05/10/2026 12:00,Cancelada pelo comprador,1,50.00,50.00,-50.00,Cancelado,SKU-C,,"
  ].join("\n");
}

test("importa a planilha de vendas e calcula a margem de cada pedido", async ({ page, request }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1586, height: 1000 });
  const headers = await account(page, request), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/#/dashboard/orders?month=2026-Outubro");
  await expect(page.locator("#dashboardPageTitle")).toHaveText("Vendas");
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(1);
  await expect(page.locator("#orderMarginRows")).toContainText("Nenhum pedido encontrado");
  await page.locator("#orderMarginRange").selectOption("custom");
  await page.locator("#orderMarginFrom").fill("2026-10-01");
  await page.locator("#orderMarginTo").fill("2026-10-31");
  await page.locator("#orderMarginFile").setInputFiles({ name: "vendas.csv", mimeType: "text/csv", buffer: Buffer.from(salesCsv()) });
  await page.locator("#orderMarginPreviewConfirm").click();
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(3, { timeout: 20000 });
  await expect(page.locator("#orderMarginNotice")).toContainText("Planilha importada");
  await expect(page.locator("#orderMarginRows")).toContainText("Aguardando apuração");
  await expect(page.locator("#orderMarginRows")).toContainText("Cancelado");
  await expect(page.locator("#orderMarginRows script")).toHaveCount(0);
  expect((await (await request.get(`${BASE}?from=2026-10-01&to=2026-10-31`, { headers })).json()).total).toBe(3);

  for (const width of [1586, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await page.locator("#orderMarginRows tr", { hasText: "SKU-A" }).evaluate(row => {
      const product = row.querySelector(".order-products");
      const range = document.createRange(); range.selectNodeContents(product);
      const bounds = product.getBoundingClientRect();
      return {
        wraps: range.getClientRects().length > 1,
        contained: [...range.getClientRects()].every(rect => rect.left >= bounds.left && rect.right <= bounds.right),
        pageWidth: document.documentElement.scrollWidth
      };
    });
    expect(layout.wraps).toBe(true);
    expect(layout.contained).toBe(true);
    expect(layout.pageWidth).toBeLessThanOrEqual(width);
  }

  await page.setViewportSize({ width: 1586, height: 1000 });
  await page.getByRole("button", { name: "Analisar pedido 111", exact: true }).click();
  await expect(page.locator("#orderMarginResult")).toHaveText("Aguardando apuração");
  await expect(page.locator("#orderMarginBreakdown")).toContainText("15,00");
  await expect(page.locator("#orderMarginBreakdown")).toContainText("5,00");
  await page.locator("#orderCost-productCostCents").fill("20,00");
  await page.locator("#orderCost-packagingCents").fill("0,00");
  await page.locator("#orderCost-taxCents").fill("6,00");
  await page.locator("#orderCost-otherCents").fill("1,00");
  await page.locator("#orderMarginReviewed").check();
  await page.getByRole("button", { name: "Salvar e calcular margem", exact: true }).click();
  await expect(page.locator("#orderMarginResult")).toContainText("53,00");
  await expect(page.locator("#orderMarginResult")).toContainText("53%");
  await page.locator("#orderCost-productCostCents").fill("21,00");
  await expect(page.locator("#orderMarginReviewed")).not.toBeChecked();
  await expect(page.locator("#orderMarginResult")).toHaveText("Alterações não salvas");
  await page.locator("#orderMarginDiscard").click();
  await expect(page.locator("#orderCost-productCostCents")).toHaveValue("20,00");

  await page.getByRole("button", { name: "Analisar pedido 222", exact: true }).click();
  await page.locator("#orderCost-productCostCents").fill("90,00");
  await page.locator("#orderCost-packagingCents").fill("0,00");
  await page.locator("#orderCost-taxCents").fill("0,00");
  await page.locator("#orderCost-otherCents").fill("0,00");
  await page.locator("#orderCost-feeOverrideCents").fill("0,00");
  await page.locator("#orderCost-shippingOverrideCents").fill("0,00");
  await page.locator("#orderMarginReviewed").check();
  await page.getByRole("button", { name: "Salvar e calcular margem", exact: true }).click();
  await expect(page.locator("#orderMarginResult")).toContainText("-12,5%");

  await page.evaluate(() => document.querySelectorAll(".toast.show").forEach(item => item.classList.remove("show")));
  await page.locator("#dashboard-panel-orders").screenshot({ path: "output/design/order-margins-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.locator("#orderMarginDetail").screenshot({ path: "output/design/order-margins-mobile.png" });
  await page.locator("#orderMarginFilter").selectOption("loss");
  await page.getByRole("button", { name: "Consultar", exact: true }).click();
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(1);
  await expect(page.locator("#orderMarginRows")).toContainText("222");

  await page.reload();
  await expect(page.locator("#dashboardPageTitle")).toHaveText("Vendas");
  await page.locator("#orderMarginRange").selectOption("custom");
  await page.locator("#orderMarginFrom").fill("2026-10-01");
  await page.locator("#orderMarginTo").fill("2026-10-31");
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Analisar pedido 111", exact: true }).click();
  await expect(page.locator("#orderMarginResult")).toContainText("53%");
  await expect(page.locator("#orderCost-taxCents")).toHaveValue("6,00");
  await expect(page.locator("#orderCost-productCostCents")).toHaveValue("20,00");

  await page.once("dialog", dialog => dialog.accept());
  await page.locator("#orderMarginClear").click();
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(1);
  await expect(page.locator("#orderMarginRows")).toContainText("Nenhum pedido encontrado");
  expect(errors).toEqual([]);
});

test("pedido de outra plataforma usa produto cadastrado e custos padrão da plataforma", async ({ page, request }) => {
  test.setTimeout(90000);
  const headers = await account(page, request), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const saved = await request.post("/api/state", { headers, data: {
    state: { platforms: [
      { key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#ffff00" },
      { key: "tiktok", name: "TikTok", icon: "TT", color: "#25f4ee" }
    ], db: {}, goals: {}, currentMonth: "2026-Outubro", currentScreen: "dashboard", activeTab: "orders" }
  } });
  expect(saved.ok()).toBeTruthy();

  const tiktokCsv = [
    "Order ID,Order Status,Quantity,Seller SKU,Product Name,SKU Subtotal After Discount,Order Amount,Order Refund Amount,Shipping Fee After Discount,Taxes,Created Time",
    "123456,Completed,1,TT1,Camiseta,100.00,109.90,0.00,9.90,5.00,10/03/2026 2:09:26 PM"
  ].join("\n");

  await page.goto("/#/dashboard/orders?month=2026-Outubro");
  await expect(page.locator("#dashboardPageTitle")).toHaveText("Vendas");
  await page.locator("#orderMarginRange").selectOption("custom");
  await page.locator("#orderMarginFrom").fill("2026-10-01");
  await page.locator("#orderMarginTo").fill("2026-10-31");
  await page.locator("#orderMarginImportPlatform").selectOption("tiktok");
  await page.locator("#orderMarginFile").setInputFiles({ name: "tiktok.csv", mimeType: "text/csv", buffer: Buffer.from(tiktokCsv) });
  await page.locator("#orderMarginPreviewConfirm").click();
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(1, { timeout: 20000 });
  await expect(page.locator("#orderMarginRows")).toContainText("TikTok");
  await expect(page.locator("#orderMarginRows")).toContainText("100,00");

  // Pedido traz o SKU "TT1"; o cadastro completo "TT1-PTO-M" casa pelo modelo
  await page.locator("#orderProductSku").fill("TT1-PTO-M");
  await page.locator("#orderProductCost").fill("40,00");
  await page.locator("#orderProductPackaging").fill("2,00");
  await page.locator("#orderProductSave").click();
  await expect(page.locator("#orderProductList")).toContainText("TT1-PTO-M");

  await page.locator("#orderMarginProfilePlatform").selectOption("tiktok");
  await page.locator("#orderProfileCommission").fill("6");
  await page.locator("#orderProfileTransaction").fill("6");
  await page.locator("#orderProfileFixedFee").fill("4,00");
  await page.locator("#orderProfileAdsRate").fill("10");
  await page.locator("#orderProfileAffiliateRate").fill("5");
  await page.locator("#orderProfileSave").click();

  await page.getByRole("button", { name: "Analisar pedido 123456", exact: true }).click();
  await expect(page.locator("#orderMarginBreakdown")).toContainText("Publicidade atribuída");
  await expect(page.locator("#orderMarginBreakdown")).toContainText("10,00");
  await expect(page.locator("#orderMarginBreakdown")).toContainText("5,00");
  await page.locator("#orderCost-otherCents").fill("0,00");
  await page.locator("#orderMarginReviewed").check();
  await page.getByRole("button", { name: "Salvar e calcular margem", exact: true }).click();
  await expect(page.locator("#orderMarginResult")).toContainText("12,10");

  await page.reload();
  await expect(page.locator("#orderProductList")).toContainText("TT1-PTO-M");
  await expect(page.locator("#orderProductsToggle")).toContainText("Encolher lista");
  await page.locator("#orderProductsToggle").click();
  await expect(page.locator("#orderProductList")).toBeHidden();
  await expect(page.locator("#orderProductsToggle")).toContainText("Expandir lista");
  await expect(page.locator("#orderProductsToggle")).toHaveAttribute("aria-expanded", "false");
  await page.locator("#orderProductsToggle").click();
  await expect(page.locator("#orderProductList")).toBeVisible();
  await expect(page.locator("#orderProductList")).toContainText("TT1-PTO-M");
  await page.locator("#orderMarginProfilePlatform").selectOption("tiktok");
  await expect(page.locator("#orderProfileAdsRate")).toHaveValue("10,00");
  await expect(page.locator("#orderMarginRows")).toContainText("Apurado");
  expect(errors).toEqual([]);
});

test("erro ao analisar mostra o motivo no painel do pedido", async ({ page, request }) => {
  test.setTimeout(90000);
  const headers = await account(page, request), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/#/dashboard/orders?month=2026-Outubro");
  await page.locator("#orderMarginRange").selectOption("custom");
  await page.locator("#orderMarginFrom").fill("2026-10-01");
  await page.locator("#orderMarginTo").fill("2026-10-31");
  await page.locator("#orderMarginFile").setInputFiles({ name: "vendas.csv", mimeType: "text/csv", buffer: Buffer.from(salesCsv()) });
  await page.locator("#orderMarginPreviewConfirm").click();
  await expect(page.locator("#orderMarginRows > tr")).toHaveCount(3, { timeout: 20000 });

  // O pedido some do servidor antes do clique: o detalhe deve explicar o motivo.
  const cleared = await request.delete(`${BASE}?platform=mercado-livre`, { headers });
  expect(cleared.ok()).toBeTruthy();
  await page.getByRole("button", { name: "Analisar pedido 111", exact: true }).click();
  await expect(page.locator("#orderMarginDetail")).toBeVisible();
  await expect(page.locator("#orderMarginResult")).toContainText("Não foi possível abrir o pedido");
  await expect(page.locator("#orderMarginMissing")).toContainText("não encontrado");

  // Falha de rede ao abrir outro pedido: o motivo é a falta de conexão.
  await page.route("**/api/order-margins/**", route => route.request().method() === "GET" ? route.abort() : route.continue());
  await page.getByRole("button", { name: "Analisar pedido 222", exact: true }).click();
  await expect(page.locator("#orderMarginMissing")).toContainText("Sem conexão com o servidor");
  expect(errors).toEqual([]);
});
