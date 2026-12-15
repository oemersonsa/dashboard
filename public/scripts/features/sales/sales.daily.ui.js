/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.daily.ui.js — edição de dias do mês
   A análise de vendas concentra a visualização; este módulo mantém
   apenas a tabela editável usada pelo modal "Editar dias".
   ═══════════════════════════════════════════════════════════════ */

import { state } from "../../core/state.js";
import { RS, escapeAttribute, escapeHtml } from "../../core/format.js";
import { getPlatformVisualColor } from "../../ui/charts.js";

export function renderDailyTable() {
  const data = state.db[state.currentMonth];
  const t = document.getElementById("dailyDetailsTable");
  if (!t || !data) return;

  const active = state.platforms.filter((p) =>
    data.days.some((d) => Number(d[p.key] || 0) > 0)
  );
  if (!data.days.length || !active.length) {
    t.innerHTML = `<tbody><tr><td style="text-align:left;padding:20px;color:var(--muted)">Nenhuma venda registrada neste mês.</td></tr></tbody>`;
    return;
  }

  const totals = {};
  const top = {};
  active.forEach((p) => {
    totals[p.key] = data.days.reduce((s, d) => s + Number(d[p.key] || 0), 0);
    top[p.key] = data.days.reduce(
      (s, d) => s + Math.max(0, Math.round(Number(d[`orders_${p.key}`] || 0))), 0
    );
  });
  const gt = active.reduce((s, p) => s + totals[p.key], 0);

  const head = `<thead><tr><th>Data</th>${active.map((p) =>
    `<th><span class="chdot" style="background:${escapeAttribute(getPlatformVisualColor(p))}"></span>${escapeHtml(p.icon)} Vendas</th>` +
    `<th><span class="chdot" style="background:${escapeAttribute(getPlatformVisualColor(p))}"></span>${escapeHtml(p.icon)} Ped.</th>`
  ).join("")}<th>Total</th></tr></thead>`;

  const body = data.days.map((d, di) => {
    const rt = active.reduce((s, p) => s + Number(d[p.key] || 0), 0);
    return `<tr><td>${escapeHtml(d.d)}</td>${active.map((p) => {
      const v = Number(d[p.key] || 0);
      const ov = Math.max(0, Math.round(Number(d[`orders_${p.key}`] || 0)));
      return `<td><input class="ceditable finput" type="text" inputmode="decimal" aria-label="${escapeAttribute(p.name)} vendas em ${escapeAttribute(d.d)}" data-day-index="${di}" data-platform-key="${escapeAttribute(p.key)}" value="${v.toFixed(2)}"></td>` +
        `<td><input class="ceditable finput" type="number" inputmode="numeric" min="0" step="1" aria-label="${escapeAttribute(p.name)} pedidos em ${escapeAttribute(d.d)}" data-day-index="${di}" data-platform-key="orders_${escapeAttribute(p.key)}" value="${ov}"></td>`;
    }).join("")}<td style="color:var(--muted2);font-size:11px">${rt > 0 ? RS(rt) : "-"}</td></tr>`;
  }).join("");

  const foot = `<tfoot><tr><td>Total</td>${active.map((p) =>
    `<td>${RS(totals[p.key])}</td><td>${top[p.key]}</td>`
  ).join("")}<td>${RS(gt)}</td></tr></tfoot>`;

  t.innerHTML = head + body + foot;
}
