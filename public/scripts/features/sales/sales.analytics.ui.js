/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.analytics.ui.js — Análise de vendas unificada
   Um único painel para métricas diárias, semanais, mensais e por
   período personalizado:
   - intervalo + granularidade em um só lugar;
   - KPIs com comparação ao período anterior equivalente;
   - gráfico por plataforma com linha de comparação;
   - participação, desempenho por plataforma e detalhamento.
   ═══════════════════════════════════════════════════════════════ */

import { state, getAvailablePeriods, getPeriodLabel, getPeriodYear } from "../../core/state.js";
import { R, RS, escapeHtml, escapeAttribute, varH, hexToRgb } from "../../core/format.js";
import { platformBadge, platformIcon } from "../../ui/icons.js";
import { getPlatformVisualColor, glassBarsPlugin } from "../../ui/charts.js";
import { appIcon } from "../../ui/app-icons.js";
import { openModal } from "../../ui/modal.js";
import { syncMonthPickers } from "../../ui/month-picker.js";
import { renderDailyTable } from "./sales.daily.ui.js";
import {
  ANALYTICS_METRICS,
  ANALYTICS_GRANULARITIES,
  getAnalyticsData,
  formatDate,
  formatShortDate,
  addDays,
  isoDate,
  percentChange,
  yearPresetValue
} from "./sales.analytics.calc.js";

const prefs = {
  preset: "month",
  granularity: "auto",
  metric: "gross",
  platform: "all",
  baseline: "",
  from: "",
  to: "",
  platformView: "grid"
};

let bound = false;
let chart = null;
let breakdownExpanded = true;

function breakdownExpandedKey() { return `analytics-breakdown-expanded:${state.auth?.username || ""}`; }
function loadBreakdownExpanded() {
  try { return localStorage.getItem(breakdownExpandedKey()) !== "0"; } catch { return true; }
}
function setBreakdownExpanded(expanded, { save = true } = {}) {
  breakdownExpanded = expanded;
  const wrap = document.getElementById("analyticsBreakdownWrap");
  if (wrap) wrap.hidden = !expanded;
  const toggle = document.getElementById("analyticsBreakdownToggle");
  if (toggle) {
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "Recolher ▴" : "Expandir ▾";
  }
  if (save) {
    try { localStorage.setItem(breakdownExpandedKey(), expanded ? "1" : "0"); } catch { /* preferência só em memória */ }
  }
}

/* ═══ Formatação ═══ */
const metricLabel = () => ANALYTICS_METRICS[prefs.metric]?.label || "Vendas";
const comparisonText = () => prefs.baseline ? "vs mês comparado" : "vs período anterior";
const formatMetric = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return prefs.metric === "orders"
    ? Math.round(Number(value)).toLocaleString("pt-BR")
    : R(value);
};
const formatPercent = (value) => `${Math.abs(value).toFixed(1).replace(".", ",")}%`;

function changeNote(current, previous, reverse = false) {
  if (!Number.isFinite(Number(previous))) return '<small>Sem período anterior</small>';
  const diff = percentChange(current, previous);
  if (diff === null) return '<small>Sem base de comparação</small>';
  if (diff === 0) return '<small>Sem variação</small>';
  const good = reverse ? diff < 0 : diff > 0;
  const arrow = diff > 0 ? "↑" : "↓";
  return `<small class="${good ? "is-positive" : "is-negative"}">${arrow} ${formatPercent(diff)} ${comparisonText()}</small>`;
}

function granularityLabel(granularity) {
  return ANALYTICS_GRANULARITIES[granularity]?.label || "Automático";
}

/* ═══ Render principal ═══ */
export function renderAnalytics() {
  const root = document.getElementById("dashboard-panel-analytics");
  if (!root) return;

  syncControls(root);

  const data = getAnalyticsData({
    preset: prefs.preset,
    currentMonth: state.currentMonth,
    from: prefs.from,
    to: prefs.to,
    granularity: prefs.granularity,
    metric: prefs.metric,
    platformKey: prefs.platform,
    baselineMonth: prefs.baseline
  });

  // Mantém os campos de data preenchidos com o intervalo efetivamente usado.
  if (prefs.preset === "custom") {
    const fromInput = document.getElementById("analyticsDateFrom");
    const toInput = document.getElementById("analyticsDateTo");
    if (fromInput && !fromInput.value) fromInput.value = isoDate(data.range.from);
    if (toInput && !toInput.value) toInput.value = isoDate(data.range.to);
  }

  const periodLabel = document.getElementById("analyticsPeriodLabel");
  if (periodLabel) {
    periodLabel.textContent = `${data.range.label} · ${granularityLabel(data.current.granularity)}`;
  }

  renderKpis(data);
  renderChart(data);
  renderShare(data);
  renderPlatformTable(data);
  renderBreakdownTable(data);
  renderSubtitle(data);
}

function syncControls(root) {
  const platformSelect = document.getElementById("analyticsPlatform");
  if (platformSelect) {
    const previous = prefs.platform;
    const options = [
      '<option value="all">Todas as plataformas</option>',
      ...(state.platforms || []).map((platform) =>
        `<option value="${escapeAttribute(platform.key)}">${escapeHtml(platform.name)}</option>`
      )
    ].join("");
    if (platformSelect.innerHTML !== options) platformSelect.innerHTML = options;
    platformSelect.value = [...platformSelect.options].some((option) => option.value === previous)
      ? previous
      : "all";
    prefs.platform = platformSelect.value;
  }

  const range = document.getElementById("analyticsRange");
  if (range) {
    const months = getAvailablePeriods();
    const monthsGroup = document.getElementById("analyticsRangeMonths");
    if (monthsGroup) {
      const options = months
        .map((period) => `<option value="${escapeAttribute(period)}">${escapeHtml(getPeriodLabel(period))}</option>`)
        .join("");
      if (monthsGroup.innerHTML !== options) monthsGroup.innerHTML = options;
    }
    const yearsGroup = document.getElementById("analyticsRangeYears");
    if (yearsGroup) {
      const currentYear = new Date().getFullYear();
      const years = [...new Set([
        ...months.map((period) => getPeriodYear(period)).filter((year) => Number.isFinite(year) && year > 1900),
        currentYear
      ])].sort((a, b) => b - a);
      const options = years
        .map((year) => `<option value="${escapeAttribute(yearPresetValue(year))}">Ano ${year}</option>`)
        .join("");
      if (yearsGroup.innerHTML !== options) yearsGroup.innerHTML = options;
    }
    const wanted = prefs.preset === "month" ? state.currentMonth : prefs.preset;
    const values = [...range.options].map((option) => option.value);
    range.value = values.includes(wanted) ? wanted : (months[0] || "30");
  }
  const granularity = document.getElementById("analyticsGranularity");
  if (granularity) granularity.value = prefs.granularity;
  const metric = document.getElementById("analyticsMetric");
  if (metric) metric.value = prefs.metric;

  const baselineSelect = document.getElementById("analyticsBaseline");
  if (baselineSelect) {
    const previous = prefs.baseline;
    const options = [
      '<option value="">Período anterior</option>',
      ...getAvailablePeriods()
        .filter((period) => period !== state.currentMonth)
        .map((period) => `<option value="${escapeAttribute(period)}">${escapeHtml(getPeriodLabel(period))}</option>`)
    ].join("");
    if (baselineSelect.innerHTML !== options) baselineSelect.innerHTML = options;
    baselineSelect.value = [...baselineSelect.options].some((option) => option.value === previous)
      ? previous
      : "";
    prefs.baseline = baselineSelect.value;
    syncMonthPickers();
  }

  const custom = document.getElementById("analyticsCustomDates");
  if (custom) custom.hidden = prefs.preset !== "custom";
  root.dataset.granularity = prefs.granularity;
}

function renderSubtitle(data) {
  const subtitle = document.getElementById("analyticsChartSubtitle");
  if (subtitle) {
    subtitle.textContent = `${metricLabel()} · ${granularityLabel(data.current.granularity).toLowerCase()} · ${data.range.label}`;
  }
  const mixSubtitle = document.getElementById("analyticsMixSubtitle");
  if (mixSubtitle) mixSubtitle.textContent = `Vendas brutas · ${data.range.label}`;
  const selectedName = prefs.platform === "all"
    ? ""
    : (state.platforms || []).find((platform) => platform.key === prefs.platform)?.name || "";
  const breakdown = document.getElementById("analyticsBreakdownSubtitle");
  if (breakdown) {
    const scope = selectedName ? ` · ${selectedName}` : "";
    breakdown.textContent = `${metricLabel()} agrupado por ${granularityLabel(data.current.granularity).toLowerCase()}${scope}.`;
  }
}

/* ═══ KPIs ═══ */
function renderKpis(data) {
  const el = document.getElementById("analyticsKpis");
  if (!el) return;
  const totals = data.current.totals;
  const previous = data.previous.totals;
  const note = (value, before, reverse = false) => data.hasPreviousData
    ? changeNote(value, before, reverse)
    : '<small>Sem período anterior</small>';
  const formatCount = (value) => Number(value || 0).toLocaleString("pt-BR");
  const formatRange = (range) => `${formatDate(range.from)} — ${formatDate(range.to)}`;
  const formatDiff = (card, difference) => {
    if (!Number.isFinite(difference)) return "—";
    const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
    const absolute = card.count ? formatCount(Math.abs(difference)) : R(Math.abs(difference));
    return `${sign}${absolute}`;
  };
  const comparisonTitle = data.baselineMonth
    ? `Comparação com ${getPeriodLabel(data.baselineMonth)}`
    : "Comparação com o período anterior";

  const cards = [
    {
      label: "Vendas brutas", value: R(totals.gross), note: note(totals.gross, previous.gross),
      current: totals.gross, previous: previous.gross, format: R,
      context: "Total vendido antes de devoluções e cancelamentos."
    },
    {
      label: "Após devoluções", value: R(totals.net), note: note(totals.net, previous.net),
      current: totals.net, previous: previous.net, format: R,
      context: "Vendas brutas menos devoluções e cancelamentos. Não desconta taxas ou custos."
    },
    {
      label: "Devoluções", value: R(totals.returns), note: note(totals.returns, previous.returns, true),
      current: totals.returns, previous: previous.returns, format: R,
      context: "Valores importados por dia mais os ajustes manuais do período."
    },
    {
      label: "Pedidos", value: totals.orders.toLocaleString("pt-BR"), note: note(totals.orders, previous.orders),
      current: totals.orders, previous: previous.orders, format: formatCount, count: true,
      context: "Quantidade de pedidos registrados no período."
    },
    {
      label: "Ticket médio", value: R(totals.ticket), note: note(totals.ticket, previous.ticket),
      current: totals.ticket, previous: previous.ticket, format: R,
      context: "Vendas brutas divididas pelo número de pedidos."
    },
    {
      label: "Média diária", value: R(totals.dailyAverage), note: note(totals.dailyAverage, previous.dailyAverage),
      current: totals.dailyAverage, previous: previous.dailyAverage, format: R,
      context: "Vendas brutas divididas pelos dias do período."
    }
  ];

  el.innerHTML = cards.map((card, index) => {
    const id = `analytics-kpi-${index}`;
    const hasPrevious = data.hasPreviousData && Number.isFinite(Number(card.previous));
    const difference = card.current - card.previous;
    return `
    <article class="platform-analytics-kpi analytics-kpi-card" tabindex="0" aria-describedby="${id}">
      <span>${escapeHtml(card.label)}</span>
      <strong>${card.value}</strong>
      ${card.note}
      <div class="kpi-comparison-tooltip analytics-kpi-tooltip" id="${id}" role="tooltip">
        <strong>${escapeHtml(card.label)}</strong>
        <p>${escapeHtml(comparisonTitle)}</p>
        <dl>
          <div><dt>${escapeHtml(formatRange(data.range))}</dt><dd>${escapeHtml(card.format(card.current))}</dd></div>
          ${hasPrevious
            ? `<div><dt>${escapeHtml(formatRange(data.previousRange))}</dt><dd>${escapeHtml(card.format(card.previous))}</dd></div>
               <div class="kpi-comparison-difference"><dt>Diferença</dt><dd>${formatDiff(card, difference)}</dd></div>`
            : `<div><dt>Comparação</dt><dd>Sem período anterior disponível</dd></div>`}
        </dl>
        <p>${escapeHtml(card.context)}</p>
      </div>
    </article>
  `;
  }).join("");

  // Valores altos em uma linha só, com a mesma fonte em todos os cards. Se a fonte
  // uniforme ficar pequena demais, passa para 3 colunas em vez de encolher o texto.
  const fitKpiValues = () => {
    const values = [...el.querySelectorAll(".analytics-kpi-card > strong")];
    if (!values.length || !values[0].clientWidth) return;
    const uniformFontSize = () => {
      values.forEach((valueEl) => { valueEl.style.fontSize = ""; });
      let scale = 1;
      values.forEach((valueEl) => {
        if (valueEl.scrollWidth > valueEl.clientWidth) {
          scale = Math.min(scale, valueEl.clientWidth / valueEl.scrollWidth);
        }
      });
      return Number.parseFloat(getComputedStyle(values[0]).fontSize) * scale;
    };
    el.classList.remove("is-value-compact");
    let fontSize = uniformFontSize();
    if (fontSize < 22 && window.innerWidth > 760) {
      el.classList.add("is-value-compact");
      fontSize = uniformFontSize();
    }
    values.forEach((valueEl) => { valueEl.style.fontSize = `${fontSize}px`; });
  };
  fitKpiValues();
  if (!el.dataset.kpiValueFit) {
    el.dataset.kpiValueFit = "true";
    window.addEventListener("resize", fitKpiValues);
  }

  el.querySelectorAll(".analytics-kpi-card").forEach((card) => {
    const positionTooltip = () => {
      const tooltip = card.querySelector(".analytics-kpi-tooltip");
      if (!tooltip) return;
      const cardRect = card.getBoundingClientRect();
      const tooltipWidth = Math.min(280, window.innerWidth - 32);
      const centered = cardRect.left + (cardRect.width - tooltipWidth) / 2;
      const minLeft = Math.max(12, cardRect.left);
      const maxLeft = window.innerWidth - 12 - tooltipWidth;
      const left = Math.min(Math.max(centered, minLeft), maxLeft);
      tooltip.style.left = `${Math.round(left - cardRect.left)}px`;
      tooltip.style.right = "auto";
    };
    card.addEventListener("mouseenter", positionTooltip);
    card.addEventListener("focusin", positionTooltip);
  });
}

/* ═══ Gráfico ═══ */
function renderChart(data) {
  const canvas = document.getElementById("analyticsChart");
  if (!canvas) return;
  if (typeof Chart === "undefined") return;

  const { current, previousByPosition, hasPreviousData } = data;
  const metric = prefs.metric;
  const money = ANALYTICS_METRICS[metric]?.money !== false;
  const stacked = ["gross", "net", "orders"].includes(metric)
    && prefs.platform === "all"
    && current.platformSeries.length > 1;

  const css = getComputedStyle(document.body);
  const accent = css.getPropertyValue("--accent").trim() || "#e8ff47";
  const muted = css.getPropertyValue("--muted").trim() || "#86868b";
  const grid = css.getPropertyValue("--border").trim() || "rgba(128,128,128,.18)";
  const selectedPlatform = (state.platforms || []).find((platform) => platform.key === prefs.platform);
  const mainColor = selectedPlatform ? getPlatformVisualColor(selectedPlatform) : accent;

  const datasets = [];

  // Gradiente vertical da área: cor da série no topo desvanecendo até a base.
  const withAlpha = (color, alpha) => {
    const rgb = hexToRgb(color) || (() => {
      const match = String(color || "").match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(",").map(Number);
      return parts.length >= 3 ? { r: parts[0], g: parts[1], b: parts[2] } : null;
    })();
    return rgb ? `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})` : color;
  };
  const areaGradient = (color, topAlpha, bottomAlpha) => (context) => {
    const { ctx, chartArea } = context.chart;
    if (!ctx || !chartArea) return withAlpha(color, topAlpha);
    const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
    gradient.addColorStop(0, withAlpha(color, topAlpha));
    gradient.addColorStop(1, withAlpha(color, bottomAlpha));
    return gradient;
  };
  // No modo claro, os preenchimentos ficam mais claros (menos opacidade e
  // cor misturada com branco) para não escurecer o gráfico; a linha segue na
  // cor cheia da série. No escuro, mantém os gradientes fortes.
  const lightMode = !document.body.classList.contains("dark-theme");
  const lightenColor = (color, ratio) => {
    const rgb = hexToRgb(color);
    if (!rgb) return color;
    const mix = (value) => Math.round(value + (255 - value) * ratio);
    const hex = (value) => value.toString(16).padStart(2, "0");
    return `#${hex(mix(rgb.r))}${hex(mix(rgb.g))}${hex(mix(rgb.b))}`;
  };
  const fillColor = (color) => (lightMode ? lightenColor(color, 0.35) : color);

  if (stacked) {
    current.platformSeries.forEach((platform) => {
      const color = getPlatformVisualColor(platform);
      datasets.push({
        type: "line",
        label: platform.name,
        data: platform.data.map((value) => Number(value || 0)),
        borderColor: color,
        borderWidth: 2.5,
        backgroundColor: areaGradient(fillColor(color), lightMode ? 0.4 : 0.65, lightMode ? 0.05 : 0.18),
        fill: true,
        stack: "current",
        tension: 0.35,
        cubicInterpolationMode: "monotone",
        pointRadius: 0,
        pointHoverRadius: 4,
        pointBackgroundColor: color,
        pointBorderColor: color
      });
    });
  } else {
    datasets.push({
      type: "line",
      label: selectedPlatform ? selectedPlatform.name : metricLabel(),
      data: current.buckets.map((bucket) => bucket.value ?? 0),
      borderColor: mainColor,
      borderWidth: 3,
      backgroundColor: areaGradient(fillColor(mainColor), lightMode ? 0.4 : metric === "ticket" ? 0.55 : 0.65, lightMode ? 0.06 : 0.15),
      tension: 0.35,
      cubicInterpolationMode: "monotone",
      pointRadius: metric === "ticket" ? 3 : 0,
      pointHoverRadius: 5,
      pointBackgroundColor: mainColor,
      pointBorderColor: mainColor,
      fill: true,
      stack: "current"
    });
  }

  if (hasPreviousData) {
    datasets.push({
      type: "line",
      label: data.comparisonLabel,
      data: previousByPosition,
      borderColor: muted,
      backgroundColor: areaGradient(fillColor(muted), lightMode ? 0.16 : 0.3, lightMode ? 0 : 0.02),
      borderDash: [4, 4],
      borderWidth: 2.5,
      pointRadius: 2,
      pointHoverRadius: 4,
      pointBackgroundColor: muted,
      pointBorderColor: muted,
      tension: 0.35,
      cubicInterpolationMode: "monotone",
      spanGaps: true,
      fill: true,
      order: -1
    });
  }

  const tickFormat = (value) => {
    const number = Number(value);
    if (!money) return Math.round(number).toLocaleString("pt-BR");
    if (Math.abs(number) >= 1000) return `R$ ${(number / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} K`;
    return `R$ ${number.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
  };

  const config = {
    type: "line",
    plugins: [glassBarsPlugin],
    data: { labels: current.labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: "index", intersect: false },
      layout: { padding: { top: 8, right: 8, left: 0, bottom: 0 } },
      plugins: {
        legend: {
          display: datasets.length > 1,
          position: "bottom",
          labels: { color: muted, usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 36,
            generateLabels: chart => window.Chart.defaults.plugins.legend.labels.generateLabels(chart).map(item => ({ ...item, text: `    ${item.text}` })) }
        },
        tooltip: {
          callbacks: {
            label: (item) => {
              const value = item.raw;
              if (value === null || value === undefined) return "";
              const text = prefs.metric === "orders"
                ? `${Math.round(Number(value)).toLocaleString("pt-BR")} pedidos`
                : R(value);
              return ` ${item.dataset.label}: ${text}`;
            },
            footer: (items) => {
              if (!items.length) return "";
              const index = items[0].dataIndex;
              const bucket = current.buckets[index];
              if (!bucket) return "";
              const lines = [`Total: ${formatMetric(bucket.value)}`];
              const previousBucket = data.previous.buckets[index];
              if (previousBucket && previousBucket.value !== null) {
                const diff = percentChange(bucket.value, previousBucket.value);
                if (diff !== null) {
                  const sign = diff >= 0 ? "+" : "−";
                  lines.push(`${data.comparisonLabel}: ${formatMetric(previousBucket.value)} (${sign}${formatPercent(diff)})`);
                }
              }
              return lines;
            }
          }
        }
      },
      scales: {
        x: {
          stacked,
          grid: { display: false },
          border: { display: false },
          ticks: { color: muted, maxRotation: 0, maxTicksLimit: current.labels.length > 20 ? 10 : 16 }
        },
        y: {
          stacked,
          beginAtZero: true,
          grid: { color: grid },
          border: { display: false },
          ticks: {
            color: muted,
            maxTicksLimit: money ? undefined : 5,
            stepSize: money ? 2000 : undefined,
            callback: tickFormat
          }
        }
      }
    }
  };

  // Chart.js não troca type/escalas por atribuição: recria quando mudam.
  if (chart && (chart.config.type !== config.type || chart.canvas !== canvas || !chart.config.options?.scales?.x?.stacked === !config.options?.scales?.x?.stacked)) {
    chart.destroy();
    chart = null;
  }
  if (chart) {
    chart.data = config.data;
    chart.options = config.options;
    chart.update("none");
  } else {
    chart = new Chart(canvas.getContext("2d"), config);
  }
}

/* ═══ Participação por plataforma ═══ */
function renderShare(data) {
  const el = document.getElementById("analyticsShare");
  if (!el) return;
  const totals = data.current.totals.byPlatform || {};
  const rows = (data.current.platforms || [])
    .map((platform) => ({ platform, value: Number(totals[platform.key]?.gross || 0) }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);

  if (!rows.length) {
    el.innerHTML = '<div class="platform-analytics-empty">Sem vendas registradas neste período.</div>';
    return;
  }

  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const topKey = rows[0]?.platform.key;
  el.innerHTML = `<div class="marketplace-list">${rows.map(({ platform, value }) => {
    const percent = total > 0 ? (value / total) * 100 : 0;
    return `<button type="button" class="marketplace-item sales-analytics-share-item ${prefs.platform === platform.key ? "is-selected" : ""}" data-analytics-platform="${escapeAttribute(platform.key)}">
      ${platformIcon(platform)}
      <div class="marketplace-data">
        <div><div class="sales-analytics-share-name"><span>${escapeHtml(platform.name)}</span>${platform.key === topKey ? `<span class="sales-analytics-top-badge" title="Plataforma que mais vendeu no período">${appIcon("award")}Mais vendeu</span>` : ""}</div><strong>${R(value)}</strong></div>
        <div class="marketplace-track">
          <span><i style="width:${percent.toFixed(1)}%;background:${escapeAttribute(getPlatformVisualColor(platform))}"></i></span>
          <small>${percent.toFixed(1).replace(".", ",")}%</small>
        </div>
      </div>
    </button>`;
  }).join("")}</div>`;
}

/* ═══ Desempenho por plataforma ═══ */
function renderPlatformTable(data) {
  const table = document.getElementById("analyticsPlatformTable");
  if (!table) return;
  const totals = data.current.totals;
  const byPlatform = totals.byPlatform || {};
  const platforms = data.current.platforms || [];
  const sumField = (field) => platforms.reduce((total, platform) => total + Number(byPlatform[platform.key]?.[field] || 0), 0);
  const allGross = sumField("gross");
  const allReturns = sumField("returns");
  const allNet = sumField("net");
  const allOrders = sumField("orders");
  const allTicket = allOrders > 0 ? allGross / allOrders : 0;
  const allDailyAverage = allGross / Math.max(1, totals.days);

  const head = `<thead><tr><th>Plataforma</th><th>Vendas</th><th>Devoluções</th><th>Após devoluções</th><th>Pedidos</th><th>Ticket médio</th><th>Média/dia</th><th>Participação</th></tr></thead>`;
  const topRow = platforms.reduce((best, platform) => {
    const gross = Number(byPlatform[platform.key]?.gross || 0);
    return gross > (best?.gross || 0) ? { key: platform.key, gross } : best;
  }, null);
  const body = platforms.map((platform) => {
    const row = byPlatform[platform.key] || {};
    const share = allGross > 0 ? (Number(row.gross || 0) / allGross) * 100 : 0;
    const best = data.bestDays?.[platform.key];
    const bestTitle = best
      ? `Melhor dia: ${formatShortDate(best.date)} · ${RS(best.value)}`
      : "";
    return `<tr data-analytics-platform="${escapeAttribute(platform.key)}" tabindex="0" aria-label="Filtrar por ${escapeAttribute(platform.name)}">
      <td><div class="sales-analytics-platform-cell">
        <div class="sales-analytics-platform-main">${platformBadge(platform)}${topRow && topRow.key === platform.key && topRow.gross > 0 ? `<span class="sales-analytics-top-badge">${appIcon("award")}Mais vendeu</span>` : ""}</div>
        ${best ? `<span class="sales-analytics-best-day" title="${escapeAttribute(bestTitle)}">${appIcon("award")}Melhor dia ${formatShortDate(best.date)} · ${RS(best.value)}</span>` : ""}
      </div></td>
      <td>${R(row.gross || 0)}</td>
      <td>${Number(row.returns || 0) > 0 ? R(row.returns) : "—"}</td>
      <td>${R(row.net || 0)}</td>
      <td>${Math.round(Number(row.orders || 0)).toLocaleString("pt-BR")}</td>
      <td>${Number(row.orders || 0) > 0 ? R(row.ticket) : "—"}</td>
      <td>${R(Number(row.gross || 0) / Math.max(1, totals.days))}</td>
      <td><span class="platform-share-value">${share.toFixed(1).replace(".", ",")}%</span></td>
    </tr>`;
  }).join("");

  const foot = `<tfoot><tr>
    <th>Total</th>
    <td>${R(allGross)}</td>
    <td>${R(allReturns)}</td>
    <td>${R(allNet)}</td>
    <td>${Math.round(allOrders).toLocaleString("pt-BR")}</td>
    <td>${allOrders > 0 ? R(allTicket) : "—"}</td>
    <td>${R(allDailyAverage)}</td>
    <td>100%</td>
  </tr></tfoot>`;

  table.innerHTML = `${head}<tbody>${body || `<tr><td colspan="8" class="platform-analytics-empty">Sem vendas registradas neste período.</td></tr>`}</tbody>${platforms.length ? foot : ""}`;

  renderPlatformGrid(data);
  applyPlatformView();
}

/* ═══ Desempenho por plataforma — grade ═══ */
function renderPlatformGrid(data) {
  const el = document.getElementById("analyticsPlatformGrid");
  if (!el) return;
  const byPlatform = data.current.totals.byPlatform || {};
  const previousByPlatform = data.previous?.totals?.byPlatform || {};
  const platforms = data.current.platforms || [];

  if (!platforms.length) {
    el.innerHTML = '<div class="platform-analytics-empty">Sem vendas registradas neste período.</div>';
    return;
  }

  const rows = [
    { key: "gross", label: "Vendas", icon: "orders", className: "is-gross" },
    { key: "returns", label: "Devoluções", icon: "returns", className: "is-returns", reverse: true },
    { key: "net", label: "Vendas após devoluções", icon: "wallet", className: "is-net" }
  ];

  const delta = (current, previous, reverse) => {
    const diff = percentChange(current, previous);
    if (diff === null) return '<span class="sales-analytics-delta is-muted">Sem base</span>';
    if (Math.abs(diff) < 0.05) return '<span class="sales-analytics-delta is-muted">Sem variação</span>';
    const good = reverse ? diff < 0 : diff > 0;
    const arrow = diff > 0 ? "↑" : "↓";
    return `<span class="sales-analytics-delta ${good ? "is-positive" : "is-negative"}">${arrow} ${formatPercent(diff)}</span>`;
  };

  const top = platforms.reduce((best, platform) => {
    const gross = Number(byPlatform[platform.key]?.gross || 0);
    return gross > (best?.gross || 0) ? { key: platform.key, gross } : best;
  }, null);

  el.innerHTML = platforms.map((platform) => {
    const current = byPlatform[platform.key] || {};
    const previous = previousByPlatform[platform.key] || {};
    const isTop = top && top.key === platform.key && top.gross > 0;
    const best = data.bestDays?.[platform.key];
    const bestLine = best
      ? `<span class="sales-analytics-best-day" title="Melhor dia: ${formatShortDate(best.date)} · ${RS(best.value)}">${appIcon("award")}Melhor dia ${formatShortDate(best.date)} · ${RS(best.value)}</span>`
      : "";
    const metricRows = rows.map((row) => {
      const value = Number(current[row.key] || 0);
      const before = Number(previous[row.key] || 0);
      return `<span class="sales-analytics-platform-metric ${row.className}">
        <span class="sales-analytics-platform-metric-label">${appIcon(row.icon)}<span>${row.label}</span></span>
        <span class="sales-analytics-platform-metric-value"><strong>${R(value)}</strong>${delta(value, before, row.reverse)}</span>
      </span>`;
    }).join("");
    return `<button type="button" class="sales-analytics-platform-card sales-analytics-grid-platform${prefs.platform === platform.key ? " is-selected" : ""}" data-analytics-platform="${escapeAttribute(platform.key)}" aria-label="Filtrar por ${escapeAttribute(platform.name)}" aria-pressed="${prefs.platform === platform.key}">
      <span class="sales-analytics-platform-card-head">
        ${platformIcon(platform)}
        <span class="sales-analytics-platform-card-identity">
          <span class="sales-analytics-platform-card-title-row">
            <span class="sales-analytics-platform-card-title">${escapeHtml(platform.name)}</span>
            ${isTop ? `<span class="sales-analytics-top-badge" title="Plataforma que mais vendeu no período">${appIcon("award")}Mais vendeu</span>` : ""}
          </span>
          ${bestLine}
        </span>
      </span>
      <span class="sales-analytics-platform-card-metrics">${metricRows}</span>
    </button>`;
  }).join("");
}

function applyPlatformView() {
  const grid = prefs.platformView === "grid";
  const listWrap = document.getElementById("analyticsPlatformTableWrap");
  const gridWrap = document.getElementById("analyticsPlatformGridWrap");
  if (listWrap) listWrap.hidden = grid;
  if (gridWrap) gridWrap.hidden = !grid;
  document.querySelectorAll("[data-analytics-platform-view]").forEach((button) => {
    const active = button.dataset.analyticsPlatformView === prefs.platformView;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
  const hint = document.getElementById("analyticsPlatformHint");
  if (hint) {
    hint.textContent = grid
      ? "Clique em uma plataforma para filtrar a análise."
      : "Clique em uma linha para filtrar a análise.";
  }
}

/* ═══ Detalhamento por período ═══ */
function renderBreakdownTable(data) {
  const table = document.getElementById("analyticsBreakdownTable");
  if (!table) return;
  const current = data.current.buckets;
  const previous = data.previous.buckets;

  const head = `<thead><tr><th>Período</th><th>Vendas brutas</th><th>Após devoluções</th><th>Pedidos</th><th>Ticket médio</th><th>vs período anterior</th></tr></thead>`;
  const platformByKey = new Map((data.current.platforms || []).map((platform) => [platform.key, platform]));
  // Quando há um filtro de plataforma ativo, os selos de melhor dia devem
  // respeitar o mesmo filtro para não contradizer os valores das linhas.
  const selectedKey = prefs.platform;
  const bestByBucket = new Map();
  Object.entries(data.bestDays || {}).forEach(([key, best]) => {
    if (selectedKey !== "all" && key !== selectedKey) return;
    const platform = platformByKey.get(key);
    if (!platform) return;
    const index = current.findIndex((bucket) => best.date >= bucket.start && best.date <= bucket.end);
    if (index < 0) return;
    const list = bestByBucket.get(index) || [];
    list.push({ platform, best });
    bestByBucket.set(index, list);
  });

  const mutedDash = '<span class="sales-analytics-muted-value">—</span>';
  const empty = (bucket) => Number(bucket.gross) === 0 && Number(bucket.net) === 0 && Number(bucket.orders) === 0;

  const body = current.map((bucket, index) => {
    const before = previous[index];
    const isEmpty = empty(bucket);
    const bestBadges = (bestByBucket.get(index) || []).map(({ platform, best }) => {
      const title = `Melhor dia de ${platform.name}: ${formatShortDate(best.date)} · ${RS(best.value)}`;
      return `<span class="sales-analytics-best-day-badge" title="${escapeAttribute(title)}">${appIcon("award")}${platformIcon(platform)}<span>${escapeHtml(platform.icon || platform.name)}</span></span>`;
    }).join("");
    const comparison = before
      ? `<span class="sales-analytics-comparison" title="Período anterior: ${RS(before.gross)}">${varH(bucket.gross, before.gross)}</span>`
      : mutedDash;
    return `<tr class="${isEmpty ? "is-empty" : ""}">
      <td><div class="sales-analytics-period-cell"><span>${escapeHtml(bucket.label)}</span>${bestBadges ? `<span class="sales-analytics-best-day-list">${bestBadges}</span>` : ""}</div></td>
      <td>${isEmpty ? mutedDash : RS(bucket.gross)}</td>
      <td>${isEmpty ? mutedDash : RS(bucket.net)}</td>
      <td>${isEmpty ? mutedDash : Math.round(bucket.orders).toLocaleString("pt-BR")}</td>
      <td>${bucket.orders > 0 ? RS(bucket.gross / bucket.orders) : mutedDash}</td>
      <td>${comparison}</td>
    </tr>`;
  }).join("");

  const totals = data.current.totals;
  const foot = `<tfoot><tr>
    <th>Total</th>
    <td>${RS(totals.gross)}</td>
    <td>${RS(totals.net)}</td>
    <td>${Math.round(totals.orders).toLocaleString("pt-BR")}</td>
    <td>${totals.orders > 0 ? RS(totals.ticket) : "—"}</td>
    <td>${data.previous.totals.gross > 0 ? `<span class="sales-analytics-comparison" title="Período anterior: ${RS(data.previous.totals.gross)}">${varH(totals.gross, data.previous.totals.gross)}</span>` : mutedDash}</td>
  </tr></tfoot>`;

  table.innerHTML = `${head}<tbody>${body || `<tr><td colspan="6" class="platform-analytics-empty">Sem períodos no intervalo selecionado.</td></tr>`}</tbody>${current.length ? foot : ""}`;
}

/* ═══ CSV ═══ */
function exportCsv() {
  const data = getAnalyticsData({
    preset: prefs.preset,
    currentMonth: state.currentMonth,
    from: prefs.from,
    to: prefs.to,
    granularity: prefs.granularity,
    metric: prefs.metric,
    platformKey: prefs.platform,
    baselineMonth: prefs.baseline
  });
  const money = (value) => Number(value || 0).toFixed(2).replace(".", ",");
  const rows = [[
    "Período", "Início", "Fim", "Vendas brutas", "Após devoluções",
    "Pedidos", "Ticket médio", "Vendas período anterior", "Variação vendas (%)"
  ]];
  data.current.buckets.forEach((bucket, index) => {
    const before = data.previous.buckets[index];
    const diff = before ? percentChange(bucket.gross, before.gross) : null;
    rows.push([
      bucket.label,
      isoDate(bucket.start),
      isoDate(bucket.end),
      money(bucket.gross),
      money(bucket.net),
      String(Math.round(bucket.orders)),
      bucket.orders > 0 ? money(bucket.gross / bucket.orders) : "",
      before ? money(before.gross) : "",
      diff === null ? "" : `${diff.toFixed(1).replace(".", ",")}%`
    ]);
  });
  const csv = `\uFEFF${rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `analise-vendas-${isoDate(data.range.from)}-${isoDate(data.range.to)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/* ═══ Eventos ═══ */
function bind() {
  const root = document.getElementById("dashboard-panel-analytics");
  if (!root) return;

  document.getElementById("analyticsRange")?.addEventListener("change", (event) => {
    const value = event.target.value;
    // Um mês da lista troca o período ativo do dashboard inteiro.
    if (getAvailablePeriods().includes(value)) {
      prefs.preset = "month";
      window.dispatchEvent(new CustomEvent("dashboard:switch-month", { detail: value }));
      return;
    }
    prefs.preset = value;
    if (prefs.preset === "custom") {
      if (!prefs.from) prefs.from = isoDate(addDays(new Date(), -29));
      if (!prefs.to) prefs.to = isoDate(new Date());
      const fromInput = document.getElementById("analyticsDateFrom");
      const toInput = document.getElementById("analyticsDateTo");
      if (fromInput) fromInput.value = prefs.from;
      if (toInput) toInput.value = prefs.to;
    }
    renderAnalytics();
  });

  document.getElementById("analyticsDateFrom")?.addEventListener("change", (event) => {
    prefs.from = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsDateTo")?.addEventListener("change", (event) => {
    prefs.to = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsGranularity")?.addEventListener("change", (event) => {
    prefs.granularity = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsMetric")?.addEventListener("change", (event) => {
    prefs.metric = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsPlatform")?.addEventListener("change", (event) => {
    prefs.platform = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsBaseline")?.addEventListener("change", (event) => {
    prefs.baseline = event.target.value;
    renderAnalytics();
  });
  document.getElementById("analyticsEditDays")?.addEventListener("click", () => {
    renderDailyTable();
    openModal("dailyDetailsModal");
  });
  document.getElementById("analyticsExportButton")?.addEventListener("click", exportCsv);
  document.getElementById("analyticsBreakdownToggle")?.addEventListener("click", () => {
    setBreakdownExpanded(!breakdownExpanded);
  });

  root.addEventListener("click", (event) => {
    const viewButton = event.target.closest("[data-analytics-platform-view]");
    if (viewButton) {
      prefs.platformView = viewButton.dataset.analyticsPlatformView === "grid" ? "grid" : "list";
      applyPlatformView();
      return;
    }
    const target = event.target.closest("[data-analytics-platform]");
    if (!target) return;
    prefs.platform = target.dataset.analyticsPlatform;
    const select = document.getElementById("analyticsPlatform");
    if (select) select.value = prefs.platform;
    renderAnalytics();
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target.closest("tr[data-analytics-platform]");
    if (!target) return;
    event.preventDefault();
    target.click();
  });
}

export function init() {
  setBreakdownExpanded(loadBreakdownExpanded(), { save: false });
  renderAnalytics();
  if (!bound) {
    bind();
    bound = true;
    window.addEventListener("dashboard:period-changed", () => {
      if (state.activeTab === "analytics") renderAnalytics();
    });
    window.addEventListener("dashboard:theme-change", () => {
      if (state.activeTab === "analytics") renderAnalytics();
    });
  }
}
