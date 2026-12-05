/* ═══════════════════════════════════════════════════════════════
   features/reports/report.document.js
   Documento visual do relatório de vendas (infográfico vertical).

   Este módulo é somente de apresentação: recebe os totais já
   calculados por getComparisonPeriod()/calcTotals() e devolve o
   HTML do documento. Nenhum valor, filtro ou critério de cálculo
   é recalculado aqui além de percentuais derivados dos próprios
   totais exibidos (participação, taxa de devolução e variação).
   ═══════════════════════════════════════════════════════════════ */

import { R, escapeHtml, escapeAttribute, hexToRgb } from "../../core/format.js";
import { getPeriodLabel } from "../../core/state.js";
import { getPlatformBrandColor } from "../../core/constants.js";
import { platformIcon } from "../../ui/icons.js";

const BRAND_FALLBACK = "Glamoor Festa";

const ICONS = {
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.6 3.6h2.1l2.2 11.1a1.6 1.6 0 0 0 1.6 1.3h8.8a1.6 1.6 0 0 0 1.6-1.3l1.4-7.1H6.1"/>',
  orders: '<rect x="5" y="4.2" width="14" height="16.8" rx="2.4"/><path d="M9 4.6v-.8A1.8 1.8 0 0 1 10.8 2h2.4A1.8 1.8 0 0 1 15 3.8v.8"/><path d="M8.6 9.6h6.8M8.6 13.4h6.8M8.6 17.2h4.2"/>',
  returns: '<path d="M3.6 8.6A8.6 8.6 0 0 1 18.9 6.2"/><path d="M3.6 3.6v5h5"/><path d="M20.4 15.4A8.6 8.6 0 0 1 5.1 17.8"/><path d="M20.4 20.4v-5h-5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m7.8 12.2 2.8 2.8 5.7-5.9"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  chart: '<path d="M4 20V11M9.4 20V5M14.8 20v-6M20.2 20V8"/><path d="M2.6 20h18.8"/>',
  pie: '<path d="M12 3.2a8.8 8.8 0 1 0 8.8 8.8H12V3.2Z"/><path d="M15.2 2.7a8.8 8.8 0 0 1 6.1 6.1h-6.1V2.7Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 10.7V17"/><path d="M12 7.4h.01"/>',
  trendUp: '<path d="M3 17l6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  trendDown: '<path d="M3 7l6 6 4-4 8 9"/><path d="M15 18h6v-6"/>'
};

function icon(name, className = "") {
  return `<svg class="rd-icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ""}</svg>`;
}

/* ─── Números e percentuais (pt-BR, mesma base dos totais recebidos) ─── */
function pct(value, digits = 1) {
  const n = Number(value || 0);
  return `${n.toFixed(digits).replace(".", ",")}%`;
}

function sharePct(value) {
  const n = Number(value || 0);
  return pct(n, n > 0 && n < 0.1 ? 2 : 1);
}

/* Variação idêntica à de varH(): (atual - anterior) / anterior. */
function variation(current, previous) {
  if (previous === null || previous === undefined || !Number.isFinite(Number(previous)) || Number(previous) === 0) {
    return null;
  }
  const diff = ((Number(current) - Number(previous)) / Number(previous)) * 100;
  if (!Number.isFinite(diff)) return null;
  return {
    dir: diff >= 0 ? "up" : "down",
    label: `${Math.abs(diff).toFixed(1).replace(".", ",")}%`,
    value: diff
  };
}

function delta(value) {
  if (!value) return '<span class="rd-delta is-neutral">-</span>';
  const arrow = value.dir === "up" ? "↑" : "↓";
  return `<span class="rd-delta is-${value.dir}"><span class="rd-delta-arrow">${arrow}</span>${value.label}</span>`;
}

/* ─── Cor do marketplace legível no fundo escuro do documento ─── */
function lighten(hex, ratio) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const mix = (v) => Math.round(v + (255 - v) * ratio);
  const part = (v) => v.toString(16).padStart(2, "0");
  return `#${part(mix(rgb.r))}${part(mix(rgb.g))}${part(mix(rgb.b))}`;
}

export function reportPlatformColor(platform) {
  const base = getPlatformBrandColor(platform) || platform?.color || "#2E82CD";
  const rgb = hexToRgb(base);
  if (!rgb) return base;
  const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  if (brightness < 78) return lighten(base, 0.6);
  if (brightness < 110) return lighten(base, 0.35);
  return base;
}

function platformTile(platform, extraClass = "") {
  const free = /^(shopee|nuvem-shop|amazon|kwai)/.test(String(platform?.key || ""));
  return `<span class="rd-picon ${free ? "rd-picon--free" : ""} ${extraClass}">${platformIcon(platform)}</span>`;
}

function brandMark(brandName, modifier = "") {
  return `<div class="rd-brand ${modifier}"><span class="rd-brand-name">${escapeHtml(brandName)}</span><span class="rd-brand-rule"></span></div>`;
}

function emptyState(message) {
  return `<p class="rd-empty">${escapeHtml(message)}</p>`;
}

/**
 * Monta o documento completo.
 * @param {object} input
 * @param {string} input.monthLabel  Rótulo do mês atual (ex.: "Novembro 2026").
 * @param {object} input.comparison  Retorno de getComparisonPeriod().
 * @param {Array}  input.platforms   state.platforms (todas as operações).
 * @param {string} input.brandName   Nome de exibição da conta.
 */
export function buildReportDocument({ monthLabel, comparison, platforms = [], brandName = "" }) {
  const current = comparison?.currentTotals || {
    sales: {}, ret: {}, ordersByPlatform: {}, gross: 0, totalRet: 0, net: 0, orders: 0
  };
  const previous = comparison?.previousTotals || null;
  const previousName = comparison?.previousName || "";
  const cutoffDay = Number(comparison?.cutoffDay || 0);

  const label = String(monthLabel || getPeriodLabel("") || "").trim();
  const previousLabel = previousName ? getPeriodLabel(previousName) : "";
  const previousPeriodLabel = previous && cutoffDay
    ? `${previousLabel} até dia ${cutoffDay}`
    : previousLabel;
  const brand = String(brandName || "").trim() || BRAND_FALLBACK;

  const salesOf = (totals, key) => Number(totals?.sales?.[key] || 0);
  const returnsOf = (totals, key) => Number(totals?.ret?.[key] || 0);
  const netOf = (totals, key) => Math.max(0, salesOf(totals, key) - returnsOf(totals, key));

  /* Mesma seleção do relatório anterior: operações com vendas ou devoluções no mês. */
  const active = (platforms || []).filter(
    (p) => salesOf(current, p.key) > 0 || returnsOf(current, p.key) > 0
  );

  const gross = Number(current.gross || 0);
  const totalReturns = Number(current.totalRet || 0);
  const net = Number(current.net || 0);
  const orders = Number(current.orders || 0);
  const returnRate = gross > 0 ? (totalReturns / gross) * 100 : 0;

  const grossDelta = previous ? variation(gross, previous.gross) : null;
  const netDelta = previous ? variation(net, previous.net) : null;
  const compareDelta = previous ? variation(net, previous.net) : null;
  const compareMax = previous ? Math.max(net, Number(previous.net || 0), 1) : Math.max(net, 1);

  /* ═══ B. Indicadores principais ═══ */
  const kpis = `
    <section class="rd-kpis" aria-label="Indicadores financeiros do período">
      <article class="rkpi rd-kpi rd-kpi--gross">
        <span class="rd-kpi-icon">${icon("cart")}</span>
        <span class="rd-kpi-label">Vendas Brutas</span>
        <strong class="rd-kpi-value">${R(gross)}</strong>
        <span class="rd-kpi-sub">${delta(grossDelta)}</span>
      </article>
      <article class="rkpi rd-kpi rd-kpi--orders">
        <span class="rd-kpi-icon">${icon("orders")}</span>
        <span class="rd-kpi-label">Pedidos</span>
        <strong class="rd-kpi-value">${orders.toLocaleString("pt-BR")}</strong>
        <span class="rd-kpi-sub">${orders > 0 ? `${R(gross / orders)} por pedido` : "Sem pedidos"}</span>
      </article>
      <article class="rkpi rd-kpi rd-kpi--refunds">
        <span class="rd-kpi-icon">${icon("returns")}</span>
        <span class="rd-kpi-label">Devoluções</span>
        <strong class="rd-kpi-value">${R(totalReturns)}</strong>
        <span class="rd-kpi-sub">${pct(returnRate)} das vendas</span>
      </article>
      <article class="rkpi rd-kpi rd-kpi--net" aria-label="Vendas após devoluções">
        <span class="rd-kpi-icon">${icon("check")}</span>
        <span class="rd-kpi-label">Vendas Líquidas</span>
        <strong class="rd-kpi-value">${R(net)}</strong>
        <span class="rd-kpi-sub">${delta(netDelta)}</span>
      </article>
    </section>`;

  /* ═══ C. Desempenho por plataforma ═══ */
  const platformCards = active.map((p) => {
    const value = netOf(current, p.key);
    const previousNet = previous ? netOf(previous, p.key) : null;
    return `
      <article class="rd-platform-card">
        <div class="rd-platform-head">
          ${platformTile(p)}
          <span class="rd-platform-name">${escapeHtml(p.name)}</span>
        </div>
        <strong class="rd-platform-value">${R(value)}</strong>
        ${delta(previousNet === null ? null : variation(value, previousNet))}
      </article>`;
  }).join("");

  const platformsSection = `
    <section class="rd-panel" aria-labelledby="rdPlatformsTitle">
      <header class="rd-panel-head">
        <span class="rd-panel-icon">${icon("layers")}</span>
        <h2 class="rd-panel-title" id="rdPlatformsTitle">Desempenho por Plataforma</h2>
        <span class="rd-panel-line"></span>
      </header>
      ${platformCards ? `<div class="rd-platform-grid">${platformCards}</div>` : emptyState("Nenhuma venda ou devolução registrada neste período.")}
    </section>`;

  /* ═══ D. Comparativo mensal ═══ */
  const currentBar = ((net / compareMax) * 100).toFixed(2);
  const previousBar = previous ? ((Number(previous.net || 0) / compareMax) * 100).toFixed(2) : "0";
  const growthDown = compareDelta && compareDelta.value < 0;
  const growthLabel = compareDelta
    ? `${compareDelta.value >= 0 ? "+" : "−"}${compareDelta.label}`
    : "-";

  const compareSection = `
    <section class="rd-panel" aria-labelledby="rdCompareTitle">
      <header class="rd-panel-head">
        <span class="rd-panel-icon">${icon("chart")}</span>
        <h2 class="rd-panel-title" id="rdCompareTitle">Comparativo Mensal</h2>
        <span class="rd-panel-line"></span>
        <div class="rd-legend">
          <span class="rd-legend-item"><span class="rd-dot"></span>${escapeHtml(label)}</span>
          ${previous ? `<span class="rd-legend-item"><span class="rd-dot is-prev"></span>${escapeHtml(previousPeriodLabel)}</span>` : ""}
        </div>
      </header>
      <div class="rd-compare-body">
        <div class="rd-compare-summary">
          <div class="rd-compare-item is-current">
            <span>${escapeHtml(label)}</span>
            <strong>${R(net)}</strong>
          </div>
          <div class="rd-compare-item">
            <span>${previous ? escapeHtml(previousPeriodLabel) : "Sem período anterior"}</span>
            <strong>${previous ? R(previous.net) : "-"}</strong>
          </div>
        </div>
        <div class="rd-compare-bars">
          <div class="rd-compare-row">
            <div class="rd-compare-track"><span class="rd-compare-fill is-current" style="width:${currentBar}%"></span></div>
            <span class="rd-compare-value">${R(net)}</span>
          </div>
          <div class="rd-compare-row">
            <div class="rd-compare-track"><span class="rd-compare-fill is-previous" style="width:${previousBar}%"></span></div>
            <span class="rd-compare-value">${previous ? R(previous.net) : "-"}</span>
          </div>
          <div class="rd-compare-growth ${growthDown ? "is-down" : ""}">
            ${icon(growthDown ? "trendDown" : "trendUp")}
            <span>${compareDelta ? (growthDown ? "Redução" : "Crescimento") : "Sem base de comparação"}</span>
            ${compareDelta ? `<strong>${growthLabel}</strong>` : ""}
          </div>
        </div>
      </div>
    </section>`;

  /* ═══ E. Participação nas vendas líquidas ═══ */
  const shareRows = active.map((p) => {
    const value = netOf(current, p.key);
    const share = net > 0 ? (value / net) * 100 : 0;
    const width = Math.max(0, Math.min(100, share));
    return `
      <div class="rd-share-row">
        <span class="rd-share-name">${escapeHtml(p.name)}</span>
        <div class="rd-share-track"><span class="rd-share-fill" style="width:${width.toFixed(2)}%;background:${escapeAttribute(reportPlatformColor(p))};min-width:${value > 0 ? 3 : 0}px"></span></div>
        <span class="rd-share-pct">${sharePct(share)}</span>
      </div>`;
  }).join("");

  const shareSection = `
    <section class="rd-panel" aria-labelledby="rdShareTitle">
      <header class="rd-panel-head">
        <span class="rd-panel-icon">${icon("pie")}</span>
        <h2 class="rd-panel-title" id="rdShareTitle">Participação nas Vendas Líquidas</h2>
        <span class="rd-panel-line"></span>
      </header>
      ${shareRows ? `<div class="rd-share-list">${shareRows}</div>` : emptyState("Sem vendas líquidas para distribuir neste período.")}
    </section>`;

  /* ═══ F. Análise de devoluções ═══ */
  const returnRowsData = active.map((p) => {
    const sales = salesOf(current, p.key);
    const refund = returnsOf(current, p.key);
    const rate = sales > 0 ? (refund / sales) * 100 : 0;
    return { platform: p, sales, refund, rate };
  }).sort((a, b) => b.rate - a.rate || b.refund - a.refund);

  const maxRate = returnRowsData.reduce((max, row) => Math.max(max, row.rate), 0);
  const topReturn = returnRowsData.find((row) => row.refund > 0) || null;

  const returnRows = returnRowsData.map((row, index) => {
    const width = maxRate > 0 ? (row.rate / maxRate) * 100 : 0;
    return `
      <div class="rd-return-row">
        <span class="rd-rank">${String(index + 1).padStart(2, "0")}</span>
        <span class="rd-return-platform">
          ${platformTile(row.platform, "rd-picon--sm")}
          <span class="rd-return-name">${escapeHtml(row.platform.name)}</span>
        </span>
        <div class="rd-return-track"><span class="rd-return-fill" style="width:${width.toFixed(2)}%"></span></div>
        <span class="rd-return-value ${row.refund > 0 ? "" : "is-empty"}">${row.refund > 0 ? R(row.refund) : "-"}</span>
        <span class="rd-return-rate">${row.sales > 0 ? pct(row.rate) : "-"}</span>
      </div>`;
  }).join("");

  const returnsSection = `
    <section class="rd-panel" aria-labelledby="rdReturnsTitle">
      <header class="rd-panel-head">
        <span class="rd-panel-icon rd-panel-icon--danger">${icon("returns")}</span>
        <h2 class="rd-panel-title" id="rdReturnsTitle">Análise de Devoluções</h2>
        <span class="rd-panel-line"></span>
      </header>
      <div class="rd-return-summary">
        <div class="rd-return-tile is-negative">
          <span>Total devolvido</span>
          <strong>${R(totalReturns)}</strong>
        </div>
        <div class="rd-return-tile">
          <span>Devoluções sobre vendas brutas</span>
          <strong>${pct(returnRate)}</strong>
        </div>
        <div class="rd-return-tile is-top">
          <span>Maior índice de devolução</span>
          <strong>${topReturn ? `${escapeHtml(topReturn.platform.name)} · ${pct(topReturn.rate)}` : "-"}</strong>
        </div>
      </div>
      ${returnRows ? `<div class="rd-return-list">${returnRows}</div>` : emptyState("Sem devoluções registradas neste período.")}
    </section>`;

  /* ═══ Rodapé / observações ═══ */
  const compareNote = previous
    ? ` O comparativo usa ${escapeHtml(previousPeriodLabel)}.`
    : "";
  const footer = `
    <footer class="rd-footer">
      <div class="rd-note">
        <span class="rd-note-icon">${icon("info")}</span>
        <div>
          <strong>Observações</strong>
          <p>Os dados apresentados referem-se ao período de ${escapeHtml(label)} e consideram as vendas após devoluções.${compareNote} Percentuais de devolução são calculados sobre as vendas brutas.</p>
        </div>
      </div>
      ${brandMark(brand, "rd-brand--footer")}
    </footer>`;

  return `
    <article class="report-doc" id="reportDocument" role="document" aria-label="Relatório de vendas de ${escapeHtml(label)}">
      <div class="rd-page">
        <header class="rd-header">
          <div class="rd-header-top">
            <h1 class="rd-title">Relatório de Vendas</h1>
            ${brandMark(brand, "rd-brand--header")}
          </div>
          <div class="rd-header-period">
            <span class="rd-period">${escapeHtml(label)}</span>
            <span class="rd-header-rule"></span>
          </div>
        </header>
        ${kpis}
        ${platformsSection}
        ${compareSection}
        ${shareSection}
        ${returnsSection}
        ${footer}
      </div>
    </article>`;
}
