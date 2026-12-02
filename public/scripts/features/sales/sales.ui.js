/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.ui.js — fachada do dashboard de vendas.

   A implementação vive em módulos por responsabilidade:
   - sales.dashboard.js  → renderAll/renderActivePanel
   - sales.overview.ui.js → KPIs, tendência, mix e tabelas
   - sales.entries.ui.js  → formulário de lançamento e edição
   - sales.period.ui.js   → seletores e troca de período
   ═══════════════════════════════════════════════════════════════ */

import { state } from "../../core/state.js";
import { toastError } from "../../ui/toast.js";
import { init as initReturns } from "../returns/returns.ui.js";
import { renderAll } from "./sales.dashboard.js";
import { bindOverviewEvents, renderTrackingAlerts } from "./sales.overview.ui.js";
import {
  renderSaleInputs, persistSaleDraft, syncDateWithMonth, bindEntryEvents
} from "./sales.entries.ui.js";
import {
  renderTabs, switchMonth, switchDashboardPeriod, openAddMonth,
  refreshMonthPickerForYear, selectMonth, confirmAddMonth
} from "./sales.period.ui.js";

let bound = false;

/* ═══ INIT ═══ */
export function init() {
  renderSaleInputs();
  renderTabs();
  const im = document.getElementById("inputMonth");
  if (im && !im.value) im.value = state.currentMonth;
  syncDateWithMonth();
  renderAll();
  const rm = document.getElementById("returnMonth");
  if (rm) rm.value = state.currentMonth;
  initReturns();
  if (!bound) { bindEvents(); bound = true; }
}

/* ═══ BIND DE EVENTOS ═══ */
function bindEvents() {
  bindOverviewEvents();

  document.getElementById("inputMonth")?.addEventListener("change", async () => {
    const month = document.getElementById("inputMonth").value;
    try { await window.dashboard.ensureHistory([month]); syncDateWithMonth(); persistSaleDraft(); } catch (error) { toastError(error.message); }
  });

  document.querySelectorAll(".itab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".itab").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".ipanel").forEach((p) =>
        p.classList.toggle("active", p.id === `panel-${btn.dataset.tab}`)
      );
    });
  });

  bindEntryEvents();
}

/* ═══ API PÚBLICA (mantida para os demais módulos) ═══ */
export { renderAll };
export { renderTrackingAlerts };
export {
  renderTabs, switchMonth, switchDashboardPeriod, openAddMonth,
  refreshMonthPickerForYear, selectMonth, confirmAddMonth
};
export { renderSaleInputs, syncDateWithMonth };
