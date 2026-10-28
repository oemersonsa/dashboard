import { describe, it, expect } from "vitest";
import { computeProjection, getProjectionHistoryPeriods, getReturnClosingDays } from "../../public/scripts/features/projection/projection.calc.js";
import { computeGoalProgress, GOAL_STATUS } from "../../public/scripts/features/goals/goals.calc.js";
import { state } from "../../public/scripts/core/state.js";

const ml = { key: "ml", name: "Mercado Livre" };
const sh = { key: "sh", name: "Shopee" };
const se = { key: "se", name: "Shein" };
const at = (month, day) => ({ now: new Date(2026, month - 1, day, 12) });

function daily(month, days, sales, returns = {}, orders = {}) {
  return {
    days: Array.from({ length: days }, (_, index) => ({
      d: `${String(index + 1).padStart(2, "0")}/${String(month).padStart(2, "0")}`,
      ...sales,
      ...Object.fromEntries(Object.entries(orders).map(([key, value]) => [`orders_${key}`, value]))
    })),
    returns
  };
}

function seed() {
  return {
    platforms: [ml, sh, se],
    db: {
      "2026-Agosto": daily(8, 31, { ml: 1000, sh: 500, se: 200 }, { ml: 3100, sh: 775, se: 124 }, { ml: 10, sh: 5, se: 2 }),
      "2026-Setembro": daily(9, 30, { ml: 1000, sh: 500, se: 200 }, { ml: 3000, sh: 750, se: 120 }, { ml: 10, sh: 5, se: 2 }),
      "2026-Outubro": daily(10, 10, { ml: 2000, sh: 500, se: 200 }, { ml: 200, sh: 50, se: 10 }, { ml: 20, sh: 5, se: 2 })
    }
  };
}

describe("projection.calc.js", () => {
  it("combina o ritmo atual com a média histórica por plataforma para vendas e pedidos", () => {
    const p = computeProjection("2026-Outubro", seed(), at(10, 10));
    const platform = p.platforms[0];
    const pace = 2000 * (10 / 31) + 1000 * (21 / 31);
    expect(platform.projectedGross).toBeCloseTo(20000 + pace * 21);
    expect(platform.projectedOrders).toBeCloseTo(200 + pace / 100 * 21);
    expect(platform.projectedGross).toBeLessThan(2000 * 31);
    expect(platform.projectedGross).toBeGreaterThan(1000 * 31);
    expect(p.projectedGross).toBeCloseTo(p.platforms.reduce((sum, item) => sum + item.projectedGross, 0));
    expect(p.projectedOrders).toBeCloseTo(p.platforms.reduce((sum, item) => sum + item.projectedOrders, 0));
    expect(p.projectedNet).toBeCloseTo(p.projectedGross - p.projectedReturns);
  });

  it("pondera meses recentes e calcula a taxa histórica por volume, sem misturar canais", () => {
    const data = seed();
    data.db["2026-Setembro"] = daily(9, 30, { ml: 2000 }, { ml: 12000 });
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    const platform = p.platforms[0];
    expect(platform.historicalDailyAverage).toBeCloseTo((2000 + 1000 * 0.75) / 1.75);
    expect(platform.historicalReturnRate).toBeCloseTo((12000 + 3100 * 0.75) / (60000 + 31000 * 0.75));
    expect(p.platforms[1].historicalReturnRate).toBeCloseTo(0.05);
  });

  it("seleciona somente os seis períodos anteriores em ordem, inclusive entre anos", () => {
    const periods = ["2026-Outubro", "2026-Setembro", "2026-Agosto", "2026-Julho", "2026-Junho", "2026-Maio", "2026-Abril", "2026-Marco", "2027-Janeiro"];
    expect(getProjectionHistoryPeriods("2026-Outubro", periods)).toEqual(["2026-Abril", "2026-Maio", "2026-Junho", "2026-Julho", "2026-Agosto", "2026-Setembro"]);
    expect(getProjectionHistoryPeriods("2027-Janeiro", ["2026-Dezembro", "2027-Janeiro", "2027-Fevereiro"])).toEqual(["2026-Dezembro"]);
  });

  it("reconhece aliases, nomes personalizados e lojas adicionais do Mercado Livre e Shopee", () => {
    for (const platform of [ml, sh, { key: "mercadolivre" }, { key: "shopee-paraiso" }, { key: "loja-2", name: "Mercado Livre (Paraíso)" }, { key: "loja-3", name: "Shopee (Paraíso)" }]) {
      expect(getReturnClosingDays(platform)).toBe(9);
    }
    expect(getReturnClosingDays(se)).toBe(0);
    expect(getReturnClosingDays({ key: "shopeeexemplo", name: "Outra" })).toBe(0);
  });

  it("não usa devoluções do mês anterior antes de terminar o prazo de fechamento", () => {
    const data = seed();
    const p = computeProjection("2026-Outubro", data, at(10, 9));
    expect(p.platforms[0].salesHistoryMonths).toContain("2026-Setembro");
    expect(p.platforms[0].returnHistoryMonths).toEqual(["2026-Agosto"]);
    expect(p.platforms[2].returnHistoryMonths).toContain("2026-Setembro");
    expect(computeProjection("2026-Outubro", data, at(10, 10)).platforms[0].returnHistoryMonths).toEqual(["2026-Setembro", "2026-Agosto"]);
  });

  it("ignora meses vazios, sem vendas no canal, futuros e o próprio mês no histórico", () => {
    const data = seed();
    data.db["2026-Julho"] = { days: [], returns: { ml: 999999 } };
    data.db["2026-Junho"] = daily(6, 30, { sh: 100 }, { ml: 999999 });
    data.db["2026-Novembro"] = daily(11, 30, { ml: 999999 }, { ml: 999999 });
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    expect(p.platforms[0].salesHistoryMonths).toEqual(["2026-Setembro", "2026-Agosto"]);
    expect(p.platforms[0].historicalReturnRate).toBeCloseTo(0.1);
    const future = computeProjection("2026-Dezembro", data, at(10, 20));
    expect(future.historyMonths).not.toContain("2026-Novembro");
    expect(future.historyMonths).not.toContain("2026-Outubro");
  });

  it("usa dias corridos e registra dias zerados, sem inflar a projeção em lacunas", () => {
    const data = { platforms: [se], db: { "2026-Outubro": { days: [{ d: "01/10", se: 1000 }, { d: "10/10", se: 0 }], returns: {} } } };
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    expect(p.loggedDays).toBe(1);
    expect(p.lastLoggedDay).toBe(10);
    expect(p.projectedGross).toBe(3100);
    expect(p.daysLeft).toBe(21);
  });

  it("preserva valores já registrados e separa a reserva restante para os dias 1 a 9", () => {
    const data = seed();
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    const platform = p.platforms[0];
    const historicalTotal = platform.projectedGross * platform.historicalReturnRate;
    expect(platform.projectedReturns).toBeCloseTo(200 + historicalTotal * (30 / 40));
    expect(platform.pendingReturns).toBeCloseTo(historicalTotal * (30 / 40));
    expect(platform.lateWindowReturns).toBeCloseTo(historicalTotal * (9 / 40));
    expect(platform.closingDate).toBe("2026-11-09");
    expect(p.platforms[2].closingDate).toBe("2026-10-31");
    expect(p.platforms[2].lateWindowReturns).toBe(0);
  });

  it("não cobra a janela duas vezes quando o mês acompanha a taxa e o ritmo históricos", () => {
    const data = { platforms: [ml], db: {
      "2026-Setembro": daily(9, 30, { ml: 1000 }, { ml: 3000 }),
      "2026-Outubro": daily(10, 20, { ml: 1000 }, { ml: 3100 * 20 / 40 })
    } };
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    expect(p.projectedGross).toBe(31000);
    expect(p.projectedReturns).toBeCloseTo(3100);
    expect(p.projectedReturnRate).toBeCloseTo(10);
  });

  it("sem histórico extrapola as devoluções até o dia 9, sem inventar taxa para canais sem dados", () => {
    const data = { platforms: [ml, se], db: { "2026-Outubro": daily(10, 10, { ml: 1000, se: 1000 }, { ml: 100, se: 100 }) } };
    const p = computeProjection("2026-Outubro", data, at(10, 10));
    expect(p.platforms[0].projectedReturns).toBe(400);
    expect(p.platforms[2]).toBeUndefined();
    expect(p.platforms[1].projectedReturns).toBe(310);
    expect(p.historyMonths).toEqual([]);
    data.db["2026-Outubro"].returns = {};
    expect(computeProjection("2026-Outubro", data, at(10, 10)).projectedReturns).toBe(0);
  });

  it("mantém vendas e pedidos fixos após a virada, mas continua estimando devoluções", () => {
    const data = seed();
    const p = computeProjection("2026-Outubro", data, at(11, 1));
    expect(p.projectedGross).toBe(p.totals.gross);
    expect(p.projectedOrders).toBe(p.totals.orders);
    expect(p.daysLeft).toBe(0);
    expect(p.platforms[0].projectedReturns).toBeGreaterThan(p.platforms[0].realizedReturns);
    expect(p.platforms[1].returnsClosed).toBe(false);
    expect(p.platforms[2].projectedReturns).toBe(p.platforms[2].realizedReturns);
    expect(p.chartAnchorDay).toBe(31);
  });

  it("inclui todo o dia 9 e encerra a estimativa somente no dia 10", () => {
    const data = seed();
    const open = computeProjection("2026-Outubro", data, at(11, 9));
    expect(open.platforms[0].returnsClosed).toBe(false);
    expect(open.platforms[0].returnDaysLeft).toBe(1);
    expect(open.pendingReturns).toBeGreaterThan(0);
    expect(open.chartAnchorDay).toBe(39);
    const closed = computeProjection("2026-Outubro", data, at(11, 10));
    expect(closed.platforms.every(item => item.returnsClosed)).toBe(true);
    expect(closed.projectedReturns).toBe(closed.totals.totalRet);
    expect(closed.projectedNet).toBe(closed.totals.net);
    expect(closed.pendingReturns).toBe(0);
    expect(closed.lateWindowReturns).toBe(0);
    expect(closed.chartAnchorDay).toBe(40);
  });

  it("não soma devoluções de novembro automaticamente às vendas de outubro", () => {
    const data = seed();
    const previous = computeProjection("2026-Outubro", data, at(11, 5));
    data.db["2026-Novembro"] = daily(11, 5, { ml: 10000 }, { ml: 99999 });
    expect(computeProjection("2026-Outubro", data, at(11, 5))).toEqual(previous);
    data.db["2026-Outubro"].returns.ml += 100;
    const updated = computeProjection("2026-Outubro", data, at(11, 5));
    expect(updated.projectedReturns).toBeCloseTo(previous.projectedReturns + 100);
  });

  it("soma os reembolsos diários e ajustes mensais uma única vez, também no histórico", () => {
    const data = seed();
    data.db["2026-Outubro"].days[0].refunds_ml = 150;
    data.db["2026-Setembro"].days[0].refunds_ml = 600;
    const platform = computeProjection("2026-Outubro", data, at(10, 20)).platforms[0];
    expect(platform.realizedReturns).toBe(350);
    expect(platform.historicalReturnRate).toBeCloseTo((3600 + 3100 * 0.75) / (30000 + 31000 * 0.75));
    expect(platform.projectedReturns).toBeCloseTo(350 + platform.projectedGross * platform.historicalReturnRate * 30 / 40);
  });

  it("não reduz devoluções já registradas, preserva saldo negativo e não altera o estado", () => {
    const data = seed();
    data.db["2026-Outubro"].returns.ml = 100000;
    const original = JSON.stringify(data);
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    expect(p.projectedReturns).toBeGreaterThanOrEqual(100000);
    expect(p.projectedNet).toBeLessThan(0);
    expect(JSON.stringify(data)).toBe(original);
  });

  it("estima a partir do histórico quando ainda não há lançamentos e mantém zero sem base", () => {
    const data = seed();
    data.db["2026-Outubro"] = { days: [], returns: {} };
    const p = computeProjection("2026-Outubro", data, at(10, 1));
    expect(p.projectedGross).toBeCloseTo(1700 * 31);
    expect(p.projectedReturns).toBeGreaterThan(0);
    expect(p.lastLoggedDay).toBe(0);
    const empty = computeProjection("2026-Outubro", { platforms: [ml], db: {} }, at(10, 1));
    expect(empty.projectedGross).toBe(0);
    expect(empty.projectedNet).toBe(0);
    expect(empty.projectedReturnRate).toBe(0);
  });

  it("considera pedidos sem valor, ignora datas inválidas no corte e não prevê novas vendas em canais arquivados", () => {
    const data = seed();
    data.platforms[0] = { ...ml, archived: true };
    data.db["2026-Outubro"].days = [{ d: "10/10", orders_ml: 2 }, { d: "inválida" }, { d: "32/10" }];
    const p = computeProjection("2026-Outubro", data, at(10, 20));
    expect(p.lastLoggedDay).toBe(10);
    expect(p.platforms[0].projectedGross).toBe(0);
    expect(p.platforms[0].projectedOrders).toBe(2);
    expect(p.platforms[0].realizedReturns).toBe(200);
  });

  it("respeita dezembro/janeiro e fevereiro bissexto", () => {
    const data = { platforms: [ml], db: {
      "2026-Dezembro": daily(12, 31, { ml: 1000 }, { ml: 100 }),
      "2024-Fevereiro": daily(2, 29, { ml: 1000 }, { ml: 100 })
    } };
    const december = computeProjection("2026-Dezembro", data, { now: new Date(2027, 0, 9, 23, 59) });
    expect(december.closingDate).toBe("2027-01-09");
    expect(december.pendingReturns).toBeGreaterThan(0);
    const february = computeProjection("2024-Fevereiro", data, { now: new Date(2024, 1, 29, 12) });
    expect(february.monthDays).toBe(29);
    expect(february.closingDate).toBe("2024-03-09");
    expect(february.projectedReturns).toBeCloseTo(100 * 38 / 29);
  });

  it("usa a mesma projeção nas metas e respeita o estado fornecido, não o estado global", () => {
    const data = seed();
    const original = state.db;
    state.db = {};
    try {
      const p = computeProjection("2026-Outubro", data, at(10, 20));
      const goal = computeGoalProgress("2026-Outubro", 100000, data, at(10, 20));
      expect(goal.projected).toBe(p.projectedNet);
      expect(goal.realized).toBe(p.totals.net);
      expect(goal.daysLeft).toBe(p.daysLeft);
    } finally { state.db = original; }
  });

  it("não sinaliza meta garantida se a reserva prevista fizer o fechamento cair abaixo dela", () => {
    const data = { platforms: [ml], db: { "2026-Outubro": daily(10, 31, { ml: 1000 }, { ml: 1000 }) } };
    const goal = computeGoalProgress("2026-Outubro", 30000, data, at(11, 1));
    expect(goal.realized).toBe(30000);
    expect(goal.projected).toBeLessThan(30000);
    expect(goal.status).toBe(GOAL_STATUS.ATENCAO);
    expect(goal.dailyNeeded).toBe(0);
  });
});
