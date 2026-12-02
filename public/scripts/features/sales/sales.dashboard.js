/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.dashboard.js — orquestração da renderização
   Decide qual painel redesenhar a partir de state.activeTab.
   ═══════════════════════════════════════════════════════════════ */

import { state } from "../../core/state.js";
import { withTotalsCache } from "./sales.calc.js";
import { init as initProjection } from "../projection/projection.ui.js";
import {
  renderTrackingAlerts, renderKPIs, renderOverviewTrend, renderPlatformBars,
  renderOverviewRecent, renderBestDays, renderPlatformTable, renderMonthCompare
} from "./sales.overview.ui.js";
import { renderAnalytics } from "./sales.analytics.ui.js";

/* ═══ RENDER ALL ═══ */
export function renderAll() {
  return withTotalsCache(renderActivePanel);
}
function renderActivePanel() {
  if (state.activeTab === "returnsAnalysis") return;
  renderTrackingAlerts();
  if (!state.platforms.length || !state.db[state.currentMonth]) return;
  const tab = state.activeTab || "overview";
  if (tab === "overview") {
    renderKPIs(); renderOverviewTrend(); renderPlatformBars(); renderOverviewRecent();
    renderBestDays(); renderPlatformTable(); renderMonthCompare();
  } else if (tab === "analytics") renderAnalytics();
  else if (tab === "projection") initProjection();
}
