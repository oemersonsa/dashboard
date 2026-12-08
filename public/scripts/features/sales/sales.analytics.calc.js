/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.analytics.calc.js
   Motor único de período + agregação para a análise de vendas.

   Centraliza os cálculos que antes estavam espalhados entre as telas
   de vendas diárias, semanas, tendência e plataformas:
   - intervalo (mês selecionado, últimos N dias ou personalizado);
   - granularidade (diária, semanal, mensal ou automática);
   - série por plataforma e total;
   - comparação com o intervalo anterior de mesmo tamanho.

   Sem DOM e sem Chart.js: apenas dados.
   ═══════════════════════════════════════════════════════════════ */

import { state, parsePeriodKey } from "../../core/state.js";
import { ALL_MONTHS, SHORT } from "../../core/constants.js";

const DAY_MS = 86400000;

export const ANALYTICS_METRICS = {
  gross: { key: "gross", label: "Vendas brutas", money: true },
  net: { key: "net", label: "Após devoluções", money: true },
  orders: { key: "orders", label: "Pedidos", money: false },
  ticket: { key: "ticket", label: "Ticket médio", money: true }
};

export const ANALYTICS_GRANULARITIES = {
  auto: { key: "auto", label: "Automático" },
  day: { key: "day", label: "Diário" },
  week: { key: "week", label: "Semanal" },
  month: { key: "month", label: "Mensal" }
};

const pad = (value) => String(value).padStart(2, "0");
const toAmount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
};
const toCount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
};

/* ═══ Datas ═══ */
export function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + Number(amount || 0));
}

export function isoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateInput(value) {
  if (value instanceof Date) return startOfDay(value);
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/* Diferença em dias de calendário, imune a horário de verão. */
export function daysBetween(from, to) {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY_MS) + 1;
}

export function formatDate(date) {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatShortDate(date) {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

function mondayOf(date) {
  return addDays(date, -((date.getDay() + 6) % 7));
}

function monthLabel(date) {
  return `${SHORT[ALL_MONTHS[date.getMonth()]] || ALL_MONTHS[date.getMonth()]}/${String(date.getFullYear()).slice(-2)}`;
}

/* ═══ Intervalo ═══ */
const YEAR_PRESET = /^year-(\d{4})$/;

/** Preset de ano inteiro, ex.: "year-2025". */
export function isYearPreset(preset) {
  return YEAR_PRESET.test(String(preset || ""));
}

export function yearPresetValue(year) {
  return `year-${year}`;
}

/**
 * Resolve o intervalo selecionado.
 * preset: "month" | "custom" | "year-YYYY" | "7" | "30" | "90" | "180" | "365"
 */
export function rangeForPreset(preset, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const today = startOfDay(now);

  if (isYearPreset(preset)) {
    const year = Number(preset.match(YEAR_PRESET)[1]);
    const from = new Date(year, 0, 1);
    // Ano em andamento: mostra de 1º de janeiro até hoje, como o mês atual.
    const to = year === today.getFullYear() ? today : new Date(year, 11, 31);
    return {
      preset: yearPresetValue(year),
      from,
      to,
      days: daysBetween(from, to),
      label: `${formatDate(from)} — ${formatDate(to)}`
    };
  }

  if (preset === "month" || !preset) {
    const parsed = parsePeriodKey(options.currentMonth || state.currentMonth);
    const monthIndex = ALL_MONTHS.indexOf(parsed.month);
    const from = new Date(parsed.year, monthIndex, 1);
    const lastDay = new Date(parsed.year, monthIndex + 1, 0);
    // Mês em andamento: mostra do dia 1 até hoje, como o restante do painel.
    const isCurrentMonth = parsed.year === today.getFullYear() && monthIndex === today.getMonth();
    const to = isCurrentMonth ? new Date(parsed.year, monthIndex, today.getDate()) : lastDay;
    return {
      preset: "month",
      from,
      to,
      days: daysBetween(from, to),
      label: `${formatDate(from)} — ${formatDate(to)}`
    };
  }

  if (preset === "custom") {
    const from = parseDateInput(options.from) || addDays(today, -29);
    const parsedTo = parseDateInput(options.to) || today;
    const to = parsedTo < from ? from : parsedTo;
    return {
      preset: "custom",
      from,
      to,
      days: daysBetween(from, to),
      label: `${formatDate(from)} — ${formatDate(to)}`
    };
  }

  const days = Math.max(1, Number(preset) || 30);
  const to = today;
  const from = addDays(today, -(days - 1));
  return {
    preset: String(days),
    from,
    to,
    days,
    label: `${formatDate(from)} — ${formatDate(to)}`
  };
}

export function previousRange(range, options = {}) {
  if (options.calendarMonth) {
    const from = new Date(range.from.getFullYear(), range.from.getMonth() - 1, 1);
    const monthEnd = new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate();
    const days = Math.min(range.days, monthEnd);
    const to = new Date(from.getFullYear(), from.getMonth(), days);
    return { from, to, days: daysBetween(from, to) };
  }
  const to = addDays(range.from, -1);
  return { from: addDays(to, -(range.days - 1)), to, days: range.days };
}

/**
 * Mesmo intervalo deslocado um ano para trás, usado na comparação
 * quando o período atual é um ano inteiro.
 */
export function previousYearRange(range) {
  const from = new Date(range.from.getFullYear() - 1, range.from.getMonth(), range.from.getDate());
  const to = new Date(range.to.getFullYear() - 1, range.to.getMonth(), range.to.getDate());
  return { from, to, days: daysBetween(from, to) };
}

/**
 * Intervalo de um mês específico usado como base de comparação.
 * Quando o período atual é um mês em andamento, limita a base à mesma
 * quantidade de dias já transcorridos, para comparar maçã com maçã.
 */
export function rangeForMonth(monthKey, dayLimit = null) {
  const parsed = parsePeriodKey(monthKey);
  const monthIndex = ALL_MONTHS.indexOf(parsed.month);
  const from = new Date(parsed.year, monthIndex, 1);
  const lastDay = new Date(parsed.year, monthIndex + 1, 0).getDate();
  const days = Math.min(Math.max(1, Number(dayLimit) || lastDay), lastDay);
  const to = new Date(parsed.year, monthIndex, days);
  return { from, to, days: daysBetween(from, to) };
}

/* ═══ Granularidade ═══ */
export function resolveGranularity(granularity, days) {
  if (granularity === "day" || granularity === "week" || granularity === "month") return granularity;
  if (days <= 45) return "day";
  if (days <= 180) return "week";
  return "month";
}

function bucketKey(date, granularity) {
  if (granularity === "day") return isoDate(date);
  if (granularity === "week") return `w-${isoDate(mondayOf(date))}`;
  return `m-${date.getFullYear()}-${date.getMonth()}`;
}

/* ═══ Base diária ═══ */
/**
 * Converte state.db em uma lista de dias com vendas, pedidos, reembolsos
 * diários e a parcela proporcional dos ajustes mensais de devolução.
 * A parcela mensal é distribuída pelo valor vendido em cada dia, a mesma
 * regra usada em comparações parciais no restante do app.
 */
export function buildDailyRows(stateData = state) {
  const platforms = stateData.platforms || [];
  const rows = [];

  Object.entries(stateData.db || {}).forEach(([period, monthData]) => {
    const parsed = parsePeriodKey(period);
    const monthIndex = ALL_MONTHS.indexOf(parsed.month);
    if (monthIndex < 0) return;

    const days = Array.isArray(monthData?.days) ? monthData.days : [];
    const monthSales = {};
    platforms.forEach((platform) => {
      monthSales[platform.key] = days.reduce(
        (total, day) => total + toAmount(day?.[platform.key]),
        0
      );
    });
    const monthlyReturns = monthData?.returns || {};

    days.forEach((day) => {
      const [dayNumber, dayMonth] = String(day?.d || "").split("/").map(Number);
      if (!dayNumber || !dayMonth) return;
      const date = new Date(parsed.year, dayMonth - 1, dayNumber);
      if (
        date.getFullYear() !== parsed.year ||
        date.getMonth() !== dayMonth - 1 ||
        date.getDate() !== dayNumber
      ) return;

      const sales = {};
      const orders = {};
      const refunds = {};
      const manual = {};

      platforms.forEach((platform) => {
        const key = platform.key;
        const value = toAmount(day?.[key]);
        sales[key] = value;
        orders[key] = toCount(day?.[`orders_${key}`]);
        refunds[key] = toAmount(day?.[`refunds_${key}`]);
        const totalSales = monthSales[key] || 0;
        const manualTotal = toAmount(monthlyReturns?.[key]);
        manual[key] = totalSales > 0 ? manualTotal * (value / totalSales) : 0;
      });

      rows.push({ date, sales, orders, refunds, manual });
    });
  });

  rows.sort((a, b) => a.date - b.date);
  return rows;
}

/**
 * Melhor dia de vendas brutas de cada plataforma dentro do intervalo.
 * Empates ficam com o primeiro dia encontrado.
 */
export function bestSalesDays(rows = [], from, to, platforms = []) {
  const best = {};
  rows.forEach((row) => {
    if (row.date < from || row.date > to) return;
    platforms.forEach((platform) => {
      const key = platform.key;
      const value = Number(row.sales?.[key] || 0);
      if (value <= 0) return;
      if (!best[key] || value > best[key].value) {
        best[key] = { key, date: row.date, value };
      }
    });
  });
  return best;
}

/* ═══ Agregação ═══ */
function emptyAggregate() {
  return { sales: {}, orders: {}, refunds: {}, manual: {} };
}

function addToAggregate(target, row, platformKey) {
  ["sales", "orders", "refunds", "manual"].forEach((field) => {
    target[field][platformKey] = (target[field][platformKey] || 0) + Number(row?.[field]?.[platformKey] || 0);
  });
}

function sumField(aggregate, field, keys) {
  return keys.reduce((total, key) => total + Number(aggregate?.[field]?.[key] || 0), 0);
}

export function platformMetric(aggregate, metric, platformKey) {
  const gross = Number(aggregate?.sales?.[platformKey] || 0);
  const orders = Number(aggregate?.orders?.[platformKey] || 0);
  const returns = Number(aggregate?.refunds?.[platformKey] || 0) + Number(aggregate?.manual?.[platformKey] || 0);
  if (metric === "gross") return gross;
  if (metric === "net") return gross - returns;
  if (metric === "orders") return orders;
  if (metric === "ticket") return orders > 0 ? gross / orders : null;
  return 0;
}

export function totalMetric(aggregate, metric, keys) {
  if (metric === "ticket") {
    const gross = sumField(aggregate, "sales", keys);
    const orders = sumField(aggregate, "orders", keys);
    return orders > 0 ? gross / orders : null;
  }
  return keys.reduce((total, key) => total + platformMetric(aggregate, metric, key), 0);
}

function createBuckets(from, to, granularity) {
  const buckets = new Map();
  for (let cursor = new Date(from); cursor <= to; cursor = addDays(cursor, 1)) {
    const key = bucketKey(cursor, granularity);
    let bucket = buckets.get(key);
    if (!bucket) {
      const start = granularity === "week" ? mondayOf(cursor) : granularity === "month"
        ? new Date(cursor.getFullYear(), cursor.getMonth(), 1)
        : new Date(cursor);
      bucket = {
        key,
        granularity,
        start: start < from ? new Date(from) : start,
        end: new Date(cursor),
        aggregate: emptyAggregate()
      };
      buckets.set(key, bucket);
    }
    bucket.end = new Date(cursor);
  }
  return [...buckets.values()];
}

function bucketLabel(bucket) {
  if (bucket.granularity === "month") return monthLabel(bucket.start);
  if (bucket.granularity === "week") {
    return `${formatShortDate(bucket.start)}–${formatShortDate(bucket.end)}`;
  }
  return formatShortDate(bucket.start);
}

/**
 * Monta uma série agregada no intervalo pedido.
 */
export function buildSeries(options = {}) {
  const {
    from,
    to,
    granularity = "day",
    metric = "gross",
    platformKey = "all",
    rows = [],
    platforms = []
  } = options;

  const resolved = resolveGranularity(granularity, daysBetween(from, to));
  const buckets = createBuckets(from, to, resolved);
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  const keys = platforms.map((platform) => platform.key);

  rows.forEach((row) => {
    if (row.date < from || row.date > to) return;
    const bucket = byKey.get(bucketKey(row.date, resolved));
    if (!bucket) return;
    keys.forEach((key) => addToAggregate(bucket.aggregate, row, key));
  });

  const selectedKeys = platformKey === "all" ? keys : keys.filter((key) => key === platformKey);

  const formatted = buckets.map((bucket) => {
    const platformValues = {};
    keys.forEach((key) => { platformValues[key] = platformMetric(bucket.aggregate, metric, key); });
    return {
      key: bucket.key,
      label: bucketLabel(bucket),
      start: bucket.start,
      end: bucket.end,
      value: totalMetric(bucket.aggregate, metric, selectedKeys),
      gross: sumField(bucket.aggregate, "sales", selectedKeys),
      returns: sumField(bucket.aggregate, "refunds", selectedKeys) + sumField(bucket.aggregate, "manual", selectedKeys),
      net: sumField(bucket.aggregate, "sales", selectedKeys) - sumField(bucket.aggregate, "refunds", selectedKeys) - sumField(bucket.aggregate, "manual", selectedKeys),
      orders: sumField(bucket.aggregate, "orders", selectedKeys),
      platforms: platformValues
    };
  });

  const rangeAggregate = emptyAggregate();
  rows.forEach((row) => {
    if (row.date < from || row.date > to) return;
    keys.forEach((key) => addToAggregate(rangeAggregate, row, key));
  });

  const activePlatforms = platforms.filter((platform) => {
    const key = platform.key;
    return Number(rangeAggregate.sales?.[key] || 0) > 0
      || Number(rangeAggregate.orders?.[key] || 0) > 0
      || Number(rangeAggregate.refunds?.[key] || 0) > 0
      || Number(rangeAggregate.manual?.[key] || 0) > 0;
  });

  const days = daysBetween(from, to);
  const gross = sumField(rangeAggregate, "sales", selectedKeys);
  const returns = sumField(rangeAggregate, "refunds", selectedKeys) + sumField(rangeAggregate, "manual", selectedKeys);
  const orders = sumField(rangeAggregate, "orders", selectedKeys);
  const byPlatform = {};
  keys.forEach((key) => {
    const platformGross = Number(rangeAggregate.sales?.[key] || 0);
    const platformReturns = Number(rangeAggregate.refunds?.[key] || 0) + Number(rangeAggregate.manual?.[key] || 0);
    const platformOrders = Number(rangeAggregate.orders?.[key] || 0);
    byPlatform[key] = {
      gross: platformGross,
      returns: platformReturns,
      net: platformGross - platformReturns,
      orders: platformOrders,
      ticket: platformOrders > 0 ? platformGross / platformOrders : 0
    };
  });

  return {
    granularity: resolved,
    metric,
    platformKey,
    buckets: formatted,
    labels: formatted.map((bucket) => bucket.label),
    platforms: activePlatforms,
    platformSeries: activePlatforms
      .filter((platform) => selectedKeys.includes(platform.key))
      .map((platform) => ({
        key: platform.key,
        name: platform.name,
        color: platform.color,
        data: formatted.map((bucket) => bucket.platforms[platform.key] ?? null)
      })),
    totals: {
      gross,
      returns,
      net: gross - returns,
      orders,
      ticket: orders > 0 ? gross / orders : 0,
      dailyAverage: days > 0 ? gross / days : 0,
      days,
      byPlatform
    }
  };
}

/**
 * Dados completos da tela: intervalo atual, série atual, série anterior
 * alinhada por posição e totais para comparação.
 */
export function getAnalyticsData(options = {}) {
  const {
    preset = "month",
    currentMonth = state.currentMonth,
    from,
    to,
    granularity = "auto",
    metric = "gross",
    platformKey = "all",
    baselineMonth = "",
    stateData = state,
    now
  } = options;
  const platforms = stateData.platforms || [];
  const range = rangeForPreset(preset, { currentMonth, from, to, now });
  const baseline = baselineMonth && stateData.db?.[baselineMonth]
    ? rangeForMonth(baselineMonth, range.preset === "month" ? range.days : null)
    : null;
  const previous = baseline
    || (isYearPreset(range.preset)
      ? previousYearRange(range)
      : previousRange(range, { calendarMonth: range.preset === "month" }));
  const rows = buildDailyRows(stateData);
  const resolved = resolveGranularity(granularity, range.days);

  const current = buildSeries({ from: range.from, to: range.to, granularity: resolved, metric, platformKey, rows, platforms });
  const previousSeries = buildSeries({ from: previous.from, to: previous.to, granularity: resolved, metric, platformKey, rows, platforms });
  const previousByPosition = current.buckets.map((_, index) => previousSeries.buckets[index]?.value ?? null);
  const hasPreviousData = previousSeries.totals.gross > 0
    || previousSeries.totals.orders > 0
    || previousSeries.totals.returns > 0;

  return {
    range,
    previousRange: previous,
    baselineMonth: baseline ? baselineMonth : "",
    comparisonLabel: baseline ? monthLabel(previous.from) : "Período anterior",
    current,
    previous: previousSeries,
    previousByPosition,
    hasPreviousData,
    bestDays: bestSalesDays(rows, range.from, range.to, platforms)
  };
}

/* Variação percentual; null quando não existe base confiável. */
export function percentChange(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  const currentValue = Number(current);
  const previousValue = Number(previous);
  if (!Number.isFinite(currentValue) || !Number.isFinite(previousValue)) return null;
  if (previousValue === 0) return currentValue === 0 ? 0 : null;
  return ((currentValue - previousValue) / previousValue) * 100;
}
