import { describe, it, expect, beforeEach } from "vitest";
import {
  addDays,
  bestSalesDays,
  buildDailyRows,
  daysBetween,
  formatDate,
  getAnalyticsData,
  isYearPreset,
  isoDate,
  parseDateInput,
  percentChange,
  rangeForMonth,
  rangeForPreset,
  resolveGranularity,
  yearPresetValue
} from "../../public/scripts/features/sales/sales.analytics.calc.js";
import { state } from "../../public/scripts/core/state.js";

const NOW = new Date(2026, 11, 31);
const analytics = (options = {}) => getAnalyticsData({ now: NOW, ...options });

function seed() {
  state.platforms = [
    { key: "ml", name: "Mercado Livre", icon: "ML", color: "#ffe500", iconText: "#000" },
    { key: "sh", name: "Shopee", icon: "SH", color: "#ff5722", iconText: "#fff" }
  ];
  state.db = {
    "2026-Janeiro": {
      days: [
        { d: "01/01", ml: 100, sh: 50, orders_ml: 2, orders_sh: 1, refunds_ml: 10 },
        { d: "02/01", ml: 200, sh: 0, orders_ml: 4, orders_sh: 0 }
      ],
      returns: { ml: 30, sh: 0 }
    },
    "2026-Fevereiro": {
      days: [
        { d: "01/02", ml: 300, sh: 100, orders_ml: 5, orders_sh: 2 }
      ],
      returns: { ml: 0, sh: 0 }
    }
  };
  state.currentMonth = "2026-Janeiro";
}

describe("sales.analytics.calc.js", () => {
  beforeEach(seed);

  describe("datas", () => {
    it("soma dias sem perder o dia do calendário", () => {
      expect(isoDate(addDays(new Date(2026, 0, 31), 1))).toBe("2026-02-01");
      expect(isoDate(addDays(new Date(2026, 0, 1), -1))).toBe("2025-12-31");
    });

    it("conta dias inclusivos", () => {
      expect(daysBetween(new Date(2026, 0, 1), new Date(2026, 0, 31))).toBe(31);
      expect(daysBetween(new Date(2026, 0, 1), new Date(2026, 0, 1))).toBe(1);
    });

    it("interpreta e formata datas", () => {
      const date = parseDateInput("2026-03-05");
      expect(date.getFullYear()).toBe(2026);
      expect(date.getMonth()).toBe(2);
      expect(date.getDate()).toBe(5);
      expect(parseDateInput("05/03/2026")).toBeNull();
      expect(formatDate(date)).toBe("05/03/2026");
    });
  });

  describe("rangeForPreset", () => {
    it("usa o mês selecionado inteiro", () => {
      const range = rangeForPreset("month", { currentMonth: "2026-Fevereiro", now: NOW });
      expect(isoDate(range.from)).toBe("2026-02-01");
      expect(isoDate(range.to)).toBe("2026-02-28");
      expect(range.days).toBe(28);
    });

    it("limita o mês em andamento até hoje", () => {
      const range = rangeForPreset("month", { currentMonth: "2026-Fevereiro", now: new Date(2026, 1, 10) });
      expect(isoDate(range.from)).toBe("2026-02-01");
      expect(isoDate(range.to)).toBe("2026-02-10");
      expect(range.days).toBe(10);
    });

    it("resolve últimos N dias até hoje", () => {
      const now = new Date(2026, 4, 20);
      const range = rangeForPreset("30", { now });
      expect(isoDate(range.from)).toBe("2026-04-21");
      expect(isoDate(range.to)).toBe("2026-05-20");
      expect(range.days).toBe(30);
    });

    it("aceita intervalo personalizado e corrige fim anterior ao início", () => {
      const range = rangeForPreset("custom", { from: "2026-01-10", to: "2026-01-01" });
      expect(isoDate(range.from)).toBe("2026-01-10");
      expect(isoDate(range.to)).toBe("2026-01-10");
      expect(range.days).toBe(1);
    });

    it("mantém o período customizado quando as datas faltam", () => {
      const range = rangeForPreset("custom", { now: new Date(2026, 4, 20) });
      expect(range.days).toBe(30);
      expect(range.preset).toBe("custom");
    });

    it("usa o ano inteiro e limita o ano em andamento até hoje", () => {
      const full = rangeForPreset("year-2025", { now: NOW });
      expect(isoDate(full.from)).toBe("2025-01-01");
      expect(isoDate(full.to)).toBe("2025-12-31");
      expect(full.days).toBe(365);
      expect(full.preset).toBe("year-2025");

      const leap = rangeForPreset("year-2024", { now: NOW });
      expect(leap.days).toBe(366);
      expect(isoDate(leap.to)).toBe("2024-12-31");

      const current = rangeForPreset("year-2026", { now: new Date(2026, 4, 20) });
      expect(isoDate(current.from)).toBe("2026-01-01");
      expect(isoDate(current.to)).toBe("2026-05-20");
      expect(current.days).toBe(140);
    });

    it("identifica presets de ano", () => {
      expect(isYearPreset("year-2026")).toBe(true);
      expect(isYearPreset("2026")).toBe(false);
      expect(isYearPreset("month")).toBe(false);
      expect(yearPresetValue(2026)).toBe("year-2026");
    });
  });

  describe("resolveGranularity", () => {
    it("escolhe automaticamente conforme o tamanho", () => {
      expect(resolveGranularity("auto", 30)).toBe("day");
      expect(resolveGranularity("auto", 90)).toBe("week");
      expect(resolveGranularity("auto", 365)).toBe("month");
    });

    it("respeita a escolha explícita", () => {
      expect(resolveGranularity("week", 5)).toBe("week");
      expect(resolveGranularity("month", 5)).toBe("month");
    });
  });

  describe("buildDailyRows", () => {
    it("distribui devoluções mensais proporcionalmente às vendas do dia", () => {
      const rows = buildDailyRows(state);
      expect(rows.length).toBe(3);
      const jan1 = rows.find((row) => isoDate(row.date) === "2026-01-01");
      const jan2 = rows.find((row) => isoDate(row.date) === "2026-01-02");
      expect(jan1.manual.ml).toBeCloseTo(10);
      expect(jan2.manual.ml).toBeCloseTo(20);
      expect(jan1.refunds.ml).toBe(10);
    });

    it("encontra o melhor dia de cada plataforma no intervalo", () => {
      const rows = buildDailyRows(state);
      const best = bestSalesDays(
        rows,
        new Date(2026, 0, 1),
        new Date(2026, 0, 31),
        state.platforms
      );
      expect(isoDate(best.ml.date)).toBe("2026-01-02");
      expect(best.ml.value).toBe(200);
      expect(isoDate(best.sh.date)).toBe("2026-01-01");
      expect(best.sh.value).toBe(50);
    });
  });

  describe("getAnalyticsData", () => {
    it("calcula totais do mês e buckets diários", () => {
      const data = analytics({ preset: "month", currentMonth: "2026-Janeiro", granularity: "day" });
      expect(data.current.buckets.length).toBe(31);
      expect(data.current.totals.gross).toBe(350);
      expect(data.current.totals.returns).toBe(40);
      expect(data.current.totals.net).toBe(310);
      expect(data.current.totals.orders).toBe(7);
      expect(data.current.totals.ticket).toBeCloseTo(50);
      expect(data.current.buckets[0].value).toBe(150);
      expect(data.current.buckets[1].value).toBe(200);
    });

    it("compara com o período anterior de mesmo tamanho", () => {
      const data = analytics({ preset: "month", currentMonth: "2026-Fevereiro", granularity: "day" });
      expect(isoDate(data.previousRange.from)).toBe("2026-01-01");
      expect(isoDate(data.previousRange.to)).toBe("2026-01-28");
      expect(data.previous.totals.gross).toBe(350);
      expect(data.hasPreviousData).toBe(true);
      expect(data.previousByPosition.length).toBe(data.current.buckets.length);
    });

    it("agrupa por semana e por mês", () => {
      const week = analytics({ preset: "month", currentMonth: "2026-Janeiro", granularity: "week" });
      expect(week.current.buckets.length).toBe(5);
      expect(week.current.granularity).toBe("week");

      const month = analytics({
        preset: "custom",
        from: "2026-01-01",
        to: "2026-02-01",
        granularity: "month"
      });
      expect(month.current.buckets.length).toBe(2);
      expect(month.current.buckets[0].label).toContain("Jan");
      expect(month.current.buckets[1].label).toContain("Fev");
    });

    it("filtra uma plataforma e calcula série por plataforma", () => {
      const data = analytics({ preset: "month", currentMonth: "2026-Janeiro", platformKey: "ml" });
      expect(data.current.totals.gross).toBe(300);
      expect(data.current.platformSeries.length).toBe(1);
      expect(data.current.platformSeries[0].key).toBe("ml");
      expect(data.current.totals.byPlatform.ml.gross).toBe(300);
    });

    it("suporta métricas de pedidos e ticket por plataforma", () => {
      const orders = analytics({ preset: "month", currentMonth: "2026-Janeiro", metric: "orders" });
      expect(orders.current.totals.orders).toBe(7);
      expect(orders.current.buckets[0].value).toBe(3);

      const ticket = analytics({ preset: "month", currentMonth: "2026-Janeiro", metric: "ticket" });
      expect(ticket.current.totals.ticket).toBeCloseTo(50);
      expect(ticket.current.buckets[0].value).toBeCloseTo(50);
    });

    it("não inventa comparação quando não há período anterior", () => {
      const data = analytics({ preset: "month", currentMonth: "2026-Janeiro", granularity: "day" });
      expect(data.previous.totals.gross).toBe(0);
      expect(data.hasPreviousData).toBe(false);
      expect(data.previousByPosition.every((value) => value === 0 || value === null)).toBe(true);
    });

    it("aceita um mês específico como base de comparação", () => {
      const data = analytics({
        preset: "month",
        currentMonth: "2026-Fevereiro",
        baselineMonth: "2026-Janeiro",
        granularity: "day"
      });
      expect(data.baselineMonth).toBe("2026-Janeiro");
      expect(data.comparisonLabel).toContain("Jan");
      expect(data.previous.totals.gross).toBe(350);
      expect(data.hasPreviousData).toBe(true);
    });

    it("limita a base ao mesmo número de dias do mês em andamento", () => {
      const range = rangeForMonth("2026-Janeiro", 10);
      expect(isoDate(range.from)).toBe("2026-01-01");
      expect(isoDate(range.to)).toBe("2026-01-10");
      expect(range.days).toBe(10);
    });

    it("soma todos os dias do ano e compara com o mesmo ano anterior", () => {
      state.db["2025-Janeiro"] = {
        days: [{ d: "01/01", ml: 40, orders_ml: 1 }],
        returns: {}
      };
      const data = analytics({ preset: "year-2026", currentMonth: "2026-Janeiro" });
      expect(isoDate(data.range.from)).toBe("2026-01-01");
      expect(isoDate(data.range.to)).toBe("2026-12-31");
      expect(data.current.buckets.length).toBe(12);
      expect(data.current.totals.gross).toBe(750);
      expect(isoDate(data.previousRange.from)).toBe("2025-01-01");
      expect(isoDate(data.previousRange.to)).toBe("2025-12-31");
      expect(data.previous.totals.gross).toBe(40);
      expect(data.hasPreviousData).toBe(true);
    });
  });

  describe("percentChange", () => {
    it("evita divisão por zero", () => {
      expect(percentChange(100, 0)).toBeNull();
      expect(percentChange(0, 0)).toBe(0);
      expect(percentChange(150, 100)).toBe(50);
      expect(percentChange(80, 100)).toBe(-20);
      expect(percentChange(null, 100)).toBeNull();
    });
  });
});
