import { state, getPeriodLabel, setGoal, getGoal } from "../../core/state.js";
import { R, RS, escapeHtml, escapeAttribute, varH, percentBR } from "../../core/format.js";
import { platformBadge } from "../../ui/icons.js";
import { getPlatformVisualColor } from "../../ui/charts.js";
import {
  calcTotals,
  getComparisonPeriod
} from "../sales/sales.calc.js";
import { computeProjection } from "./projection.calc.js";
import {
  computeGoalProgress,
  parseGoalInput,
  STATUS_LABEL,
  getStatusColorVar
} from "../goals/goals.calc.js";
import { toast, toastSuccess } from "../../ui/toast.js";
let projectionChart;

let bound = false;

export function init() {
  const projection = computeProjection(state.currentMonth);
  renderGoalCard();
  renderProjection(projection);
  renderProjectionChart(projection);
  if (!bound) { bindEvents(); bound = true; }
}

function renderProjectionChart(projection) {
  const canvas = document.getElementById("goalProjectionChart");
  if (!canvas || !window.Chart) return;
  const totals = projection.totals;
  const progress = computeGoalProgress(state.currentMonth, getGoal(state.currentMonth), state);
  const monthDays = projection.monthDays;
  const length = monthDays + projection.graceDays;
  const days = state.db[state.currentMonth]?.days || [];
  const last = projection.lastLoggedDay;
  const dailyRefunds = day => state.platforms.reduce((sum, platform) => sum + Number(day?.[`refunds_${platform.key}`] || 0), 0);
  const manualReturns = totals.totalRet - days.reduce((sum, day) => sum + dailyRefunds(day), 0);
  let accumulated = 0;
  let refunds = 0;
  const values = Array.from({ length }, (_, index) => {
    const day = days.find(item => Number(item.d.split("/")[0]) === index + 1);
    accumulated += state.platforms.reduce((sum, platform) => sum + Number(day?.[platform.key] || 0), 0);
    refunds += dailyRefunds(day);
    const share = totals.gross > 0 ? accumulated / totals.gross : index + 1 === last ? 1 : 0;
    return index + 1 <= last ? accumulated - refunds - manualReturns * share : null;
  });
  const anchor = projection.chartAnchorDay;
  if (anchor > last && anchor > 0) values[anchor - 1] = totals.net;
  const style = getComputedStyle(document.body);
  const accent = style.getPropertyValue("--accent").trim();
  const muted = style.getPropertyValue("--muted").trim();
  const datasets = [{ label: "Vendas após devoluções", data: values, borderColor: accent, backgroundColor: accent, tension: .2, pointRadius: 2, borderWidth: 2 }];
  if (progress.hasGoal) datasets.push({ label: "Meta do mês", data: Array.from({ length }, (_, index) => progress.target * Math.min(index + 1, monthDays) / monthDays), borderColor: muted, borderDash: [5, 5], pointRadius: 0, borderWidth: 2 });
  if (anchor < length && (projection.projectedGross > totals.gross || projection.pendingReturns > 0)) {
    const monthEndNet = projection.projectedNet + projection.lateWindowReturns;
    const forecast = Array.from({ length }, (_, index) => {
      const day = index + 1;
      if (day < anchor) return null;
      if (day <= monthDays && anchor < monthDays) return totals.net + (monthEndNet - totals.net) * (day - anchor) / (monthDays - anchor);
      const start = Math.max(anchor, monthDays);
      const startNet = anchor >= monthDays ? totals.net : monthEndNet;
      return startNet + (projection.projectedNet - startNet) * (day - start) / (length - start);
    });
    datasets.push({ label: "Projeção até o fechamento", data: forecast, borderColor: "#f6c847", borderDash: [3, 5], pointRadius: 0, borderWidth: 2 });
  }
  const closing = new Date(`${projection.closingDate}T12:00:00`);
  const labels = Array.from({ length }, (_, index) => index < monthDays ? String(index + 1) : `${String(index - monthDays + 1).padStart(2, "0")}/${String(closing.getMonth() + 1).padStart(2, "0")}`);
  const config = { type: "line", data: { labels, datasets }, options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { position: "top", labels: { color: muted, usePointStyle: true, boxWidth: 7, padding: 48, generateLabels: chart => window.Chart.defaults.plugins.legend.labels.generateLabels(chart).map(item => ({ ...item, text: `    ${item.text}` })) } }, tooltip: { callbacks: { label: item => `${item.dataset.label}: ${R(item.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { color: muted, maxTicksLimit: 12 } }, y: { beginAtZero: true, grid: { color: style.getPropertyValue("--border").trim() }, ticks: { color: muted, callback: value => value >= 1000 ? `R$ ${Math.round(value / 1000)} K` : R(value) } } } } };
  if (projectionChart && (projectionChart.config.type !== config.type || projectionChart.canvas !== canvas)) {
    projectionChart.destroy();
    projectionChart = null;
  }
  if (projectionChart) { projectionChart.data = config.data; projectionChart.options = config.options; projectionChart.update("none"); }
  else projectionChart = new window.Chart(canvas, config);
}

/* ═══ Card de Meta ═══ */
function renderGoalCard() {
  const input = document.getElementById("goalInput");
  if (input) {
    const t = getGoal(state.currentMonth);
    input.value = t > 0 ? t.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
  }

  const area = document.getElementById("goalProgressArea");
  if (!area) return;

  const target = getGoal(state.currentMonth);
  const p = computeGoalProgress(state.currentMonth, target, state);

  if (!p.hasGoal) {
    area.innerHTML = `
      <div class="empty-state">
        Sem meta definida para ${escapeHtml(getPeriodLabel(state.currentMonth))}. Digite um valor acima e pressione Enter para acompanhar o progresso.
      </div>
    `;
    return;
  }

  const colorVar = `var(${getStatusColorVar(p.status)})`;
  const statusLabel = STATUS_LABEL[p.status];

  area.innerHTML = `
    <div class="goal-progress">
      <div class="goal-progress-head">
        <div>
          <div class="goal-progress-realized">${R(p.realized)}</div>
          <div class="goal-progress-label">Após devoluções · meta de ${R(p.target)}</div>
        </div>
        <div class="goal-badge" style="background:${colorVar}1A;color:${colorVar};border-color:${colorVar}44">
          ${escapeHtml(statusLabel)}
        </div>
      </div>

      <div class="goal-progress-bar">
        <div class="goal-progress-fill" style="width:${Math.max(0, Math.min(p.percent, 100)).toFixed(1)}%;background:${colorVar}"></div>
      </div>

      <div class="goal-progress-stats">
        <div><span>% atingido</span><strong>${percentBR(p.percent)}%</strong></div>
        <div><span>Projeção</span><strong>${R(p.projected)}</strong></div>
        <div><span>Falta</span><strong>${R(p.remaining)}</strong></div>
        <div><span>Dias restantes</span><strong>${p.daysLeft}</strong></div>
        <div><span>Média diária necessária</span><strong>${p.daysLeft > 0 ? R(p.dailyNeeded) : "—"}</strong></div>
      </div>
    </div>
  `;
}

/* ═══ Projeção histórica e reserva até o fechamento ═══ */
function renderProjection(p) {
  const t = p.totals;
  const el = document.getElementById("projectionGrid");
  if (!el) return;

  const c = getComparisonPeriod(state.currentMonth);
  const pt = c.previousName ? calcTotals(c.previousName) : null;
  const cl = pt ? getPeriodLabel(c.previousName) : "";

  const pp = p.platforms
    .filter((i) => i.realizedGross > 0 || i.projectedGross > 0 || i.projectedReturns > 0 || i.projectedOrders > 0)
    .sort((a, b) => b.projectedGross - a.projectedGross);

  const mp = pp.reduce((m, i) => Math.max(m, i.projectedGross), 0);
  const ppt = pp.reduce((s, i) => s + i.projectedGross, 0);

  const platformHtml = pp.length ? pp.map((i) => {
    const p2 = state.platforms.find((x) => x.key === i.key);
    if (!p2) return "";
    const bw = mp > 0 ? Math.max(4, (i.projectedGross / mp) * 100) : 0;
    return `<div class="projection-platform-row" data-projection-platform="${escapeAttribute(i.key)}">
      <div class="projection-platform-main">${platformBadge(p2)}<div class="projection-platform-track"><div class="projection-platform-fill" style="width:${bw.toFixed(1)}%;background:${escapeAttribute(getPlatformVisualColor(p2))}"></div></div><div class="projection-sub">Devoluções até ${formatDate(i.closingDate)} · ${i.returnsClosed ? "Fechado" : "Em aberto"}</div></div>
      <div class="projection-platform-stats">
        <div><span>Vendas projetadas</span><strong>${RS(i.projectedGross)}</strong></div>
        <div><span>Devoluções projetadas</span><strong class="neg">${RS(i.projectedReturns)}</strong></div>
        <div><span>Ainda a prever</span><strong>${RS(i.pendingReturns)}</strong></div>
        <div><span>Após devoluções</span><strong>${RS(i.projectedNet)}</strong></div>
      </div>
      <div class="projection-platform-note">Registrado: ${RS(i.realizedGross)} em vendas e ${RS(i.realizedReturns)} em devoluções. Histórico: ${i.salesHistoryMonths.length} mês(es) de vendas e ${i.returnHistoryMonths.length} de devoluções${i.historicalReturnRate !== null ? ` · taxa histórica ${percentBR(i.historicalReturnRate * 100)}%` : " · sem taxa histórica disponível"}.</div>
    </div>`;
  }).join("") : `<div class="projection-platform-empty">Cadastre vendas por plataforma para ver a projeção detalhada.</div>`;

  el.innerHTML = `
    <div class="projection-summary-value">${R(p.projectedNet)}</div>
    <div class="projection-sub">Vendas estimadas após devoluções</div>
    <div class="projection-summary-stats">
      <div><span>Devoluções ainda previstas</span><strong>${R(p.pendingReturns)}</strong></div>
      <div><span>Corte das vendas</span><strong>${p.salesClosed ? "Mês encerrado" : p.lastLoggedDay ? `Dia ${p.lastLoggedDay} de ${p.monthDays}` : "Sem lançamentos"}</strong></div>
      <div><span>Realizado até agora</span><strong>${R(t.net)}</strong></div>
    </div>
  `;
  const method = document.getElementById("projectionMethod");
  if (method) method.innerHTML = `
    <p>${p.historyMonths.length ? `Histórico usado: ${p.historyMonths.map(month => escapeHtml(getPeriodLabel(month))).join(", ")}. Meses recentes têm maior peso; cada plataforma usa seu próprio histórico.` : "Sem meses anteriores com vendas disponíveis. A estimativa usa somente o ritmo do mês e a janela de fechamento."}</p>
    <details><summary>Como a estimativa funciona</summary><p>As vendas e os pedidos combinam a média diária atual com a histórica. O peso do mês atual aumenta com o avanço dos lançamentos. O corte usa dias corridos até o último registro, incluindo dias sem vendas. Meses de vendas já encerrados usam os valores registrados.</p><p>Devoluções previstas = valor registrado + reserva histórica proporcional ao restante da janela. A taxa histórica usa somente meses cujo prazo de devoluções já terminou. Sem histórico, o ritmo atual é extrapolado até o fechamento.</p><p>Mercado Livre e Shopee permanecem abertos até o dia 9 do mês seguinte, inclusive; outras plataformas fecham no fim do mês. Sem datas de recebimento, a reserva é uma aproximação uniforme na janela, não um atraso aprendido. Mantenha as devoluções atualizadas no mês da venda e confira se os meses históricos estão completos. A projeção não altera nem transfere lançamentos.</p></details>
  `;
  const details = document.getElementById("projectionDetailGrid");
  if (!details) return;
  details.innerHTML = `
    <div class="projection-card"><div class="projection-label">Projeção de Pedidos</div><div class="projection-value">${Math.round(p.projectedOrders)}</div><div class="projection-sub">Média diária: ${p.ordersDailyAverage.toFixed(1)} pedidos</div><div class="projection-meta">Realizado até agora: ${t.orders} pedidos</div></div>
    <div class="projection-card"><div class="projection-label">Projeção de Vendas</div><div class="projection-value">${RS(p.projectedGross)}</div><div class="projection-sub">Média diária atual: ${RS(p.salesDailyAverage)}</div><div class="projection-meta">${pt ? `vs bruto total de ${escapeHtml(cl)}: ${varH(p.projectedGross, pt.gross)}` : "Sem mês anterior para comparar"}</div></div>
    <div class="projection-card"><div class="projection-label">Projeção de Devoluções</div><div class="projection-value neg">${RS(p.projectedReturns)}</div><div class="projection-sub">Registrado: ${RS(t.totalRet)} · ainda previsto: ${RS(p.pendingReturns)}</div><div class="projection-meta">Taxa projetada: ${percentBR(p.projectedReturnRate)}%${p.graceDays ? `<br>Reserva restante para os dias 1–9 seguintes: ${RS(p.lateWindowReturns)}` : ""}</div></div>
    <div class="projection-card projection-platform-card">
      <div class="projection-platform-head"><div><div class="projection-label">Projeção por Plataforma</div><div class="projection-sub">Vendas, devoluções e reserva pelo histórico de cada canal</div></div><div class="projection-platform-total">${RS(ppt)}</div></div>
      <div class="projection-platform-list">${platformHtml}</div>
    </div>
  `;
}

/* ═══ Bind ═══ */
function bindEvents() {
  const input = document.getElementById("goalInput");
  if (input) {
    const commit = () => {
      const raw = input.value.trim();
      const parsed = parseGoalInput(raw);

      // Se vazio ou 0 → remove
      if (!raw || parsed <= 0) {
        setGoal(state.currentMonth, 0);
        toast("Meta removida");
        init();
        return;
      }

      setGoal(state.currentMonth, parsed);
      toastSuccess(`Meta definida: ${R(parsed)}`);
      init();
    };

    input.addEventListener("blur", commit);
    document.getElementById("saveGoalButton")?.addEventListener("click", () => {
      if (getGoal(state.currentMonth) !== parseGoalInput(input.value)) commit();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); commit(); input.blur(); }
      if (e.key === "Escape") {
        const t = getGoal(state.currentMonth);
        input.value = t > 0 ? t.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
        input.blur();
      }
    });
  }
}

function formatDate(date) {
  return date.split("-").reverse().join("/");
}
