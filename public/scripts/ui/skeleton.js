/* ═══════════════════════════════════════════════════════════════
   ui/skeleton.js — Helpers para exibir estados de carregamento
   ═══════════════════════════════════════════════════════════════ */

/* ═══ KPIs ═══ */
export function renderKpiSkeleton(count = 5) {
  const el = document.getElementById("kpiRow");
  if (!el) return;

  const card = () => `
    <div class="kpi-card is-skeleton">
      <div class="kpi-label"></div>
      <div class="kpi-value"></div>
      <div class="kpi-change"></div>
    </div>
  `;
  const volumeCard = count > 0 ? card() : "";
  const financialCards = Array.from({ length: Math.max(0, count - 1) }).map(card).join("");

  el.innerHTML = `
    <section class="kpi-group kpi-group--volume" aria-labelledby="kpiVolumeHeading">
      <h2 class="kpi-group-title" id="kpiVolumeHeading">Volume</h2>
      <div class="kpi-group-cards">${volumeCard}</div>
    </section>
    <section class="kpi-group kpi-group--financial" aria-labelledby="kpiFinancialHeading">
      <h2 class="kpi-group-title" id="kpiFinancialHeading">Valores de vendas</h2>
      <div class="kpi-group-cards">${financialCards}</div>
    </section>
  `;
}

/* ═══ Overlay global (tela cheia) ═══ */
export function showGlobalLoader() {
  let el = document.querySelector(".global-loader");
  if (!el) {
    el = document.createElement("div");
    el.className = "global-loader";
    el.innerHTML = `<div class="kanri-loader" role="status" aria-label="Carregando"><span class="kanri-loader-ring" aria-hidden="true"></span><img class="kanri-loader-icon" src="/assets/kanri-icon.png" alt=""></div>`;
    document.body.appendChild(el);
  }
  requestAnimationFrame(() => el.classList.add("is-visible"));
}

export function hideGlobalLoader() {
  const el = document.querySelector(".global-loader");
  if (!el) return;
  el.classList.remove("is-visible");
  setTimeout(() => el.remove(), 300);
}
