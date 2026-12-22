/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.overview.ui.js — visão geral do dashboard
   KPIs, tendência, mix de plataformas, melhores dias, tabelas e
   comparativo mensal. Sem estado de navegação ou de formulário.
   ═══════════════════════════════════════════════════════════════ */

import {
  state, getPeriodLabel, parsePeriodKey, getMonthDays, periodKeyForDate,
  getGoal
} from "../../core/state.js";
import { R, RS, escapeHtml, escapeAttribute, varH, percentBR, hexToRgb } from "../../core/format.js";
import { ALL_MONTHS } from "../../core/constants.js";
import { appIcon } from "../../ui/app-icons.js";
import { glassBarsPlugin } from "../../ui/charts.js";
import { calcTotals, getComparisonPeriod, getLastLoggedDay } from "./sales.calc.js";
import { computeGoalProgress, GOAL_STATUS, getStatusColorVar } from "../goals/goals.calc.js";

let overviewTrendChart = null;
let platformDonutChart = null;
let overviewTrendBucketDays = 1;
let overviewTrendPeriod = "rolling30";

export function renderTrackingAlerts() {
  const el = document.getElementById("goalAlertBanner");
  if (!el) return;

  const alerts = [];
  const target = getGoal(state.currentMonth);
  const p = computeGoalProgress(state.currentMonth, target, state);

  if (p.hasGoal) {
    const colorVar = `var(${getStatusColorVar(p.status)})`;
    const progressWidth = Math.min(100, Math.max(0, p.percent));
    const statusCopy = p.status === GOAL_STATUS.ATINGIDA
      ? "Meta atingida"
      : p.status === GOAL_STATUS.NO_RITMO
        ? "No ritmo da meta"
        : p.status === GOAL_STATUS.ATENCAO
          ? "Meta em atenção"
          : "Meta em risco";
    const exceeded = Math.max(0, p.realized - p.target);
    const rightStat = p.remaining > 0
      ? `<span>Faltam</span><strong>${R(p.remaining)}</strong>`
      : exceeded > 0
        ? `<span>Ultrapassou em</span><strong>${R(exceeded)}</strong>`
        : `<span>Meta atingida</span><strong>—</strong>`;
    alerts.push(`<div class="goal-progress-alert" role="status">
      <div class="goal-progress-heading"><strong>${appIcon("target")}Meta mensal de vendas</strong><span>${R(p.target)}</span></div>
      <strong class="goal-progress-percent">${p.percent.toFixed(0)}%</strong>
      <div class="goal-progress-track" role="progressbar" aria-label="Progresso da meta de vendas após devoluções" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.max(0, p.percent)).toFixed(1)}"><div class="goal-progress-fill" style="width:${progressWidth}%"></div></div>
      <div class="goal-progress-stat"><span>Realizado</span><strong>${R(p.realized)}</strong></div>
      <div class="goal-progress-stat">${rightStat}</div>
      <div class="goal-projection" style="--goal-projection-color:${colorVar}">
        <span class="goal-projection-label">${appIcon("trend")}${statusCopy}</span>
        <strong>Projeção: ${R(p.projected)}</strong>
      </div>
    </div>`);
  } else {
    alerts.push(`<div class="goal-progress-alert"><div class="goal-progress-heading"><strong>${appIcon("target")}Meta mensal de vendas</strong></div><p class="goal-empty">Defina uma meta de vendas após devoluções para acompanhar seu progresso.</p><button class="btn btn-secondary" data-dashboard-open="projection" type="button">Definir meta</button></div>`);
  }

  const comparison = getComparisonPeriod(state.currentMonth);
  const totals = comparison.currentTotals;
  if (totals && totals.totalRet > totals.gross * 0.25) {
    const rateDescription = totals.gross > 0
      ? ` (${((totals.totalRet / totals.gross) * 100).toFixed(1).replace(".", ",")}%)`
      : " (sem vendas brutas registradas)";
    alerts.push(`
      <div class="goal-alert return-rate-alert return-threshold-alert" role="alert">
        <div class="goal-alert-icon" aria-hidden="true">⚠</div>
        <div class="goal-alert-text">
          <strong>As devoluções ultrapassaram 25% das vendas brutas.</strong>
          Em ${escapeHtml(getPeriodLabel(state.currentMonth))}, as devoluções somam ${R(totals.totalRet)}${rateDescription}, sobre ${R(totals.gross)} em vendas brutas.
        </div>
      </div>
    `);
  }

  // O alerta comparativo só dispara quando a taxa sobe pelo menos 1 p.p.
  const current = comparison.previousTotals ? comparison.currentComparisonTotals : null;
  const previous = comparison.previousTotals;
  if (current?.gross > 0 && previous?.gross > 0) {
    const currentRate = (current.totalRet / current.gross) * 100;
    const previousRate = (previous.totalRet / previous.gross) * 100;
    const delta = currentRate - previousRate;
    if (delta >= 1) {
      alerts.push(`
        <div class="goal-alert return-rate-alert" role="status">
          <div class="goal-alert-icon" aria-hidden="true">⚠</div>
          <div class="goal-alert-text">
            <strong>A taxa de devoluções aumentou ${delta.toFixed(1).replace(".", ",")} p.p.</strong>
            (${previousRate.toFixed(1).replace(".", ",")}% para ${currentRate.toFixed(1).replace(".", ",")}%) em relação a ${escapeHtml(getPeriodLabel(comparison.previousName))}, considerando os mesmos dias do mês.
          </div>
        </div>
      `);
    }
  }

  el.innerHTML = alerts.join("");
  el.hidden = alerts.length === 0;
}


/* ═══ KPIs ═══ */
function renderKPIs() {
  const c = getComparisonPeriod(state.currentMonth);
  // Valores e variações do resumo devem usar a mesma janela do período anterior.
  const t = c.previousTotals ? c.currentComparisonTotals : c.currentTotals;
  const pn = c.previousName;
  const pt = c.previousTotals;
  const selected = parsePeriodKey(state.currentMonth);
  const previousMonthDate = new Date(selected.year, ALL_MONTHS.indexOf(selected.month) - 1, 1);
  const comparisonLabel = `${ALL_MONTHS[previousMonthDate.getMonth()].slice(0, 3).toLowerCase()}/${String(previousMonthDate.getFullYear()).slice(-2)}`;
  const el = document.getElementById("kpiRow");
  if (!el) return;

  const metric = (name, current, previous, icon, color, cls, options = {}) => {
    const {
      context = "", reverse = false, count = false, customChange = "", support = "",
      gross = 0
    } = options;
    const detailFormat = count ? value => Number(value).toLocaleString("pt-BR") : R;
    const change = customChange || (pt
      ? `${varH(current, previous, reverse)} <span class="kpi-change-context">vs. ${comparisonLabel}</span>`
      : "Sem mês anterior");
    const id = `${cls}-comparison`;
    const difference = current - previous;
    const windowLabel = pt && c.cutoffDay ? `Dias 1–${c.cutoffDay} de cada mês` : "Mês completo";
    const allocatedReturns = pt && c.cutoffDay && (cls === "kpi-card--returns" || cls === "kpi-card--net")
      && (c.cutoffDay < getMonthDays(state.currentMonth) || c.cutoffDay < getMonthDays(pn));
    const tooltip = `<div class="kpi-comparison-tooltip" id="${id}" role="tooltip">
      <strong>${escapeHtml(name)}</strong>
      <p>${escapeHtml(pt ? windowLabel : "Período selecionado")}</p>
      <dl>
        <div><dt>${escapeHtml(getPeriodLabel(state.currentMonth))}</dt><dd>${detailFormat(current)}</dd></div>
        ${pt ? `<div><dt>${escapeHtml(getPeriodLabel(pn))}</dt><dd>${detailFormat(previous)}</dd></div>
        <div class="kpi-comparison-difference"><dt>Diferença</dt><dd>${difference > 0 ? "+" : difference < 0 ? "−" : ""}${detailFormat(Math.abs(difference))}</dd></div>`
        : "<div><dt>Comparação</dt><dd>Sem mês anterior disponível</dd></div>"}
      </dl>
      ${context ? `<p>${escapeHtml(context)}</p>` : ""}
      ${allocatedReturns ? "<p>Ajustes manuais mensais proporcionais às vendas; devoluções e cancelamentos da API pela data original da venda.</p>" : ""}
    </div>`;
    if (cls === "kpi-card--net") {
      return `<article class="kpi-card ${cls}" tabindex="0" aria-describedby="${id}">
        <div class="kpi-net-head">
          <div class="kpi-label"><span>${name}</span><span class="kpi-net-info" aria-hidden="true">${appIcon("info")}</span></div>
        </div>
        <strong class="kpi-value">${R(current)}</strong>
        <div class="kpi-net-meta"><div class="kpi-change">${change}</div></div>
        <div class="kpi-net-footer">
          <span class="kpi-net-foot-item"><span class="kpi-net-dot kpi-net-dot--gross" aria-hidden="true"></span><span class="kpi-net-foot-label">Vendas brutas:</span><strong>${R(gross)}</strong></span>
        </div>
        ${tooltip}
      </article>`;
    }
    return `<article class="kpi-card ${cls}" tabindex="0" aria-describedby="${id}"><span class="metric-icon ${color}">${appIcon(icon)}</span><div class="kpi-body"><div class="kpi-label">${name}</div><div class="kpi-change">${change}</div>${support ? `<div class="kpi-support">${support}</div>` : ""}</div><strong class="kpi-value">${count ? detailFormat(current) : R(current)}</strong>${tooltip}</article>`;
  };
  const returnsChange = t.totalRet === 0
    ? '<span class="up kpi-returns-none">✓ Nenhuma no período</span>'
    : "";
  el.innerHTML = [
    metric("Pedidos", t.orders, pt?.orders, "orders", "blue", "kpi-card--volume", { count: true }),
    metric("Devoluções e cancelamentos", t.totalRet, pt?.totalRet, "returns", "red", "kpi-card--returns", {
      context: "Valores importados por dia mais os ajustes manuais do mês",
      reverse: true,
      customChange: returnsChange
    }),
    metric("Vendas após devoluções e cancelamentos", t.net, pt?.net, "report", "blue", "kpi-card--net", {
      context: "Bruto menos devoluções e cancelamentos. Não desconta taxas ou custos",
      gross: t.gross
    }),
    metric("Ticket médio", t.orders > 0 ? t.gross / t.orders : 0, pt?.orders > 0 ? pt.gross / pt.orders : 0, "ticket", "purple", "kpi-card--ticket", {
      context: "Vendas brutas divididas pelo número de pedidos"
    })
  ].join("");
}

/* ═══ TENDÊNCIA DO OVERVIEW ═══ */
function renderOverviewTrend() {
  const canvas = document.getElementById("overviewTrendChart");
  const summary = document.getElementById("overviewTrendSummary");
  if (!canvas) return;

  const selected = parsePeriodKey(state.currentMonth);
  const monthIndex = ALL_MONTHS.indexOf(selected.month);
  if (monthIndex < 0) return;
  const lastLoggedDay = getLastLoggedDay(state.currentMonth);
  const today = new Date();
  const isCurrentMonth = selected.year === today.getFullYear() && monthIndex === today.getMonth();
  const dailyValues = [];

  if (overviewTrendPeriod === "month") {
    const endDay = isCurrentMonth ? today.getDate() : (lastLoggedDay || getMonthDays(state.currentMonth));
    for (let day = 1; day <= endDay; day += 1) {
      const date = new Date(selected.year, monthIndex, day);
      dailyValues.push(getOverviewTrendDay(date));
    }
  } else {
    const anchorDay = isCurrentMonth ? today.getDate() : (lastLoggedDay || getMonthDays(state.currentMonth));
    const endDate = new Date(selected.year, monthIndex, anchorDay);
    for (let offset = 29; offset >= 0; offset--) {
      const date = new Date(endDate);
      date.setDate(endDate.getDate() - offset);
      dailyValues.push(getOverviewTrendDay(date));
    }
  }

  const bucketSize = Math.max(1, Number(overviewTrendBucketDays) || 1);
  const effectiveBucketSize = overviewTrendPeriod === "month" && bucketSize === 30 ? dailyValues.length : bucketSize;
  const grouped = [];
  for (let start = 0; start < dailyValues.length; start += effectiveBucketSize) {
    const bucket = dailyValues.slice(start, start + effectiveBucketSize);
    const first = bucket[0].label;
    const last = bucket[bucket.length - 1].label;
    grouped.push({
      label: overviewTrendPeriod === "month" && bucketSize === 30 ? getPeriodLabel(state.currentMonth) : bucketSize === 1 ? first : `${first}–${last}`,
      value: bucket.reduce((total, item) => total + item.gross, 0),
      previous: bucket.reduce((total, item) => {
        const prior = new Date(item.date);
        if (overviewTrendPeriod === "month") {
          const day = prior.getDate(); prior.setDate(1); prior.setMonth(prior.getMonth() - 1);
          const last = new Date(prior.getFullYear(), prior.getMonth() + 1, 0).getDate();
          if (day > last) return total;
          prior.setDate(day);
        } else prior.setDate(prior.getDate() - 30);
        const period = periodKeyForDate(prior);
        return state.db[period] ? (total ?? 0) + getOverviewTrendDay(prior).gross : total;
      }, null)
    });
  }

  document.querySelectorAll("[data-overview-trend-period]").forEach((button) => {
    const active = button.dataset.overviewTrendPeriod === overviewTrendPeriod;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-overview-trend-range]").forEach((button) => {
    const active = Number(button.dataset.overviewTrendRange) === bucketSize;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  const periodLabel = overviewTrendPeriod === "month" ? `Mês selecionado · ${getPeriodLabel(state.currentMonth)}` : "30 dias corridos";
  const subtitle = document.getElementById("overviewTrendSubtitle");
  if (subtitle) subtitle.textContent = `Vendas brutas · ${periodLabel}`;
  if (summary) {
    const total = dailyValues.reduce((sum, item) => sum + item.gross, 0);
    const dateDescription = overviewTrendPeriod === "month"
      ? `${getPeriodLabel(state.currentMonth)} até ${dailyValues.at(-1)?.label || ""}`
      : `30 dias corridos até ${dailyValues.at(-1)?.label || ""}`;
    summary.innerHTML = `<span>Vendas brutas no período</span><strong>${RS(total)}</strong><small>${escapeHtml(dateDescription)}</small>`;
  }

  if (typeof Chart === "undefined") return;
  const css = getComputedStyle(document.body);
  const gridColor = css.getPropertyValue("--border").trim() || "rgba(128,128,128,.18)";
  const mutedColor = css.getPropertyValue("--muted").trim() || "#86868b";
  const accentColor = css.getPropertyValue("--accent").trim() || "#e8ff47";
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
  const hasPrevious = grouped.some(item => item.previous !== null);
  const legendEl = document.getElementById("overviewTrendLegend");
  if (legendEl) {
    legendEl.hidden = !hasPrevious;
    legendEl.innerHTML = hasPrevious
      ? `<span class="overview-trend-legend-item"><span class="overview-trend-legend-dot" style="background:${escapeAttribute(mutedColor)}" aria-hidden="true"></span>Período anterior</span><span class="overview-trend-legend-item"><span class="overview-trend-legend-dot" style="background:${escapeAttribute(accentColor)}" aria-hidden="true"></span>Vendas brutas</span>`
      : "";
  }
  const config = {
    type: "line",
    plugins: [glassBarsPlugin],
    data: {
      labels: grouped.map((item) => item.label),
      datasets: [{
        label: "Vendas brutas",
        data: grouped.map((item) => item.value),
        borderColor: accentColor,
        backgroundColor: areaGradient(accentColor, 0.65, 0.15),
        borderWidth: 3,
        tension: 0.35,
        cubicInterpolationMode: "monotone",
        fill: true,
        pointRadius: 2,
        pointHoverRadius: 4,
        pointBackgroundColor: accentColor,
        pointBorderColor: accentColor
      }, ...(grouped.some(item => item.previous !== null) ? [{ type: "line", label: "Período anterior", data: grouped.map(item => item.previous), borderColor: mutedColor, backgroundColor: areaGradient(mutedColor, 0.3, 0.02), borderDash: [4, 4], borderWidth: 2.5, pointRadius: 2, pointHoverRadius: 4, pointBackgroundColor: mutedColor, pointBorderColor: mutedColor, tension: 0.35, cubicInterpolationMode: "monotone", fill: true, order: -1 }] : [])]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${R(Number(item.raw || 0))}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: mutedColor, maxTicksLimit: bucketSize === 1 ? 10 : 8, maxRotation: 0 }, border: { display: false } },
        y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: mutedColor, callback: (value) => Number(value) >= 1000 ? `R$ ${(Number(value) / 1000).toLocaleString("pt-BR")}k` : `R$ ${Number(value).toLocaleString("pt-BR")}` }, border: { display: false } }
      }
    }
  };
  if (overviewTrendChart && (overviewTrendChart.config.type !== config.type || overviewTrendChart.canvas !== canvas)) {
    overviewTrendChart.destroy();
    overviewTrendChart = null;
  }
  if (overviewTrendChart) {
    overviewTrendChart.data = config.data;
    overviewTrendChart.options = config.options;
    overviewTrendChart.update("none");
  } else overviewTrendChart = new Chart(canvas.getContext("2d"), config);
}

function getOverviewTrendDay(date) {
    const monthName = ALL_MONTHS[date.getMonth()];
    const periodKey = periodKeyForDate(date);
    const monthData = state.db[periodKey]
      || Object.entries(state.db).find(([key]) => {
        const parsed = parsePeriodKey(key);
        return parsed.year === date.getFullYear() && parsed.month === monthName;
      })?.[1];
    const dayLabel = `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
    const row = monthData?.days?.find((item) => item.d === dayLabel);
    const gross = row
      ? state.platforms.reduce((total, platform) => total + Number(row[platform.key] || 0), 0)
      : 0;
    return { date, label: dayLabel, gross };
}

/* ═══ PLATFORM BARS (Mix) ═══ */
function renderPlatformBars() {
  if (platformDonutChart) { platformDonutChart.destroy(); platformDonutChart = null; }
  const totals = calcTotals(state.currentMonth);
  const c = document.getElementById("platformBars");
  if (!c || !totals) return;

   // Se ainda não tem dados, mostra skeleton
  const hasData = Object.values(totals.sales || {}).some((v) => Number(v) > 0);
  if (!hasData) {
    c.innerHTML = '<div class="empty-state"><p>Ainda não há vendas neste mês.</p><button type="button" class="btn btn-primary" data-dashboard-tab="entries">Registrar vendas</button><button type="button" class="btn btn-secondary" data-open-sales-import>Importar planilha</button></div>';
    return;
  }

  const rows = state.platforms
    .map((p) => {
      const gross = Math.max(0, Number(totals.sales[p.key] || 0));
      const returns = Math.max(0, Number(totals.ret[p.key] || 0));
      const net = Math.max(0, gross - returns);
      return { platform: p, gross, returns, net };
    })
    .filter((r) => r.gross > 0 || r.returns > 0)
    .sort((a, b) => b.net - a.net);

  if (!rows.length) {
    c.innerHTML = `<div class="pb-empty">Sem dados suficientes para o mix.</div>`;
    return;
  }

  const totalNetAll = rows.reduce((s, r) => s + r.net, 0);
  // Abaixo de 1% de participação, agrupa em "Outros".
  const groupedRows = [];
  const outros = { platform: { name: "Outros" }, gross: 0, returns: 0, net: 0 };
  rows.forEach((row) => {
    if (totalNetAll > 0 && (row.net / totalNetAll) * 100 < 1) {
      outros.gross += row.gross; outros.returns += row.returns; outros.net += row.net;
    } else groupedRows.push(row);
  });
  if (outros.net > 0 || outros.gross > 0) groupedRows.push(outros);
  rows.length = 0; rows.push(...groupedRows);

  const totalNet = rows.reduce((s, r) => s + r.net, 0);
  // Paleta fixa e harmoniosa (não são as cores das marcas), atribuída por participação.
  const donutPalette = ["#FFC800", "#FF5B4D", "#3B4048", "#FFDF4D", "#2E7CF6", "#6EC3E8", "#FF5C8A", "#FF7A45", "#9B7BED", "#2EC4B6", "#F2A007", "#8FE3CF"];
  const donutColor = (index) => donutPalette[index % donutPalette.length];
  const lighten = (color, ratio) => {
    const rgb = hexToRgb(color);
    if (!rgb) return color;
    const mix = (value) => Math.round(value + (255 - value) * ratio);
    const hex = (value) => value.toString(16).padStart(2, "0");
    return `#${hex(mix(rgb.r))}${hex(mix(rgb.g))}${hex(mix(rgb.b))}`;
  };

  c.innerHTML = `
    <div class="platform-donut-layout">
      <div class="platform-donut-box">
        <canvas id="platformDonutChart" aria-label="Gráfico de participação por marketplace"></canvas>
        <div class="platform-donut-center"><span>Total</span><strong>${R(totalNet)}</strong></div>
      </div>
      <ul class="platform-donut-legend">${rows.map(({ platform, gross, returns, net }, index) => {
    const share = totalNet > 0 ? (net / totalNet) * 100 : 0;
    const returnRate = gross > 0 ? (returns / gross) * 100 : 0;
    return `<li class="marketplace-item" title="Vendas brutas: ${R(gross)} · Devoluções: ${R(returns)} (${percentBR(returnRate)}%)"><span class="platform-donut-dot" style="background:${escapeAttribute(donutColor(index))}" aria-hidden="true"></span><span class="platform-donut-legend-text"><strong>${escapeHtml(platform.name)} · ${percentBR(share, 1)}%</strong><small>${R(net)}</small></span></li>`;
  }).join("")}</ul>
    </div>
    <p class="marketplace-note">Vendas após devoluções · total ${R(totalNet)}</p>
  `;

  if (typeof Chart !== "undefined") {
    const canvas = document.getElementById("platformDonutChart");
    const surface = getComputedStyle(document.body).getPropertyValue("--surface").trim() || "transparent";
    if (canvas) {
      platformDonutChart = new Chart(canvas.getContext("2d"), {
        type: "doughnut",
        data: {
          labels: rows.map(({ platform }) => platform.name),
          datasets: [{
            data: rows.map(({ net }) => net),
            // Degradê por fatia: tom mais claro no início → cor cheia no fim.
            backgroundColor: (context) => {
              const color = donutColor(context.dataIndex);
              const { ctx, chartArea } = context.chart;
              if (!ctx || !chartArea) return color;
              const gradient = ctx.createLinearGradient(chartArea.left, chartArea.top, chartArea.right, chartArea.bottom);
              gradient.addColorStop(0, lighten(color, 0.35));
              gradient.addColorStop(1, color);
              return gradient;
            },
            borderColor: surface,
            borderWidth: 2,
            hoverOffset: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "68%",
          animation: { duration: 350 },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (item) => {
                  const share = totalNet > 0 ? (item.parsed / totalNet) * 100 : 0;
                  return ` ${item.label}: ${R(item.parsed)} (${percentBR(share, 1)}%)`;
                }
              }
            }
          }
        }
      });
    }
  }
}

/* ═══ BIND DE EVENTOS DO OVERVIEW ═══ */
export function bindOverviewEvents() {
  document.getElementById("overviewTrendGrouping")?.addEventListener("change", event => { overviewTrendBucketDays = Number(event.target.value) || 1; renderOverviewTrend(); });
  window.addEventListener("dashboard:theme-change", () => {
    const panel = document.getElementById("dashboard-panel-overview");
    if (panel && !panel.hidden) renderOverviewTrend();
  });
  document.getElementById("dashboard-panel-overview")?.addEventListener("click", (event) => {
    const periodButton = event.target.closest("[data-overview-trend-period]");
    if (periodButton) {
      overviewTrendPeriod = periodButton.dataset.overviewTrendPeriod === "month" ? "month" : "rolling30";
      renderOverviewTrend();
      return;
    }
    const button = event.target.closest("[data-overview-trend-range]");
    if (!button) return;
    overviewTrendBucketDays = Number(button.dataset.overviewTrendRange) || 1;
    renderOverviewTrend();
  });
}

/* ═══ API DO MÓDULO (consumida por sales.dashboard.js) ═══ */
export {
  renderKPIs, renderOverviewTrend, renderPlatformBars
};
