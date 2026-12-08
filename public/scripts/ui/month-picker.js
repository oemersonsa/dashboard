/* ═══════════════════════════════════════════════════════════════
   ui/month-picker.js — seletor de mês/ano em grade
   Substitui visualmente os <select> de período por um popover com
   ano + grade de meses, mantendo o select original para a lógica
   existente (value + evento change).
   ═══════════════════════════════════════════════════════════════ */

import { ALL_MONTHS, SHORT } from "../core/constants.js";
import { escapeAttribute, escapeHtml } from "../core/format.js";

const TARGET_IDS = [
  "dashboardPeriodSelect",
  "inputMonth",
  "returnMonth",
  "salesImportPeriod",
  "mobilePeriodSelect",
  "analyticsRange",
  "analyticsBaseline"
];

const enhanced = new WeakMap();
const enhancedSelects = new Set();

let popover = null;
let yearSelect = null;
let grid = null;
let extras = null;
let createButton = null;
let openSelect = null;
let openTrigger = null;
let viewYear = null;
let years = [];

const isPeriod = (value) => /^\d{4}-/.test(String(value || ""));
const periodYear = (value) => Number(String(value).slice(0, 4));

function periodOptions(select) {
  return [...select.options].map((option) => option.value).filter(isPeriod);
}

function hasCreateOption(select) {
  return [...select.options].some((option) => option.value === "new");
}

function formatLabel(select) {
  const option = select.selectedOptions?.[0];
  if (option) return option.textContent.trim();
  return "Selecionar mês";
}

function syncLabel(select) {
  const record = enhanced.get(select);
  if (!record) return;
  const label = record.trigger.querySelector(".mp-label");
  if (label) label.textContent = formatLabel(select);
  record.trigger.disabled = select.disabled;
}

export function syncMonthPickers() {
  enhancedSelects.forEach((select) => {
    if (!select.isConnected) {
      enhancedSelects.delete(select);
      return;
    }
    syncLabel(select);
  });
}

/* ═══ Popover compartilhado ═══ */
function ensurePopover() {
  if (popover) return popover;

  popover = document.createElement("div");
  popover.className = "mp-popover";
  popover.hidden = true;
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", "Selecionar mês");
  popover.innerHTML = `
    <div class="mp-head">
      <button class="mp-year-step" type="button" data-mp-year-step="-1" aria-label="Ano anterior">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>
      </button>
      <label class="mp-year-wrap"><span>Ano</span><select class="mp-year" aria-label="Ano do período"></select></label>
      <button class="mp-year-step" type="button" data-mp-year-step="1" aria-label="Próximo ano">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
      </button>
    </div>
    <div class="mp-grid" role="group" aria-label="Meses"></div>
    <div class="mp-extras" role="group" aria-label="Anos e atalhos" hidden></div>
    <button class="mp-create" type="button" hidden>＋ Criar outro mês</button>
  `;
  document.body.appendChild(popover);

  yearSelect = popover.querySelector(".mp-year");
  grid = popover.querySelector(".mp-grid");
  extras = popover.querySelector(".mp-extras");
  createButton = popover.querySelector(".mp-create");

  grid.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mp-month]");
    if (!button || button.disabled || !openSelect) return;
    chooseValue(`${viewYear}-${button.dataset.mpMonth}`);
  });

  extras.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mp-value]");
    if (!button || !openSelect) return;
    chooseValue(button.dataset.mpValue);
  });

  yearSelect.addEventListener("change", () => {
    viewYear = Number(yearSelect.value);
    renderMonths();
    updateYearSteps();
  });

  popover.querySelectorAll("[data-mp-year-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const direction = Number(button.dataset.mpYearStep);
      const index = years.indexOf(viewYear);
      const next = years[index + direction];
      if (next === undefined) return;
      viewYear = next;
      yearSelect.value = String(viewYear);
      renderMonths();
      updateYearSteps();
    });
  });

  createButton.addEventListener("click", () => {
    if (!openSelect) return;
    const select = openSelect;
    closePopover();
    select.value = "new";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

  document.addEventListener("pointerdown", (event) => {
    if (!openSelect) return;
    if (popover.contains(event.target) || openTrigger?.contains(event.target)) return;
    closePopover();
  }, true);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openSelect) {
      event.preventDefault();
      closePopover(true);
    }
  });

  window.addEventListener("resize", positionPopover);
  window.addEventListener("scroll", positionPopover, true);

  return popover;
}

function closePopover(restoreFocus = false) {
  if (!openSelect) return;
  const trigger = openTrigger;
  openSelect = null;
  openTrigger = null;
  if (popover) popover.hidden = true;
  trigger?.classList.remove("is-open");
  trigger?.setAttribute("aria-expanded", "false");
  if (restoreFocus) trigger?.focus();
}

function positionPopover() {
  if (!popover || !openTrigger || popover.hidden) return;
  const rect = openTrigger.getBoundingClientRect();
  const gap = 8;
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;

  let left = rect.left;
  if (left + width > window.innerWidth - 12) left = Math.max(12, rect.right - width);
  let top = rect.bottom + gap;
  if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - gap);

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function updateYearSteps() {
  const index = years.indexOf(viewYear);
  popover.querySelectorAll("[data-mp-year-step]").forEach((button) => {
    const direction = Number(button.dataset.mpYearStep);
    const next = years[index + direction];
    button.disabled = next === undefined;
  });
}

function renderMonths() {
  if (!openSelect) return;
  const available = new Set(periodOptions(openSelect));
  grid.innerHTML = ALL_MONTHS.map((month) => {
    const period = `${viewYear}-${month}`;
    const exists = available.has(period);
    const selected = openSelect.value === period;
    return `<button type="button" class="mp-month${selected ? " is-selected" : ""}" data-mp-month="${month}" aria-pressed="${selected}"${exists ? "" : " disabled"}>${(SHORT[month] || month).toUpperCase()}</button>`;
  }).join("");
}

function extraOptions(select) {
  return [...select.options].filter((option) => !isPeriod(option.value) && option.value !== "new");
}

function renderExtras() {
  if (!openSelect) return;
  const options = extraOptions(openSelect);
  extras.innerHTML = options.map((option) => {
    const selected = openSelect.value === option.value;
    return `<button type="button" class="mp-extra${selected ? " is-selected" : ""}" data-mp-value="${escapeAttribute(option.value)}" aria-pressed="${selected}">${escapeHtml(option.textContent)}</button>`;
  }).join("");
  extras.hidden = !options.length;
  extras.classList.toggle("is-single", options.length === 1);
}

function openPopover(select, trigger) {
  ensurePopover();
  closePopover();

  openSelect = select;
  openTrigger = trigger;
  const selected = select.value;
  const periods = periodOptions(select);
  years = [...new Set(periods.map(periodYear))].sort((a, b) => a - b);
  if (isPeriod(selected) && !years.includes(periodYear(selected))) {
    years.push(periodYear(selected));
    years.sort((a, b) => a - b);
  }
  if (!years.length) years.push(new Date().getFullYear());

  viewYear = isPeriod(selected) ? periodYear(selected) : years.at(-1);
  yearSelect.innerHTML = years.map((year) => `<option value="${year}">${year}</option>`).join("");
  yearSelect.value = String(viewYear);
  createButton.hidden = !hasCreateOption(select);

  renderMonths();
  renderExtras();
  updateYearSteps();
  syncLabel(select);

  trigger.classList.add("is-open");
  trigger.setAttribute("aria-expanded", "true");
  popover.hidden = false;
  positionPopover();

  requestAnimationFrame(() => {
    if (!openSelect) return;
    const target = grid.querySelector(".mp-month.is-selected:not(:disabled)")
      || extras.querySelector(".mp-extra.is-selected")
      || grid.querySelector(".mp-month:not(:disabled)")
      || extras.querySelector(".mp-extra")
      || grid.querySelector(".mp-month");
    target?.focus({ preventScroll: true });
  });
}

function chooseValue(value) {
  if (!openSelect) return;
  const select = openSelect;
  const option = [...select.options].find((item) => item.value === value);
  if (!option) return;
  closePopover();
  select.value = value;
  syncLabel(select);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/* ═══ Aprimoramento do select ═══ */
export function enhanceMonthSelect(select) {
  if (!select || enhanced.has(select)) return;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "mp-trigger";
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "Selecionar mês");
  trigger.innerHTML = '<span class="mp-label"></span><span class="mp-caret" aria-hidden="true"></span>';

  if (select.id) {
    trigger.id = `${select.id}Picker`;
    const label = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
    if (label) label.htmlFor = trigger.id;
  }

  select.classList.add("mp-native");
  select.setAttribute("aria-hidden", "true");
  select.tabIndex = -1;
  select.parentNode.insertBefore(trigger, select.nextSibling);

  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (openSelect === select) closePopover();
    else openPopover(select, trigger);
  });

  select.addEventListener("change", () => syncLabel(select));
  new MutationObserver(() => syncLabel(select)).observe(select, { childList: true });

  enhanced.set(select, { trigger });
  enhancedSelects.add(select);
  syncLabel(select);
}

export function initMonthPickers() {
  TARGET_IDS.forEach((id) => {
    const select = document.getElementById(id);
    if (select) enhanceMonthSelect(select);
  });
}
