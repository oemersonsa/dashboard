import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const USER = { username: "dash_user", password: "senha-segura-1234" };

async function openBackups(page) {
  await page.locator('[data-screen-nav="account"]').click();
  await page.click("#accountBackupsButton");
}

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(
      () => window.dashboard && typeof window.dashboard.renderScreen === "function"
    );

    await page.click("#authModeCreateButton");
    await page.fill("#authUsername", USER.username + "_" + Date.now());
    await page.fill("#authPassword", USER.password);
    await page.click("#authSubmitButton");

    await page.waitForFunction(() => {
      const s = document.getElementById("setupScreen");
      return s && !s.hidden;
    }, { timeout: 10000 });

    for (const p of [
      { name: "Mercado Livre", short: "ML" },
      { name: "Shopee", short: "SH" }
    ]) {
      await page.fill("#platformName", p.name);
      await page.fill("#platformShort", p.short);
      await page.click("#addPlatformConfigButton");
    }
    await page.click("#finishSetupButton");

    await page.waitForFunction(() => {
      const s = document.getElementById("hubScreen");
      return s && !s.hidden;
    }, { timeout: 10000 });
  });

  test("análise de vendas compara o mês em andamento com o mesmo intervalo anterior", async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 19, 12) });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      app.state.platforms = [{ key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500" }];
      app.state.db = {
        "2026-Outubro": { days: [{ d: "01/10", ml: 1000, orders_ml: 10, refunds_ml: 20 }, { d: "10/10", ml: 2000, orders_ml: 20, refunds_ml: 30 }], returns: {} },
        "2026-Setembro": { days: [{ d: "01/09", ml: 1500, orders_ml: 15, refunds_ml: 25 }, { d: "10/09", ml: 500, orders_ml: 5, refunds_ml: 25 }, { d: "30/09", ml: 8000, orders_ml: 80, refunds_ml: 500 }], returns: {} },
        "2026-Agosto": { days: [{ d: "01/08", ml: 1000, orders_ml: 10 }, { d: "31/08", ml: 4000, orders_ml: 40 }], returns: {} }
      };
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Outubro";
      app.state.activeTab = "analytics";
      app.setActiveScreen("dashboard"); app.renderScreen();
    });
    const panel = page.locator("#dashboard-panel-analytics");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("01/10/2026");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("19/10/2026");
    await expect(panel.locator("#analyticsKpis")).toContainText("3.000,00");
    await expect(panel.locator("#analyticsKpis")).toContainText("50,0%");
    await panel.locator("#analyticsBaseline").selectOption("2026-Agosto");
    await expect(panel.locator("#analyticsKpis")).toContainText("200,0%");
    await expect(panel.locator("#analyticsBreakdownTable")).toContainText("R$ 1.000");
    await expect(panel.locator("#analyticsRange")).toHaveValue("2026-Outubro");
    await panel.locator("#analyticsRange").selectOption("2026-Agosto");
    await expect(panel.locator("#analyticsRange")).toHaveValue("2026-Agosto");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("01/08/2026");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("31/08/2026");
    await expect(panel.locator("#analyticsKpis")).toContainText("5.000,00");
  });

  test("análise de vendas oferece período por ano e soma todos os dias do ano", async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 11, 31, 12) });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      app.state.platforms = [{ key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500" }];
      app.state.db = {
        "2026-Janeiro": { days: [{ d: "01/01", ml: 1000, orders_ml: 10 }], returns: {} },
        "2026-Junho": { days: [{ d: "01/06", ml: 2000, orders_ml: 20 }], returns: {} },
        "2025-Janeiro": { days: [{ d: "01/01", ml: 500, orders_ml: 5 }], returns: {} }
      };
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Janeiro";
      app.state.activeTab = "analytics";
      app.setActiveScreen("dashboard");
      app.renderScreen();
    });
    const panel = page.locator("#dashboard-panel-analytics");
    await expect(panel.locator("#analyticsRangeYears option")).toHaveCount(2);
    await panel.locator("#analyticsRangePicker").click();
    await page.locator(".mp-popover .mp-extra").filter({ hasText: "Ano 2026" }).click();
    await expect(panel.locator("#analyticsRange")).toHaveValue("year-2026");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("01/01/2026");
    await expect(panel.locator("#analyticsPeriodLabel")).toContainText("31/12/2026");
    await expect(panel.locator("#analyticsKpis")).toContainText("3.000,00");
    await expect(panel.locator("#analyticsKpis")).toContainText("500,0%");
    await expect(panel.locator("#analyticsBreakdownTable tbody tr")).toHaveCount(12);
  });

  test("análise de vendas mostra totais por plataforma e aceita mês de comparação", async ({ page }) => {
    await page.setViewportSize({ width: 1586, height: 1000 });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      app.state.platforms = [
        { key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#ffe500" },
        { key: "shopee", name: "Shopee", icon: "SH", color: "#ff5722" },
        { key: "amazon", name: "Amazon", icon: "AM", color: "#131921" },
        { key: "magalu", name: "Magalu", icon: "MA", color: "#0086ff", archived: true }
      ];
      function month(date, sales, returns, orders) {
        const day = { d: date };
        const ret = {};
        app.state.platforms.forEach((p, i) => { day[p.key] = sales[i]; day[`orders_${p.key}`] = orders[i]; ret[p.key] = returns[i]; });
        return { days: [day], returns: ret };
      }
      app.state.db = {
        "2026-Setembro": month("01/09", [62000, 38450, 18000, 10000], [1500, 1000, 450, 300], [700, 500, 180, 100]),
        "2026-Agosto": month("01/08", [50000, 35000, 17000, 8000], [2000, 1200, 400, 400], [580, 440, 160, 70]),
        "2026-Janeiro": { days: [], returns: {} }
      };
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Setembro";
      app.state.activeTab = "analytics";
      app.setActiveScreen("dashboard");
      app.renderScreen();
    });
    const panel = page.locator("#dashboard-panel-analytics");
    await expect(panel.locator("#analyticsKpis")).toContainText("128.450,00");
    await expect(panel.locator("#analyticsKpis")).toContainText("16,8%");
    const grossKpi = panel.locator("#analyticsKpis .analytics-kpi-card").first();
    await grossKpi.hover();
    const grossTooltip = grossKpi.locator(".analytics-kpi-tooltip");
    await expect(grossTooltip).toBeVisible();
    await expect(grossTooltip).toContainText("Comparação com o período anterior");
    await expect(grossTooltip).toContainText("128.450,00");
    await expect(grossTooltip).toContainText("110.000,00");
    await expect(grossTooltip).toContainText("Diferença");
    await expect(grossTooltip).toContainText("+R$ 18.450,00");
    await expect(panel.locator("#analyticsPlatformTable tbody tr")).toHaveCount(4);
    const shareRows = await panel.locator("#analyticsShare .sales-analytics-share-item").evaluateAll((items) =>
      items.map((item) => {
        const name = item.querySelector(".marketplace-data span")?.textContent.trim() || "";
        const text = item.textContent.replace(/\s+/g, " ");
        return { name, occurrences: name ? text.split(name).length - 1 : 0, icons: item.querySelectorAll(".platform-icon").length };
      })
    );
    expect(shareRows.every((row) => row.name && row.occurrences === 1 && row.icons === 1)).toBe(true);
    await expect(panel.locator("#analyticsShare .sales-analytics-top-badge")).toHaveCount(1);
    await expect(panel.locator("#analyticsShare .sales-analytics-share-item").first()).toContainText("Mais vendeu");
    const bestPlatformRow = panel.locator("#analyticsPlatformTable tbody tr").filter({ hasText: "Mercado Livre" });
    await expect(bestPlatformRow.locator(".sales-analytics-top-badge")).toHaveCount(1);
    await expect(bestPlatformRow.locator(".sales-analytics-best-day")).toContainText("01/09");
    await expect(panel.locator("#analyticsBreakdownTable .sales-analytics-best-day-badge")).toHaveCount(4);
    const amazon = panel.locator("#analyticsPlatformTable tbody tr").filter({ hasText: "Amazon" });
    await expect(amazon).toContainText("18.000,00");
    await expect(panel.locator("#analyticsBreakdownTable .sales-analytics-muted-value").first()).toHaveText("—");
    await panel.locator("#analyticsPlatform").selectOption("amazon");
    await expect(panel.locator("#analyticsKpis")).toContainText("18.000,00");
    await expect(panel.locator("#analyticsBreakdownSubtitle")).toContainText("Amazon");
    await expect(panel.locator("#analyticsBreakdownTable .sales-analytics-best-day-badge")).toHaveCount(1);
    await panel.locator("#analyticsBaseline").selectOption("2026-Janeiro");
    await expect(panel.locator("#analyticsKpis")).toContainText("Sem período anterior");
    await expect(page.locator("#toast")).not.toHaveClass(/show/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test("análise de vendas soma todas as plataformas e respeita o filtro", async ({ page }) => {
    await page.setViewportSize({ width: 1586, height: 1000 });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      const amounts = [1268470.10, 415442.84, 352891.75, 25152.20, 16599.75, 12229.08, 7035.93, 355.06];
      const names = ["Mercado Livre", "Shopee", "Shein", "Magalu", "Nuvem Shop", "Mercado Livre (Paraíso)", "TikTok", "Shopee (Paraíso)"];
      app.state.platforms = amounts.map((_, i) => ({ key: `average-${i}`, name: names[i], icon: `P${i}`, color: "#1bd9eb" }));
      app.state.db = {
        "2026-Setembro": { days: [{ d: "01/09", ...Object.fromEntries(amounts.map((value, i) => [`average-${i}`, value])) }], returns: {} },
        "2026-Outubro": { days: [{ d: "01/10", "average-0": 800 }], returns: {} }
      };
      app.state.currentMonth = "2026-Setembro";
      app.state.activeTab = "analytics";
      app.setActiveScreen("dashboard");
      app.renderScreen();
    });
    const panel = page.locator("#dashboard-panel-analytics");
    await expect(panel.locator("#analyticsKpis")).toContainText("2.098.176,71");
    await expect(panel.locator("#analyticsKpis")).toContainText("69.939,22");
    await expect(panel.locator("#analyticsPlatformTable tbody tr")).toHaveCount(8);
    await expect(panel.locator("#analyticsPlatformTable tfoot")).toContainText("2.098.176,71");
    await panel.locator("#analyticsPlatform").selectOption("average-0");
    await expect(panel.locator("#analyticsKpis")).toContainText("1.268.470,10");
    await panel.locator("#analyticsRange").selectOption("custom");
    await panel.locator("#analyticsDateFrom").fill("2026-10-01");
    await panel.locator("#analyticsDateTo").fill("2026-10-31");
    await expect(panel.locator("#analyticsKpis")).toContainText("800,00");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test("análise de vendas alterna o desempenho entre lista e grade", async ({ page }) => {
    await page.setViewportSize({ width: 1586, height: 1000 });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      app.state.platforms = [
        { key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500" },
        { key: "sh", name: "Shopee", icon: "SH", color: "#ff5722" }
      ];
      app.state.db = {
        "2026-Setembro": { days: [{ d: "01/09", ml: 1000, sh: 500, orders_ml: 10, orders_sh: 5 }], returns: {} },
        "2026-Outubro": { days: [{ d: "01/10", ml: 1500, sh: 250, orders_ml: 15, orders_sh: 3 }], returns: {} }
      };
      app.state.currentMonth = "2026-Outubro";
      app.state.activeTab = "analytics";
      app.setActiveScreen("dashboard");
      app.renderScreen();
    });
    const panel = page.locator("#dashboard-panel-analytics");
    await expect(panel.locator("#analyticsPlatformGridWrap")).toBeVisible();
    await expect(panel.locator("#analyticsPlatformTableWrap")).toBeHidden();
    await expect(panel.locator("#analyticsPlatformGrid .sales-analytics-grid-platform")).toHaveCount(2);
    await expect(panel.locator("#analyticsPlatformGrid .sales-analytics-platform-metric")).toHaveCount(6);
    await expect(panel.locator("#analyticsPlatformGrid .sales-analytics-platform-metric-label").first()).toContainText("Vendas");
    await expect(panel.locator("#analyticsPlatformGrid")).toContainText("Mercado Livre");
    await expect(panel.locator("#analyticsPlatformGrid")).toContainText("R$ 1.500,00");
    await expect(panel.locator("#analyticsPlatformGrid")).toContainText("↑ 50,0%");
    await expect(panel.locator("#analyticsPlatformGrid")).toContainText("↓ 50,0%");
    await expect(panel.locator("#analyticsPlatformGrid .sales-analytics-best-day").first()).toContainText("Melhor dia 01/10");
    await panel.locator('#analyticsPlatformGrid [data-analytics-platform="sh"]').click();
    await expect(panel.locator("#analyticsPlatform")).toHaveValue("sh");
    await expect(panel.locator("#analyticsPlatformGrid .sales-analytics-grid-platform.is-selected")).toContainText("Shopee");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await panel.locator('[data-analytics-platform-view="list"]').click();
    await expect(panel.locator("#analyticsPlatformTableWrap")).toBeVisible();
    await expect(panel.locator("#analyticsPlatformGridWrap")).toBeHidden();
  });

  test("navega pelo menu com teclado em uma tela pequena", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("#dashboardSidebar")).toBeHidden();
    const panel = page.locator('[data-mobile-nav="panel"]');
    await panel.focus(); await panel.press("Enter");
    await expect(page.locator("#dashboardScreen")).toBeVisible();
    const more = page.locator('[data-mobile-nav="more"]');
    await more.focus(); await more.press("Enter");
    const tools = page.locator("#mobileMore details").nth(1).locator("summary");
    await tools.focus(); await tools.press("Enter");
    const roas = page.locator('#mobileMore [data-mobile-tab="roas"]');
    await roas.focus(); await roas.press("Enter");
    await expect(page.locator("#dashboard-panel-roas")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  test("navegação hub → dashboard", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await page.waitForFunction(() => !document.getElementById("dashboardScreen").hidden);
    await expect(page.locator("#kpiRow .kpi-card")).toHaveCount(4);
  });

  test("página inicial permite escolher o mês do resumo", async ({ page }) => {
    await page.evaluate(async () => {
      const app = window.dashboard;
      app.state.platforms = [{ key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500" }];
      app.state.db = {
        "2026-Outubro": { days: [{ d: "01/10", ml: 1000, orders_ml: 10 }], returns: {} },
        "2026-Setembro": { days: [{ d: "01/09", ml: 2500, orders_ml: 25 }], returns: {} }
      };
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Outubro";
      await app.saveNow();
      app.setActiveScreen("hub");
      app.renderScreen();
    });
    const hub = page.locator("#hubScreen");
    await expect(hub.locator("#hubPeriodSelectPicker")).toContainText("Outubro 2026");
    await expect(hub.locator(".hub-month-metric").first()).toContainText("R$ 1.000");
    await hub.locator("#hubPeriodSelectPicker").click();
    await page.locator('.mp-popover button[data-mp-month="Setembro"]').click();
    await expect(hub.locator("#hubPeriodSelectPicker")).toContainText("Setembro 2026");
    await expect(hub.locator(".hub-month-metric").first()).toContainText("R$ 2.500");
    expect(await page.evaluate(() => window.dashboard.state.currentMonth)).toBe("2026-Setembro");
  });

  test("lançar venda atualiza KPI", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await page.waitForFunction(() => !document.getElementById("dashboardScreen").hidden);

    await page.click('[data-dashboard-tab="entries"]');
    await page.waitForSelector("#sale_mercado-livre", { timeout: 10000 });

    await page.fill("#sale_mercado-livre", "1000");
    await page.fill("#orders_mercado-livre", "10");
    await page.click("#registerSaleButton");

    await page.click('[data-dashboard-tab="overview"]');
    const kpi = page.locator("#kpiRow .kpi-card--net");
    await expect(kpi).toContainText("1.000", { timeout: 10000 });
  });

  test("a meta cadastrada aparece continuamente na Visão geral", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();

    await page.click('[data-dashboard-tab="projection"]');
    await page.locator("#goalInput").fill("50000");
    await page.locator("#goalInput").press("Enter");

    await page.click('[data-dashboard-tab="overview"]');
    const progress = page.getByRole("progressbar", { name: "Progresso da meta de vendas após devoluções" });
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAttribute("aria-valuenow", "0.0");
    await expect(page.locator("#goalAlertBanner")).toContainText("Realizado");
    await expect(page.locator("#goalAlertBanner")).toContainText("Projeção");
  });

  test("visão geral contextualiza a comparação e resume vendas, devoluções e projeção", async ({ page }) => {
    await page.setViewportSize({ width: 1586, height: 1000 });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      app.state.platforms = [
        { key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500" },
        { key: "sh", name: "Shopee", icon: "SH", color: "#ff5722" }
      ];
      app.state.db = {
        "2026-Novembro": { days: [{ d: "01/11", ml: 1000, sh: 500, orders_ml: 10, orders_sh: 5 }], returns: { ml: 100 } },
        "2026-Dezembro": { days: [{ d: "01/12", ml: 1500, sh: 750, orders_ml: 15, orders_sh: 8 }], returns: {} }
      };
      app.state.periods = ["2026-Novembro", "2026-Dezembro"];
      app.state.currentMonth = "2026-Dezembro";
      app.state.goals = { "2026-Dezembro": { target: 100000 } };
      app.state.activeTab = "overview";
      app.setActiveScreen("dashboard");
      app.renderScreen();
    });

    const kpi = page.locator("#kpiRow");
    await expect(kpi.locator(".kpi-card--net .kpi-change")).toContainText("vs. nov/26");
    await expect(kpi.locator(".kpi-card--volume .kpi-change")).toContainText("vs. nov/26");
    await expect(kpi.locator(".kpi-card--ticket .kpi-change")).toContainText("vs. nov/26");
    await expect(kpi.locator(".kpi-card--returns .kpi-change")).toContainText("✓ Nenhuma no período");
    await expect(kpi.locator(".kpi-card--returns .kpi-change .up")).toHaveCount(1);
    await expect(kpi.locator(".kpi-card--gross")).toHaveCount(0);
    await expect(kpi.locator(".kpi-card--net .kpi-net-badge")).toHaveText("Líquido");
    await expect(kpi.locator(".kpi-card--net .kpi-sparkline")).toHaveCount(1);
    const netFooter = kpi.locator(".kpi-card--net .kpi-net-footer");
    await expect(netFooter).toContainText("Vendas brutas:");
    await expect(netFooter).toContainText("R$ 2.250,00");
    await expect(netFooter.locator(".kpi-net-foot-item")).toHaveCount(1);
    await expect(netFooter).not.toContainText("Devoluções:");
    expect(await kpi.locator(".kpi-card--net").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const goal = page.locator("#goalAlertBanner .goal-projection");
    await expect(goal).toBeVisible();
    await expect(goal).toContainText("Projeção: R$");
    await expect(goal.locator(".goal-projection-label .app-icon")).toHaveCount(1);

    await page.evaluate(() => {
      const app = window.dashboard;
      app.state.db["2025-Dezembro"] = { days: [{ d: "01/12", ml: 800, orders_ml: 8 }], returns: {} };
      app.state.db["2026-Janeiro"] = { days: [{ d: "01/01", ml: 100, orders_ml: 1 }], returns: {} };
      app.state.periods = ["2025-Dezembro", "2026-Janeiro", ...app.state.periods];
      app.state.currentMonth = "2026-Janeiro";
      app.renderAll();
    });
    await expect(kpi.locator(".kpi-card--net .kpi-change")).toContainText("vs. dez/25");
  });

  test("projeção usa histórico por plataforma e mantém devoluções abertas até o dia 9 seguinte", async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 20, 12) });
    await page.setViewportSize({ width: 1586, height: 1000 });
    const original = await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      const month = (number, length, ml, sh, returns) => ({
        days: Array.from({ length }, (_, index) => ({ d: `${String(index + 1).padStart(2, "0")}/${String(number).padStart(2, "0")}`, "mercado-livre": ml, shopee: sh, "orders_mercado-livre": ml / 100, orders_shopee: sh / 100 })),
        returns
      });
      app.state.db = {
        "2026-Agosto": month(8, 31, 1000, 500, { "mercado-livre": 3100, shopee: 775 }),
        "2026-Setembro": month(9, 30, 1000, 500, { "mercado-livre": 3000, shopee: 750 }),
        "2026-Outubro": month(10, 10, 2000, 500, { "mercado-livre": 200, shopee: 50 })
      };
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Outubro";
      app.state.goals = { "2026-Outubro": { target: 60000 } };
      app.state.activeTab = "projection";
      app.setActiveScreen("dashboard");
      await app.saveNow();
      app.renderScreen();
      return app.state.db;
    });
    const panel = page.locator("#dashboard-panel-projection");
    await expect(panel.locator("#projectionMethod")).toContainText("Setembro 2026");
    await expect(panel.locator('[data-projection-platform="mercado-livre"]')).toContainText("09/11/2026 · Em aberto");
    await expect(panel.locator('[data-projection-platform="shopee"]')).toContainText("Devoluções projetadas");
    await expect(panel.locator("#projectionDetailGrid")).toContainText("Reserva restante para os dias 1–9");
    await expect.poll(() => page.evaluate(() => Boolean(window.Chart?.getChart("goalProjectionChart")))).toBe(true);
    const expected = await page.evaluate(async () => {
      const { computeProjection } = await import("/scripts/features/projection/projection.calc.js");
      const { R, RS } = await import("/scripts/core/format.js");
      const p = computeProjection("2026-Outubro", window.dashboard.state);
      const chart = window.Chart.getChart("goalProjectionChart");
      return { net: R(p.projectedNet), returns: RS(p.projectedReturns), chartNet: chart.data.datasets.find(item => item.label === "Projeção até o fechamento").data.at(-1), projectedNet: p.projectedNet, labels: chart.data.labels };
    });
    await expect(panel.locator(".projection-summary-value")).toHaveText(expected.net);
    await expect(panel.locator("#goalProgressArea .goal-progress-stats > div").nth(1)).toContainText(expected.net);
    await expect(panel.locator("#projectionDetailGrid > .projection-card").nth(2)).toContainText(expected.returns);
    expect(expected.chartNet).toBeCloseTo(expected.projectedNet);
    expect(expected.labels).toHaveLength(40);
    expect(expected.labels.at(-1)).toBe("09/11");
    await page.screenshot({ path: "output/design/projection-history-desktop.png", fullPage: true, animations: "disabled" });
    await page.click('.sidebar-item[data-dashboard-tab="overview"]');
    await expect(page.locator("#goalAlertBanner .goal-projection")).toContainText(expected.net);
    await page.click('.sidebar-item[data-dashboard-tab="projection"]');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: "output/design/projection-history-mobile.png", fullPage: true, animations: "disabled" });

    await page.clock.setFixedTime(new Date(2026, 10, 9, 12));
    const open = await page.evaluate(async () => {
      window.dashboard.renderAll();
      const { computeProjection } = await import("/scripts/features/projection/projection.calc.js");
      return computeProjection("2026-Outubro", window.dashboard.state);
    });
    expect(open.projectedGross).toBe(open.totals.gross);
    expect(open.pendingReturns).toBeGreaterThan(0);
    await expect(panel.locator('[data-projection-platform="mercado-livre"]')).toContainText("Em aberto");
    await page.clock.setFixedTime(new Date(2026, 10, 10, 0));
    const closed = await page.evaluate(async () => {
      window.dashboard.renderAll();
      const { computeProjection } = await import("/scripts/features/projection/projection.calc.js");
      const { R } = await import("/scripts/core/format.js");
      const p = computeProjection("2026-Outubro", window.dashboard.state);
      return { pending: p.pendingReturns, net: R(p.totals.net), db: window.dashboard.state.db };
    });
    expect(closed.pending).toBe(0);
    expect(closed.db).toEqual(original);
    await expect(panel.locator(".projection-summary-value")).toHaveText(closed.net);
    await expect(panel.locator('[data-projection-platform="mercado-livre"]')).toContainText("Fechado");
  });

  test("projeção carrega seis meses sob demanda e mantém a mesma estimativa na visão geral após recarregar", async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 20, 12) });
    await page.evaluate(async () => {
      const app = window.dashboard;
      await app.ensureHistory();
      const months = ["Janeiro", "Fevereiro", "Marco", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro"];
      app.state.db = Object.fromEntries(months.map((month, index) => [`2026-${month}`, {
        days: [{ d: `${index === 9 ? "10" : String(new Date(2026, index + 1, 0).getDate())}/${String(index + 1).padStart(2, "0")}`, "mercado-livre": 10000 + index * 1000, "orders_mercado-livre": 100 }],
        returns: { "mercado-livre": 500 + index * 100 }
      }]));
      app.state.periods = Object.keys(app.state.db);
      app.state.currentMonth = "2026-Outubro";
      app.state.activeTab = "overview";
      app.setActiveScreen("dashboard");
      app.renderScreen();
      await app.saveNow();
    });
    await page.reload();
    await expect(page.locator("#dashboardScreen")).toBeVisible();
    expect(await page.evaluate(() => Object.keys(window.dashboard.state.db).length)).toBeLessThan(5);
    await page.click('.sidebar-item[data-dashboard-tab="projection"]');
    await expect(page.locator("#projectionMethod")).toContainText("Abril 2026");
    const months = await page.evaluate(() => Object.keys(window.dashboard.state.db));
    for (const month of ["Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro"]) expect(months).toContain(`2026-${month}`);
    expect(months).not.toContain("2026-Marco");
    await page.locator("#goalInput").fill("60000");
    await page.locator("#goalInput").press("Enter");
    const forecast = await page.locator(".projection-summary-value").textContent();
    await page.click('.sidebar-item[data-dashboard-tab="overview"]');
    await page.evaluate(() => window.dashboard.saveNow());
    await page.reload();
    await expect(page.locator("#goalAlertBanner .goal-projection")).toContainText(forecast);
    await expect.poll(() => page.evaluate(() => Object.keys(window.dashboard.state.db).length)).toBe(7);
  });

  test("alterna a tendência entre 30 dias corridos e o mês selecionado", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();

    const rolling = page.locator('[data-overview-trend-period="rolling30"]');
    const month = page.locator('[data-overview-trend-period="month"]');
    await month.click();
    await expect(month).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#overviewTrendSubtitle")).toContainText("Mês selecionado");

    await rolling.click();
    await expect(rolling).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#overviewTrendSubtitle")).toContainText("30 dias corridos");
  });

  test("abre a análise de vendas e atualiza métrica e agrupamento", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();

    await page.click('[data-dashboard-tab="analytics"]');
    await expect(page.locator("#dashboard-panel-analytics")).toBeVisible();
    await expect(page.locator("#analyticsKpis")).not.toBeEmpty();

    await page.locator("#analyticsMetric").selectOption("net");
    await expect(page.locator("#analyticsMetric")).toHaveValue("net");
    await page.locator("#analyticsGranularity").selectOption("month");
    await expect(page.locator("#analyticsGranularity")).toHaveValue("month");
    const currentPeriod = await page.locator("#analyticsRange").inputValue();
    expect(currentPeriod).toMatch(/^\d{4}-/);
    await page.locator("#analyticsRange").selectOption("90");
    await expect(page.locator("#analyticsRange")).toHaveValue("90");
    await page.locator("#analyticsRange").selectOption(currentPeriod);
    await expect(page.locator("#analyticsRange")).toHaveValue(currentPeriod);
  });

  test("salva devoluções para a plataforma no mês selecionado", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();

    await page.click('[data-dashboard-tab="entries"]');
    await page.click('[data-tab="returns"]');
    await page.locator("#ret_mercado-livre").fill("125.50");
    await page.click('.sidebar-item[data-dashboard-tab="overview"]');
    await page.click('.sidebar-item[data-dashboard-tab="entries"]');
    await expect(page.locator("#ret_mercado-livre")).toHaveValue("125.50");
    await page.click("#saveReturnsButton");

    await expect.poll(() => page.evaluate(() => {
      const month = window.dashboard.state.currentMonth;
      return window.dashboard.state.db[month]?.returns?.["mercado-livre"];
    })).toBe(125.5);
  });

  test("abre relatório com o resumo do período", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();

    await page.click("#reportButton");
    await expect(page.locator("#reportModal")).toHaveClass(/open/);
    await expect(page.locator("#reportTitle")).toContainText("Relatório");
    await expect(page.locator("#reportContent .rkpi")).toHaveCount(4);
  });

  test("exporta um backup JSON", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await expect(page.locator("#dashboardScreen")).toBeVisible();
    await openBackups(page);
    const downloadPromise = page.waitForEvent("download");
    await page.click("#sidebarExportBackupButton");
    const download = await downloadPromise;
    await expect(download.suggestedFilename()).toMatch(/dashboard-vendas-backup-.*\.json/);
    const payload = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(payload.sessionUser).toBeUndefined();
    expect(payload.state.auth).toBeUndefined();
    expect(JSON.stringify(payload)).not.toContain("serverSessionToken");
  });

  test("preserva a edição após falha de salvamento e recarregamento", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await page.evaluate(() => window.dashboard.saveNow());
    await page.route("**/api/state", async route => {
      if (["POST", "PATCH"].includes(route.request().method())) await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"offline"}' });
      else await route.continue();
    });
    await page.evaluate(() => {
      window.dashboard.state.goals[window.dashboard.state.currentMonth] = { target: 54321 };
      window.dashboard.saveState();
    });
    await page.waitForTimeout(400);
    await page.reload();
    await expect.poll(() => page.evaluate(() => window.dashboard.state.goals[window.dashboard.state.currentMonth]?.target)).toBe(54321);
    await page.unroute("**/api/state");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(async () => {
      const { apiRequest } = await import("/scripts/core/api.js");
      const remote = await apiRequest("/api/state");
      return remote.state.goals[window.dashboard.state.currentMonth]?.target;
    })).toBe(54321);
  });

  test("recupera rascunho antigo já salvo sem mostrar conflito", async ({ page }) => {
    await page.evaluate(() => window.dashboard.saveNow());
    await page.evaluate(async () => {
      const { apiRequest, loadSession } = await import("/scripts/core/api.js");
      const remote = (await apiRequest("/api/state")).state;
      const draft = { state: { ...remote, activeTab: "entries" }, version: "versao-antiga", savedAt: Date.now() };
      localStorage.setItem(`dashboard-pending-v1:${loadSession().username}:sessao-antiga`, JSON.stringify(draft));
    });
    await page.reload();
    await expect(page.locator("#hubScreen")).toBeVisible();
    await expect(page.locator("#syncConflictModal")).not.toHaveClass(/open/);
    expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("dashboard-pending-v1:")))).toBe(false);
    expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("dashboard-recovery-v1:")))).toBe(true);
  });

  test("detecta conflito entre duas abas sem sobrescrever a meta", async ({ page, context }) => {
    await page.click('[data-nav="dashboard"]');
    await page.evaluate(() => window.dashboard.saveNow());
    const second = await context.newPage();
    await second.goto("/");
    await second.waitForFunction(() => window.dashboard && window.dashboard.state.platforms.length === 2);
    await page.evaluate(async () => {
      window.dashboard.state.goals[window.dashboard.state.currentMonth] = { target: 11111 };
      await window.dashboard.saveNow();
    });
    await second.evaluate(async () => {
      window.dashboard.state.goals[window.dashboard.state.currentMonth] = { target: 22222 };
      await window.dashboard.saveNow();
    });
    await expect(second.locator("#syncConflictModal")).toHaveClass(/open/);
    const remoteTarget = await page.evaluate(async () => {
      const { apiRequest } = await import("/scripts/core/api.js");
      const remote = await apiRequest("/api/state");
      return remote.state.goals[window.dashboard.state.currentMonth].target;
    });
    expect(remoteTarget).toBe(11111);
    await second.route("**/api/state", route => route.abort());
    await second.click("#syncLoadRemoteButton");
    await expect(second.locator("#syncConflictModal")).toHaveClass(/open/);
    expect(await second.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("dashboard-pending-v1:")))).toBe(true);
    await second.unroute("**/api/state");
    await second.click("#syncLoadRemoteButton");
    await expect.poll(() => second.evaluate(() => window.dashboard.state.goals[window.dashboard.state.currentMonth].target)).toBe(11111);
    await second.close();
  });

  test("rejeita backup inválido sem alterar as vendas", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    const before = await page.evaluate(() => JSON.stringify(window.dashboard.state.db));
    await openBackups(page);
    await page.click("#sidebarImportBackupButton");
    await page.locator("#backupFileInputModal").setInputFiles({ name: "invalido.json", mimeType: "application/json", buffer: Buffer.from('{"state":{"platforms":[],"db":{}}}') });
    await expect(page.locator("#backupPreviewModal")).not.toHaveClass(/open/);
    expect(await page.evaluate(() => JSON.stringify(window.dashboard.state.db))).toBe(before);
  });

  for (const mode of ["merge", "replace"]) {
    test(`importa backup no modo ${mode} preservando a sessão`, async ({ page }) => {
      await page.click('[data-nav="dashboard"]');
      const username = await page.evaluate(() => window.dashboard.state.auth.username);
      await openBackups(page);
      await page.click("#sidebarImportBackupButton");
      await page.locator(`[data-import-mode="${mode}"]`).click();
      await page.locator("#backupFileInputModal").setInputFiles({
        name: "backup.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ state: {
          platforms: [{ key: "importada", name: "Importada", icon: "IM", color: "#123456" }],
          currentMonth: "2026-Outubro",
          db: { "2026-Outubro": { days: [{ d: "03/10", importada: 450, orders_importada: 3 }], returns: { importada: 25 } } },
          goals: { "2026-Outubro": { target: 10000 } }
        } }))
      });
      await expect(page.locator("#backupPreviewModal")).toHaveClass(/open/);
      await page.click("#applyBackupImportButton");
      await expect.poll(() => page.evaluate(() => window.dashboard.state.db["2026-Outubro"]?.days.find(d => d.d === "03/10")?.importada)).toBe(450);
      const snapshot = await page.evaluate(() => ({
        username: window.dashboard.state.auth.username,
        keys: window.dashboard.state.platforms.map(p => p.key),
        goal: window.dashboard.state.goals["2026-Outubro"].target
      }));
      expect(snapshot.username).toBe(username);
      expect(snapshot.goal).toBe(10000);
      expect(snapshot.keys).toEqual(mode === "replace" ? ["importada"] : ["mercado-livre", "shopee", "importada"]);
    });
  }

  test("salva o perfil da conta e mantém o nome após recarregar", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await page.click("#dashboardUserMenuButton");
    await page.click("#openAccountSettingsButton");
    await expect(page.locator("#accountScreen")).toBeVisible();
    await page.locator("#accountDisplayNameInput").fill("Vendedora Teste");
    const saved = page.waitForResponse(r => r.url().endsWith("/api/auth/profile") && r.request().method() === "PATCH");
    await page.click("#accountSaveProfileButton");
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(page.locator("#accountDisplayNameInput")).toHaveValue("Vendedora Teste");
  });

  test("navegar não grava o histórico e bibliotecas carregam conforme a necessidade", async ({ page }) => {
    expect(await page.evaluate(() => Boolean(window.Chart || window.html2canvas || window.XLSX))).toBe(false);
    await page.evaluate(() => window.dashboard.saveNow());
    const writes = [];
    page.on("request", request => { if (request.url().includes("/api/state") && ["POST", "PATCH"].includes(request.method())) writes.push(request); });
    await page.click('#hubScreen [data-dashboard-tab-target="entries"]');
    await expect(page.locator("#dashboard-panel-entries")).toBeVisible();
    await page.click('.sidebar-item[data-dashboard-tab="calculator"]');
    await expect(page.locator("#pricingProductCost")).toBeVisible();
    await page.click('.sidebar-item[data-dashboard-tab="overview"]');
    await expect.poll(() => page.evaluate(() => Boolean(window.Chart))).toBe(true);
    await page.waitForTimeout(650);
    expect(writes).toHaveLength(0);
    expect(await page.evaluate(() => Boolean(window.html2canvas))).toBe(false);
    await page.goBack();
    await expect(page.locator("#dashboard-panel-calculator")).toBeVisible();
  });

  test("confere valores brasileiros, adiciona, substitui e desfaz sem apagar campos vazios", async ({ page }) => {
    await page.click('#hubScreen [data-dashboard-tab-target="entries"]');
    await page.fill("#sale_mercado-livre", "1.234,56");
    await page.fill("#sale_shopee", "100,00");
    await expect(page.locator("#saleEntryPreview")).toContainText("1.234,56");
    await page.click("#registerSaleButton");
    const amount = () => page.evaluate(() => window.dashboard.state.db[window.dashboard.state.currentMonth].days[0]["mercado-livre"]);
    await expect.poll(amount).toBe(1234.56);
    await page.fill("#sale_mercado-livre", "100"); await page.click("#registerSaleButton");
    await expect.poll(amount).toBe(1334.56);
    await page.selectOption("#saleEntryMode", "replace");
    await page.fill("#sale_mercado-livre", "50,00"); await page.click("#registerSaleButton");
    await expect.poll(amount).toBe(50);
    expect(await page.evaluate(() => window.dashboard.state.db[window.dashboard.state.currentMonth].days[0].shopee)).toBe(100);
    await page.click("#undoSaleButton"); await expect.poll(amount).toBe(1334.56);
    await page.fill("#sale_mercado-livre", "12,34,56");
    await expect(page.locator("#saleEntryError")).toBeVisible();
    await page.click("#registerSaleButton"); await expect.poll(amount).toBe(1334.56);
    await page.fill("#sale_mercado-livre", "77,50");
    await page.click('.sidebar-item[data-dashboard-tab="calculator"]');
    await page.click('.sidebar-item[data-dashboard-tab="entries"]');
    await expect(page.locator("#sale_mercado-livre")).toHaveValue("77,50");
    await page.evaluate(() => window.dashboard.saveNow()); await page.reload();
    await expect(page.locator("#sale_mercado-livre")).toHaveValue("77,50");
    await expect.poll(amount).toBe(1334.56);
    await page.screenshot({ path: "test-results/entries-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/entries-mobile.png", fullPage: true });
  });

  test("modal mantém o foco e edição por teclado respeita Enter e Escape", async ({ page }) => {
    await page.click('#hubScreen [data-dashboard-tab-target="entries"]');
    await page.fill("#sale_mercado-livre", "100"); await page.click("#registerSaleButton");
    await page.click('.sidebar-item[data-dashboard-tab="analytics"]');
    await page.click("#analyticsEditDays");
    const cell = page.locator('#dailyDetailsTable [data-platform-key="mercado-livre"]').first();
    await cell.fill("1.234,56"); await cell.press("Enter");
    await expect.poll(() => page.evaluate(() => window.dashboard.state.db[window.dashboard.state.currentMonth].days[0]["mercado-livre"])).toBe(1234.56);
    await cell.fill("999"); await cell.press("Escape");
    await expect(cell).toHaveValue("1.234,56");
    await expect(page.locator("#dailyDetailsModal")).toHaveClass(/open/);
    const buttons = page.locator('#dailyDetailsModal button');
    await buttons.last().focus(); await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.getElementById("dailyDetailsModal").contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator("#dailyDetailsModal")).not.toHaveClass(/open/);
    await expect(page.locator("#analyticsEditDays")).toBeFocused();
  });

  test("importa CSV em segundo plano com prévia e valores corretos", async ({ page }) => {
    await page.click('#hubScreen [data-open-sales-import]');
    await expect(page.locator("#salesSheetImportModal")).toHaveClass(/open/);
    await page.locator("#salesSheetFileInput").setInputFiles({ name: "vendas.csv", mimeType: "text/csv", buffer: Buffer.from("Data;Mercado Livre vendas;Mercado Livre pedidos\n01/10/2026;1234,56;2\n02/10/2026;50,00;1", "utf8") });
    await expect(page.locator("#salesImportPreviewButton")).toBeVisible();
    await page.locator("#salesImportPeriod").selectOption("2026-Outubro");
    await page.click("#salesImportPreviewButton");
    await expect(page.locator("#salesSheetPreview")).toContainText("2 dias encontrados");
    expect(await page.evaluate(() => Boolean(window.XLSX))).toBe(false);
    await page.click("#salesSheetImportButton");
    await expect.poll(() => page.evaluate(() => window.dashboard.state.db["2026-Outubro"]?.days.find(day => day.d === "01/10")?.["mercado-livre"])).toBe(1234.56);
  });

  test("importação do Mercado Livre alimenta vendas, pedidos e devoluções", async ({ page, request }) => {
    test.setTimeout(60000);
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-vendas-session-v1"))?.serverSessionToken);
    const headers = { Authorization: `Bearer ${token}` };
    await page.click('#hubScreen [data-open-sales-import]');
    await expect(page.locator("#salesSheetImportModal")).toHaveClass(/open/);
    await page.locator("#salesSheetFileInput").setInputFiles({ name: "vendas-ml.csv", mimeType: "text/csv", buffer: Buffer.from([
      "N.º de venda,Data de venda,Estado,Unidades,Receita por produtos (BRL),Preço unitário de venda do anúncio (BRL),Cancelamentos e reembolsos (BRL),Título do anúncio,SKU",
      "111,03 de outubro de 2026 12:00,Entregue,2,100.00,50.00,,Vestido,SKU-A",
      "222,04 de outubro de 2026 12:00,Devolvido,1,80.00,80.00,-80.00,Blusa,SKU-B",
      "333,05 de outubro de 2026 12:00,Cancelada pelo comprador,1,50.00,50.00,-50.00,Calça,SKU-C"
    ].join("\n"), "utf8") });
    await expect(page.locator("#salesImportPeriod")).toHaveValue("2026-Outubro");
    await expect(page.locator("#salesSheetPreview")).toContainText("3 pedido(s) em Vendas");
    await expect(page.locator("#salesSheetPreview")).toContainText("2 ocorrência(s)");
    await page.click("#salesSheetImportButton");
    await expect.poll(() => page.evaluate(() => window.dashboard.state.db["2026-Outubro"]?.days.find(day => day.d === "03/10")?.["mercado-livre"])).toBe(100);
    await expect.poll(async () => {
      const response = await request.get("/api/order-margins?from=2026-10-01&to=2026-10-31", { headers });
      return (await response.json()).total;
    }).toBe(3);
    await expect.poll(async () => {
      const response = await request.get("/api/return-analysis?from=2026-10-01&to=2026-10-31&basis=sale", { headers });
      return response.ok() ? (await response.json()).total : -1;
    }).toBe(2);
    const returns = await (await request.get("/api/return-analysis?from=2026-10-01&to=2026-10-31&basis=sale", { headers })).json();
    expect(returns.scopes.map(scope => scope.shopName)).toContain("Mercado Livre (planilha de vendas)");
    expect(returns.groups.cancelled.cases).toBe(1);
    expect(returns.groups.review.cases).toBe(1);
  });

  test("importação da TikTok pelo hub também alimenta Pedidos e margens", async ({ page, request }) => {
    test.setTimeout(60000);
    await page.evaluate(async () => {
      const app = window.dashboard;
      if (!app.state.platforms.some(platform => platform.key === "tiktok")) {
        app.state.platforms.push({ key: "tiktok", name: "TikTok", icon: "TT", color: "#25f4ee" });
      }
      await app.saveNow();
    });
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem("dashboard-vendas-session-v1"))?.serverSessionToken);
    const headers = { Authorization: `Bearer ${token}` };
    await page.click('#hubScreen [data-open-sales-import]');
    await expect(page.locator("#salesSheetImportModal")).toHaveClass(/open/);
    await page.locator("#salesSheetFileInput").setInputFiles({ name: "tiktok.csv", mimeType: "text/csv", buffer: Buffer.from([
      "Order ID,Order Status,Quantity,Seller SKU,Product Name,SKU Subtotal After Discount,Order Amount,Order Refund Amount,Shipping Fee After Discount,Taxes,Created Time",
      "123456,Completed,1,TT1,Camiseta,100.00,109.90,0.00,9.90,5.00,10/03/2026 2:09:26 PM"
    ].join("\n"), "utf8") });
    await expect(page.locator("#salesImportPeriod")).toHaveValue("2026-Outubro");
    await expect(page.locator("#salesSheetPreview")).toContainText("1 pedido(s) em Vendas");
    await page.click("#salesSheetImportButton");
    await expect.poll(async () => {
      const response = await request.get("/api/order-margins?from=2026-10-01&to=2026-10-31&platform=tiktok", { headers });
      return response.ok() ? (await response.json()).total : -1;
    }).toBe(1);
    const orders = await (await request.get("/api/order-margins?from=2026-10-01&to=2026-10-31&platform=tiktok", { headers })).json();
    expect(orders.records[0].order).toMatchObject({ id: "123456", platformKey: "tiktok", grossCents: 10000, shippingCents: 990, taxCents: 500 });
  });

  test("carrega outro mês sob demanda e mantém o backup completo", async ({ page }) => {
    await page.evaluate(async () => {
      const names = ["Janeiro", "Fevereiro", "Marco", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
      window.dashboard.state.db = Object.fromEntries(names.map((month, index) => [`2026-${month}`, { days: [{ d: `01/${String(index + 1).padStart(2, "0")}`, "mercado-livre": 100 + index, "orders_mercado-livre": 1 }], returns: {} }]));
      window.dashboard.state.currentMonth = "2026-Dezembro";
      window.dashboard.setActiveScreen("dashboard"); window.dashboard.renderScreen();
      await window.dashboard.saveNow();
    });
    await page.reload();
    expect(await page.evaluate(() => Object.keys(window.dashboard.state.db).length)).toBeLessThan(5);
    await page.selectOption("#dashboardPeriodSelect", "2026-Janeiro");
    await expect.poll(() => page.evaluate(() => window.dashboard.state.currentMonth)).toBe("2026-Janeiro");
    await expect(page.locator("#kpiRow .kpi-card--net")).toContainText("100");
    await openBackups(page);
    const download = page.waitForEvent("download"); await page.click("#sidebarExportBackupButton");
    const file = await download; const payload = JSON.parse(await readFile(await file.path(), "utf8"));
    expect(Object.keys(payload.state.db)).toHaveLength(12);
    expect(payload.state.db["2026-Dezembro"].days[0]["mercado-livre"]).toBe(111);
  });

  test("criar novo mês", async ({ page }) => {
    await page.click('[data-nav="dashboard"]');
    await page.waitForFunction(() => !document.getElementById("dashboardScreen").hidden);

    await page.click("#periodPickerButton");
    await page.waitForSelector("#addMonthModal.open", { timeout: 10000 });
    await page.waitForSelector('[data-picker-month="Janeiro"]', { timeout: 10000 });

    await page.fill("#periodYearInput", "2027");
    await page.click('[data-picker-month="Janeiro"]');
    await page.click("#confirmAddMonthButton");

    await expect(page.locator("#dashboardPeriodSelect")).toHaveValue("2027-Janeiro");
    await page.evaluate(() => window.dashboard.saveNow());
    await page.reload();
    await expect(page.locator("#dashboardPeriodSelect")).toHaveValue("2027-Janeiro");
  });

  test("exportadores carregam ao exportar e o CSS de produção usa compressão e cache", async ({ page }) => {
    const stylesheet = await page.locator('link[rel="stylesheet"]').first().getAttribute("href");
    if (process.env.KANRI_E2E_PRODUCTION === "1") {
      expect(stylesheet).toMatch(/\/compiled\/app\.[a-f0-9]{12}\.css/);
      const response = await page.request.get(stylesheet, { headers: { "Accept-Encoding": "br" } });
      expect(response.headers()["content-encoding"]).toBe("br");
      expect(response.headers()["cache-control"]).toContain("immutable");
      expect(await response.text()).not.toContain("@import");
      const cached = await page.request.get(stylesheet, { headers: { "Accept-Encoding": "br", "If-None-Match": response.headers().etag } });
      expect(cached.status()).toBe(304);
    }
    await page.click('[data-nav="dashboard"]');
    await page.click("#reportButton");
    await expect(page.locator("#reportModal")).toHaveClass(/open/);
    expect(await page.evaluate(() => Boolean(window.html2canvas || window.XLSX))).toBe(false);
    const png = page.waitForEvent("download"); await page.click("#exportReportButton");
    expect((await png).suggestedFilename()).toMatch(/\.png$/);
    const xlsx = page.waitForEvent("download"); await page.click("#exportReportXlsxButton");
    const excel = await xlsx;
    expect(excel.suggestedFilename()).toMatch(/\.xlsx$/);
    const bytes = await readFile(await excel.path()); expect(bytes.subarray(0, 2).toString()).toBe("PK");
  });
});
