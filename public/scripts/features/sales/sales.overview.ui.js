/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.overview.ui.js — visão geral do dashboard
   KPIs, tendência, mix de plataformas, melhores dias, tabelas e
   comparativo mensal. Sem estado de navegação ou de formulário.
   ═══════════════════════════════════════════════════════════════ */

import {
  state, getPeriodLabel, parsePeriodKey, getMonthDays, periodKeyForDate,
  activePlatforms, getGoal
} from "../../core/state.js";
import { R, RS, escapeHtml, varH } from "../../core/format.js";
import { DASH_HTML as dash, ALL_MONTHS } from "../../core/constants.js";
import { appIcon } from "../../ui/app-icons.js";
import { platformBadge, platformIcon } from "../../ui/icons.js";
import { getPlatformVisualColor, glassBarsPlugin } from "../../ui/charts.js";
import { calcTotals, getComparisonPeriod, getLastLoggedDay } from "./sales.calc.js";
import { computeGoalProgress, GOAL_STATUS, getStatusColorVar } from "../goals/goals.calc.js";

let overviewTrendChart = null;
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
    alerts.push(`<div class="goal-progress-alert" role="status">
      <div class="goal-progress-heading"><strong>${appIcon("target")}Meta mensal de vendas</strong><span>${R(p.target)}</span></div>
      <strong class="goal-progress-percent">${p.percent.toFixed(0)}%</strong>
      <div class="goal-progress-track" role="progressbar" aria-label="Progresso da meta de vendas após devoluções" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.max(0, p.percent)).toFixed(1)}"><div class="goal-progress-fill" style="width:${progressWidth}%"></div></div>
      <div class="goal-progress-stat"><span>Realizado</span><strong>${R(p.realized)}</strong></div>
      <div class="goal-progress-stat"><span>Faltam</span><strong>${R(p.remaining)}</strong></div>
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

function renderOverviewRecent(id = "overviewRecentTable", limit = 5) {
  const table = document.getElementById(id);
  if (!table) return;
  const days = [...(state.db[state.currentMonth]?.days || [])].sort((a, b) => Number(b.d.slice(0, 2)) - Number(a.d.slice(0, 2))).slice(0, limit);
  table.innerHTML = `<thead><tr><th>Data</th>${activePlatforms().map(p => `<th>${escapeHtml(p.name)}</th>`).join("")}<th>Total de vendas</th><th>Pedidos</th></tr></thead><tbody>${days.map(day => `<tr><td>${escapeHtml(day.d)}/${state.currentMonth.slice(0, 4)}</td>${activePlatforms().map(p => `<td>${R(Number(day[p.key] || 0))}</td>`).join("")}<td><strong>${R(state.platforms.reduce((sum, p) => sum + Number(day[p.key] || 0), 0))}</strong></td><td>${state.platforms.reduce((sum, p) => sum + Number(day[`orders_${p.key}`] || 0), 0)}</td></tr>`).join("") || `<tr><td colspan="${activePlatforms().length + 3}">Nenhuma venda registrada neste mês.</td></tr>`}</tbody>`;
}

/* ═══ KPIs ═══ */
function netSparkline(month, cutoffDay = 0) {
  const rows = (state.db[month]?.days || [])
    .map((day) => ({ day, number: Number(String(day.d || "").split("/")[0]) }))
    .filter(({ number }) => number > 0 && (!cutoffDay || number <= cutoffDay))
    .sort((a, b) => a.number - b.number);
  if (!rows.length) return "";

  let running = 0;
  const values = rows.map(({ day }) => {
    const gross = state.platforms.reduce((sum, platform) => sum + Number(day[platform.key] || 0), 0);
    const refunds = state.platforms.reduce((sum, platform) => sum + Number(day[`refunds_${platform.key}`] || 0), 0);
    running += gross - refunds;
    return running;
  });

  const width = 132;
  const height = 40;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const coords = values.length === 1
    ? [[pad, height / 2], [width - pad, height / 2]]
    : values.map((value, index) => [
        pad + (index / (values.length - 1)) * (width - pad * 2),
        height - pad - ((value - min) / range) * (height - pad * 2)
      ]);
  const points = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return `<svg class="kpi-sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

function renderKPIs() {
  const c = getComparisonPeriod(state.currentMonth);
  // Valores e variações do resumo devem usar a mesma janela do período anterior.
  const t = c.previousTotals ? c.currentComparisonTotals : c.currentTotals;
  const pn = c.previousName;
  const pt = c.previousTotals;
  const rp = t.gross > 0 ? (t.totalRet / t.gross) * 100 : 0;
  const comparisonContext = pt
    ? c.cutoffDay
      ? `Dias 1–${c.cutoffDay} · comparação com ${getPeriodLabel(pn)}`
      : `Mês completo · comparação com ${getPeriodLabel(pn)}`
    : `Período selecionado · ${getPeriodLabel(state.currentMonth)}`;
  const selected = parsePeriodKey(state.currentMonth);
  const previousMonthDate = new Date(selected.year, ALL_MONTHS.indexOf(selected.month) - 1, 1);
  const comparisonLabel = `${ALL_MONTHS[previousMonthDate.getMonth()].slice(0, 3).toLowerCase()}/${String(previousMonthDate.getFullYear()).slice(-2)}`;
  const today = new Date();
  const isCurrentPeriod = selected.year === today.getFullYear() && ALL_MONTHS.indexOf(selected.month) === today.getMonth();
  const elapsedDays = selected.year < today.getFullYear() || (selected.year === today.getFullYear() && ALL_MONTHS.indexOf(selected.month) < today.getMonth())
    ? getMonthDays(state.currentMonth)
    : isCurrentPeriod ? today.getDate() : 0;
  const monthData = state.db[state.currentMonth];
  const loggedDates = new Set((monthData?.days || []).filter((day) =>
    state.platforms.some((platform) => Number(day[platform.key] || 0) > 0 || Number(day[`orders_${platform.key}`] || 0) > 0)
  ).map((day) => Number(String(day.d || "").split("/")[0])));
  const unloggedDays = Array.from({ length: elapsedDays }, (_, index) => index + 1)
    .filter((day) => !loggedDates.has(day));
  const missingDays = unloggedDays.length;
  const periodStatus = isCurrentPeriod
    ? `Mês em andamento · dia ${today.getDate()} de ${getMonthDays(state.currentMonth)}`
    : elapsedDays > 0 ? `Período encerrado · dados lançados em ${loggedDates.size} dia(s)` : "Período futuro";
  const trackingStatus = elapsedDays > 0
    ? `${missingDays} dia(s) sem lançamento até ${String(elapsedDays).padStart(2, "0")}/${String(ALL_MONTHS.indexOf(selected.month) + 1).padStart(2, "0")}`
    : "Nenhum dia do período disponível";
  const missingDateLabels = unloggedDays.slice(0, 8).map((day) =>
    `${String(day).padStart(2, "0")}/${String(ALL_MONTHS.indexOf(selected.month) + 1).padStart(2, "0")}`
  );
  const missingDateSummary = `${missingDateLabels.join(", ")}${missingDays > missingDateLabels.length ? ` e mais ${missingDays - missingDateLabels.length}` : ""}`;
  const el = document.getElementById("kpiRow");
  if (!el) return;

  const metric = (name, current, previous, icon, color, cls, options = {}) => {
    const {
      context = "", reverse = false, count = false, customChange = "", support = "",
      sparkline = "", gross = 0, returns = 0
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
          <span class="kpi-net-badge">Líquido</span>
        </div>
        <strong class="kpi-value">${R(current)}</strong>
        <div class="kpi-net-meta"><div class="kpi-change">${change}</div>${sparkline}</div>
        <div class="kpi-net-footer">
          <span class="kpi-net-foot-item"><span class="kpi-net-dot kpi-net-dot--gross" aria-hidden="true"></span><span class="kpi-net-foot-label">Vendas brutas:</span><strong>${R(gross)}</strong></span>
          <span class="kpi-net-foot-divider" aria-hidden="true"></span>
          <span class="kpi-net-foot-item"><span class="kpi-net-dot kpi-net-dot--returns" aria-hidden="true"></span><span class="kpi-net-foot-label">Devoluções:</span><strong>${R(returns)}</strong></span>
        </div>
        ${tooltip}
      </article>`;
    }
    return `<article class="kpi-card ${cls}" tabindex="0" aria-describedby="${id}"><span class="metric-icon ${color}">${appIcon(icon)}</span><div class="kpi-body"><div class="kpi-label">${name}</div><strong class="kpi-value">${count ? detailFormat(current) : R(current)}</strong><div class="kpi-change">${change}</div>${support ? `<div class="kpi-support">${support}</div>` : ""}</div>${tooltip}</article>`;
  };
  const returnsChange = t.totalRet === 0
    ? '<span class="up kpi-returns-none">✓ Nenhuma no período</span>'
    : "";
  const netTrend = netSparkline(state.currentMonth, c.cutoffDay || 0);
  el.innerHTML = [
    metric("Pedidos", t.orders, pt?.orders, "orders", "blue", "kpi-card--volume", { count: true }),
    metric("Devoluções e cancelamentos", t.totalRet, pt?.totalRet, "returns", "red", "kpi-card--returns", {
      context: "Valores importados por dia mais os ajustes manuais do mês",
      reverse: true,
      customChange: returnsChange
    }),
    metric("Vendas após devoluções e cancelamentos", t.net, pt?.net, "report", "blue", "kpi-card--net", {
      context: "Bruto menos devoluções e cancelamentos. Não desconta taxas ou custos",
      sparkline: netTrend,
      gross: t.gross,
      returns: t.totalRet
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
    summary.innerHTML = `<span>Vendas brutas no período</span><strong>${RS(total)}</strong><small>${dateDescription}</small>`;
  }

  if (typeof Chart === "undefined") return;
  const css = getComputedStyle(document.body);
  const gridColor = css.getPropertyValue("--border").trim() || "rgba(128,128,128,.18)";
  const mutedColor = css.getPropertyValue("--muted").trim() || "#86868b";
  const accentColor = css.getPropertyValue("--accent").trim() || "#e8ff47";
  const config = {
    type: "bar",
    plugins: [glassBarsPlugin],
    data: {
      labels: grouped.map((item) => item.label),
      datasets: [{
        label: "Vendas brutas",
        data: grouped.map((item) => item.value),
        borderColor: accentColor,
        backgroundColor: accentColor,
        hoverBackgroundColor: accentColor,
        borderWidth: 0,
        borderRadius: 999,
        borderSkipped: false,
        maxBarThickness: 15,
        tension: 0.32,
        fill: true,
        pointRadius: 2,
        pointHoverRadius: 4,
        pointBackgroundColor: accentColor,
        pointBorderColor: accentColor
      }, ...(grouped.some(item => item.previous !== null) ? [{ type: "line", label: "Período anterior", data: grouped.map(item => item.previous), borderColor: mutedColor, borderDash: [5, 5], borderWidth: 2, pointRadius: 2, tension: .25, fill: false }] : [])]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: grouped.some(item => item.previous !== null), labels: { color: mutedColor, usePointStyle: true, boxWidth: 8 } },
        tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${R(Number(item.raw || 0))}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: mutedColor, maxTicksLimit: bucketSize === 1 ? 10 : 8, maxRotation: 0 }, border: { display: false } },
        y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: mutedColor, callback: (value) => Number(value) >= 1000 ? `R$ ${(Number(value) / 1000).toLocaleString("pt-BR")}k` : `R$ ${Number(value).toLocaleString("pt-BR")}` }, border: { display: false } }
      }
    }
  };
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

  const max = rows[0].net || 1;
  const totalGross = rows.reduce((s, r) => s + r.gross, 0);
  const totalReturns = rows.reduce((s, r) => s + r.returns, 0);

  c.innerHTML = `
    <div class="marketplace-list">${rows.map(({ platform, gross, returns, net }) => {
    const wp = max > 0 ? (net / max) * 100 : 0;
    const returnRate = gross > 0 ? (returns / gross) * 100 : 0;
    return `
      <div class="marketplace-item" title="Vendas brutas: ${R(gross)} · Devoluções: ${R(returns)} (${returnRate.toFixed(1)}%)">${platformIcon(platform)}<div class="marketplace-data"><div><span>${escapeHtml(platform.name)}</span><strong>${R(net)}</strong></div><div class="marketplace-track"><span><i style="width:${wp.toFixed(1)}%;background:${getPlatformVisualColor(platform)}"></i></span><small>${totals.net > 0 ? (net / totals.net * 100).toFixed(1) : "0,0"}%</small></div></div></div>
    `;
  }).join("")}</div>
    <p class="marketplace-note">Vendas após devoluções · total ${R(totalGross - totalReturns)}</p>
  `;
}

/* ═══ BEST DAYS ═══ */
function renderBestDays() {
  const data = state.db[state.currentMonth];
  const el = document.getElementById("bestDayGrid");
  if (!data || !el) return;

  const best = {};
  data.days.forEach((d) => {
    state.platforms.forEach((p) => {
      const v = Number(d[p.key] || 0);
      if (!best[p.key] || v > best[p.key].v) best[p.key] = { v, d: d.d };
    });
  });

  const html = state.platforms
    .filter((p) => best[p.key] && best[p.key].v > 0)
    .map((p) => `
      <div class="bdrow">
        <div class="bdl">${platformBadge(p)}</div>
        <div class="bdr">
          <div class="bdval">${RS(best[p.key].v)}</div>
          <div class="bddate">${escapeHtml(best[p.key].d)}</div>
        </div>
      </div>
    `).join("");

  el.innerHTML = html || `<div class="empty-state">Ainda não há dias destacados.</div>`;
}

/* ═══ PLATFORM TABLE ═══ */
function renderPlatformTable() {
  const c = getComparisonPeriod(state.currentMonth);
  const t = c.currentTotals;
  const pt = c.previousTotals;
  const el = document.getElementById("platformTable");
  if (!el || !t) return;

  const active = state.platforms.filter((p) => t.sales[p.key] > 0 || t.ret[p.key] > 0);
  if (!active.length) {
    el.innerHTML = `<tbody><tr><td style="text-align:left;padding:20px;color:var(--muted)">Cadastre vendas para ver o resumo por plataforma.</td></tr></tbody>`;
    return;
  }

  const nt = active.reduce((s, p) => s + Math.max(0, t.sales[p.key] - t.ret[p.key]), 0);

  el.innerHTML = `
    <thead><tr><th>Plataforma</th><th>Vendas</th><th>Devoluções</th><th>% Dev.</th><th>vs Mês Ant.</th><th>Após devoluções</th><th>% Mix</th></tr></thead>
    <tbody>${active.map((p) => {
      const v = t.sales[p.key] || 0;
      const r = t.ret[p.key] || 0;
      const net = Math.max(0, v - r);
      const pn = pt ? Math.max(0, (pt.sales[p.key] || 0) - (pt.ret[p.key] || 0)) : null;
      const rr = v > 0 ? (r / v) * 100 : 0;
      const pc = nt > 0 ? ((net / nt) * 100).toFixed(1) : "0.0";
      return `<tr>
        <td data-label="Plataforma">${platformBadge(p)}</td>
        <td data-label="Vendas">${R(v)}</td>
        <td data-label="Devoluções" class="neg">${r > 0 ? R(r) : "-"}</td>
        <td data-label="% Dev." style="color:var(--muted)">${rr.toFixed(1)}%</td>
        <td data-label="vs Mês Ant.">${pt ? varH(net, pn) : dash}</td>
        <td data-label="Após devoluções" style="font-weight:700">${R(net)}</td>
        <td data-label="% Mix"><span class="ppill">${pc}%</span></td>
      </tr>`;
    }).join("")}</tbody>
    <tfoot><tr>
      <td data-label="Plataforma" style="color:var(--accent)">Total</td>
      <td data-label="Vendas">${R(t.gross)}</td>
      <td data-label="Devoluções" class="neg">${R(t.totalRet)}</td>
      <td data-label="% Dev." style="color:var(--muted)">${t.gross > 0 ? ((t.totalRet / t.gross) * 100).toFixed(1) : 0}%</td>
      <td data-label="vs Mês Ant.">${pt ? varH(t.net, pt.net) : dash}</td>
      <td data-label="Após devoluções" style="color:var(--accent)">${R(t.net)}</td>
      <td data-label="% Mix"><span class="ppill">100%</span></td>
    </tr></tfoot>
  `;
}

/* ═══ MONTH COMPARE ═══ */
function renderMonthCompare() {
  const c = getComparisonPeriod(state.currentMonth);
  const t = c.currentTotals;
  const pn = c.previousName;
  const pt = c.previousTotals;
  const el = document.getElementById("monthCompareCards");
  if (!el || !t) return;

  const pl = pt && c.cutoffDay
    ? `${getPeriodLabel(pn)} até dia ${c.cutoffDay}`
    : (pn ? getPeriodLabel(pn) : "");

  el.innerHTML = `<div class="compare-grid">
    <div class="compare-card compare-card-current">
      <div class="compare-month">${getPeriodLabel(state.currentMonth)}</div>
      <div class="compare-value compare-value-current">${RS(t.net)}</div>
      <div class="compare-meta">Bruto: ${RS(t.gross)}</div>
      <div class="compare-meta compare-meta-neg">Dev: ${RS(t.totalRet)}</div>
    </div>
    ${pt ? `<div class="compare-card">
      <div class="compare-month">${pl}</div>
      <div class="compare-value">${RS(pt.net)}</div>
      <div class="compare-meta">Bruto: ${RS(pt.gross)}</div>
      <div class="compare-meta compare-meta-neg">Dev: ${RS(pt.totalRet)}</div>
    </div>` : `<div class="compare-card compare-card-empty"><span>Sem mês anterior</span></div>`}
  </div>`;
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
  renderKPIs, renderOverviewTrend, renderPlatformBars, renderOverviewRecent,
  renderBestDays, renderPlatformTable, renderMonthCompare
};
