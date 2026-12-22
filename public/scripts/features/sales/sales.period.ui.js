/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.period.ui.js — navegação de período
   Seletores de mês/ano, modal de criação e troca do período ativo.
   ═══════════════════════════════════════════════════════════════ */

import {
  state, saveState, saveNavigation, sortPeriodKeys, getAvailablePeriods,
  getPeriodYear, getPeriodMonth, getPeriodLabel
} from "../../core/state.js";
import { ALL_MONTHS, SHORT } from "../../core/constants.js";
import { escapeAttribute, escapeHtml } from "../../core/format.js";
import { openModal, closeModal } from "../../ui/modal.js";
import { toastError, toastSuccess } from "../../ui/toast.js";
import { renderAll } from "./sales.dashboard.js";
import { syncDateWithMonth } from "./sales.entries.ui.js";
import { syncMonthPickers } from "../../ui/month-picker.js";

let newMonthSel = null;

/* ═══ TABS / PERÍODO ═══ */
export function renderTabs() {
  const am = sortPeriodKeys([...new Set([...getAvailablePeriods(), state.currentMonth])]);
  const combined = document.getElementById("dashboardPeriodSelect");
  if (combined) { combined.innerHTML = am.map(period => `<option value="${escapeAttribute(period)}">${escapeHtml(getPeriodLabel(period))}</option>`).join("") + '<option value="new">＋ Criar outro mês</option>'; combined.value = state.currentMonth; }
  const cy = getPeriodYear(state.currentMonth);
  const ys = [...new Set(am.map(getPeriodYear))].sort((a, b) => a - b);

  const yearSelect = document.getElementById("dashboardYearSelect");
  const monthSelect = document.getElementById("dashboardMonthSelect");
  const sidebarYear = document.getElementById("sidebarCurrentYear");
  const sidebarMonth = document.getElementById("sidebarCurrentMonth");
  if (sidebarYear) sidebarYear.textContent = String(cy);
  if (sidebarMonth) sidebarMonth.textContent = getPeriodMonth(state.currentMonth);
  if (yearSelect) {
    yearSelect.innerHTML = ys.map((year) => `<option value="${year}">${year}</option>`).join("");
    yearSelect.value = String(cy);
  }
  if (monthSelect) {
    const availableMonths = am.filter((period) => getPeriodYear(period) === cy);
    monthSelect.innerHTML = availableMonths.map((period) =>
      `<option value="${escapeAttribute(getPeriodMonth(period))}">${escapeHtml(getPeriodMonth(period))}</option>`
    ).join("");
    monthSelect.value = getPeriodMonth(state.currentMonth);
  }

  const opts = ys.map((y) => {
    const yo = am.filter((m) => getPeriodYear(m) === y)
      .map((m) => `<option value="${escapeAttribute(m)}"${m === state.currentMonth ? " selected" : ""}>${escapeHtml(getPeriodLabel(m))}</option>`)
      .join("");
    return `<optgroup label="${y}">${yo}</optgroup>`;
  }).join("");

  ["inputMonth", "returnMonth"].forEach((id) => {
    const el = document.getElementById(id);
    const previous = el?.value;
    if (el) { el.innerHTML = opts; if (am.includes(previous)) el.value = previous; }
  });
  syncMonthPickers();
}

export async function switchMonth(month) {
  try { await window.dashboard.ensurePeriod(month); } catch (error) { toastError(error.message); return; }
  state.currentMonth = month;
  saveNavigation();
  renderTabs();
  const im = document.getElementById("inputMonth");
  if (im) im.value = month;
  syncDateWithMonth();
  renderAll();
  window.dispatchEvent(new CustomEvent("dashboard:period-changed"));
}

export function switchDashboardPeriod(year, month) {
  const period = `${Number(year)}-${month}`;
  if (!getAvailablePeriods().includes(period)) return;
  return switchMonth(period);
}

/* ═══ MODAL DE MÊS ═══ */
export function openAddMonth() {
  newMonthSel = null;
  const cy = getPeriodYear(state.currentMonth);
  const yi = document.getElementById("periodYearInput");
  if (yi) yi.value = cy;
  refreshMonthPickerForYear();
  const m = document.getElementById("addMonthModal");
  if (m) openModal("addMonthModal");
}

export function refreshMonthPickerForYear() {
  const year = Number(
    document.getElementById("periodYearInput")?.value || getPeriodYear(state.currentMonth)
  );
  const existing = new Set(
    Object.keys(state.db)
      .filter((p) => getPeriodYear(p) === year)
      .map((p) => getPeriodMonth(p))
  );
  newMonthSel = null;
  const picker = document.getElementById("monthPicker");
  if (!picker) return;
  picker.innerHTML = ALL_MONTHS.map((month) => {
    const exists = existing.has(month);
    const isCur = exists && state.currentMonth === `${year}-${month}`;
    const cls = ["mbtn"];
    if (isCur) cls.push("sel");
    return `<button class="${cls.join(" ")}" data-picker-month="${month}" type="button" title="${exists ? "Ir para este mês" : "Criar este mês"}">${SHORT[month] || month}</button>`;
  }).join("");
}

export function selectMonth(month) {
  newMonthSel = month;
  document.querySelectorAll("#monthPicker .mbtn").forEach((b) =>
    b.classList.toggle("sel", b.dataset.pickerMonth === month)
  );
}

export function confirmAddMonth() {
  if (!newMonthSel) return toastError("Selecione um mês");
  const year = Number(
    document.getElementById("periodYearInput")?.value || getPeriodYear(state.currentMonth)
  );
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return toastError("Informe um ano entre 2000 e 2100.");
  const period = `${year}-${newMonthSel}`;
  if (!state.db[period]) state.db[period] = { days: [], returns: {} };
  state.currentMonth = period;
  saveState();
  closeModal("addMonthModal");
  renderTabs();
  renderAll();
  toastSuccess(`${getPeriodLabel(period)} criado`);
  window.dispatchEvent(new CustomEvent("dashboard:period-changed"));
}

