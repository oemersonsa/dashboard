/* ═══════════════════════════════════════════════════════════════
   features/sales/sales.entries.ui.js — lançamento de vendas
   Formulário do período, prévia, registro, desfazer e edição
   inline da tabela diária.
   ═══════════════════════════════════════════════════════════════ */

import {
  state, saveState, getPeriodMonth, getPeriodYear, getPeriodLabel,
  getMonthDays, parsePeriodKey, activePlatforms
} from "../../core/state.js";
import { R, escapeAttribute, parseMoney } from "../../core/format.js";
import { ALL_MONTHS } from "../../core/constants.js";
import { platformBadge } from "../../ui/icons.js";
import { toast, toastSuccess, toastError } from "../../ui/toast.js";
import { renderAll } from "./sales.dashboard.js";

/* ═══ SALE INPUTS ═══ */
let inputSignature = "";
let inputOwner = "";
let undoEntry = null;
const draftKey = () => `kanri-sales-draft:${state.auth?.username || ""}`;

export function renderSaleInputs() {
  const el = document.getElementById("saleInputs");
  if (!el) return;
  const signature = JSON.stringify([state.auth?.username, activePlatforms()]);
  if (signature === inputSignature) return;
  if (inputOwner !== state.auth?.username) {
    document.getElementById("inputDate").value = "";
    document.getElementById("saleEntryMode").value = "add";
    inputOwner = state.auth?.username;
  }
  inputSignature = signature;
  undoEntry = null;
  document.getElementById("undoSaleButton").hidden = true;
  document.getElementById("undoDailyEntryButton").hidden = true;
  el.innerHTML = '<div class="sales-column-labels" aria-hidden="true"><span>Plataforma</span><span>Vendas (R$)</span><span>Pedidos</span></div>' + activePlatforms().map(p => `
    <div class="sale-platform-row">
      <div class="sale-platform-name">${platformBadge(p)}</div>
      <div class="fg"><label class="flabel" for="sale_${escapeAttribute(p.key)}">Vendas (R$)</label>
      <input type="text" inputmode="decimal" class="finput" id="sale_${escapeAttribute(p.key)}" placeholder="0,00" aria-describedby="saleEntryError"></div>
      <div class="fg"><label class="flabel" for="orders_${escapeAttribute(p.key)}">Pedidos</label>
      <input type="number" inputmode="numeric" class="finput" id="orders_${escapeAttribute(p.key)}" placeholder="0" step="1" min="0" aria-describedby="saleEntryError"></div>
    </div>`).join("");
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey()) || "{}");
    for (const [id, value] of Object.entries(draft)) {
      const input = document.getElementById(id);
      if (input && (id.startsWith("sale_") || id.startsWith("orders_") || ["inputDate", "inputMonth", "saleEntryMode"].includes(id))) input.value = value;
    }
  } catch {}
}

export function persistSaleDraft() {
  const draft = {};
  document.querySelectorAll("#saleInputs input, #inputDate, #inputMonth, #saleEntryMode").forEach(input => { draft[input.id] = input.value; });
  sessionStorage.setItem(draftKey(), JSON.stringify(draft));
  renderEntryPreview();
}

function getEntryChanges() {
  const changes = {};
  for (const p of activePlatforms()) {
    for (const [id, key, orders] of [[`sale_${p.key}`, p.key, false], [`orders_${p.key}`, `orders_${p.key}`, true]]) {
      const input = document.getElementById(id);
      input?.removeAttribute("aria-invalid");
      if (!input?.value.trim()) continue;
      const value = orders ? Number(input.value) : parseMoney(input.value);
      if (!Number.isFinite(value) || value < 0 || (orders && !Number.isInteger(value))) {
        input.setAttribute("aria-invalid", "true");
        throw new Error(`${p.name}: informe ${orders ? "uma quantidade inteira de pedidos" : "um valor válido, como 1.234,56"}, maior ou igual a zero.`);
      }
      changes[key] = value;
    }
  }
  return changes;
}

function renderEntryPreview() {
  const el = document.getElementById("saleEntryPreview");
  const error = document.getElementById("saleEntryError");
  if (!el || !error) return;
  error.hidden = true;
  try {
    const date = document.getElementById("inputDate").value.split("-");
    const month = document.getElementById("inputMonth").value;
    const existing = state.db[month]?.days?.find(day => day.d === `${date[2]}/${date[1]}`) || {};
    const changes = getEntryChanges();
    const adding = document.getElementById("saleEntryMode").value === "add";
    const active = activePlatforms();
    const result = key => key in changes ? (adding ? Number(existing[key] || 0) : 0) + changes[key] : Number(existing[key] || 0);
    el.innerHTML = `<table><thead><tr><th>Plataforma</th><th>Atual</th><th>Após lançamento</th></tr></thead><tbody>${active.map(p => `<tr><td>${platformBadge(p)}</td><td>${R(Number(existing[p.key] || 0))}</td><td><strong>${R(result(p.key))}</strong></td></tr>`).join("")}</tbody></table><div class="entry-summary"><div><span>Total de vendas do dia</span><strong>${R(active.reduce((sum, p) => sum + result(p.key), 0))}</strong></div><div><span>Pedidos do dia</span><strong>${active.reduce((sum, p) => sum + result(`orders_${p.key}`), 0)}</strong></div></div>${Object.keys(changes).length ? "" : '<p class="card-sub">Preencha vendas ou pedidos para conferir o resultado antes de registrar.</p>'}`;
  } catch (err) { error.textContent = err.message; error.hidden = false; el.replaceChildren(); }
}

export function syncDateWithMonth() {
  const m = document.getElementById("inputMonth")?.value || state.currentMonth;
  const di = document.getElementById("inputDate");
  if (!di) return;

  const p = parsePeriodKey(m);
  const mi = ALL_MONTHS.indexOf(p.month);
  if (mi < 0) return;

  const today = new Date();
  const d = Math.min(today.getDate(), getMonthDays(m));
  const suggested = `${p.year}-${String(mi + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const prefix = `${p.year}-${String(mi + 1).padStart(2, "0")}-`;
  di.min = `${prefix}01`;
  di.max = `${prefix}${getMonthDays(m)}`;
  if (!di.value.startsWith(prefix)) di.value = suggested;
  renderEntryPreview();
}

async function addSale() {
  const button = document.getElementById("registerSaleButton");
  if (button.disabled) return;
  button.disabled = true;
  try {
  const mEl = document.getElementById("inputMonth");
  const dEl = document.getElementById("inputDate");
  if (!mEl || !dEl) return;

  const month = mEl.value;
  const dateValue = dEl.value;
  if (!dateValue) return toastError("Selecione a data");

  const parts = dateValue.split("-");
  const smi = ALL_MONTHS.indexOf(getPeriodMonth(month));
  const sy = getPeriodYear(month);
  if (smi < 0) return toastError("Mês inválido");
  if (Number(parts[0]) !== sy || Number(parts[1]) !== smi + 1) {
    syncDateWithMonth();
    return toast("A data foi ajustada para o período selecionado");
  }

  try { await window.dashboard.ensureHistory([month]); } catch (error) { return toastError(error.message); }
  if (!state.db[month]) state.db[month] = { days: [], returns: {} };
  const label = `${parts[2]}/${parts[1]}`;
  let changes;
  try { changes = getEntryChanges(); } catch (error) { renderEntryPreview(); return toastError(error.message); }
  if (!Object.keys(changes).length) return toastError("Preencha ao menos um valor ou quantidade de pedidos");
  const ei = state.db[month].days.findIndex(d => d.d === label);
  const before = ei >= 0 ? structuredClone(state.db[month].days[ei]) : null;
  const entry = before ? { ...before } : { d: label };
  const adding = document.getElementById("saleEntryMode").value === "add";
  for (const [key, value] of Object.entries(changes)) entry[key] = adding ? Math.round((Number(entry[key] || 0) + value) * 100) / 100 : value;
  if (ei >= 0) state.db[month].days[ei] = entry;
  else state.db[month].days.push(entry);
  state.db[month].days.sort((a, b) => Number(a.d.slice(0, 2)) - Number(b.d.slice(0, 2)));
  undoEntry = { owner: state.auth?.username, month, label, before, after: structuredClone(entry) };
  document.getElementById("undoSaleButton").hidden = false;
  document.getElementById("undoDailyEntryButton").hidden = false;

  saveState();
  if (month === state.currentMonth) renderAll();
  clearSale();
  toastSuccess(`Vendas registradas em ${getPeriodLabel(month)}`);
  } finally { button.disabled = false; }
}

function undoLastEntry() {
  if (!undoEntry || undoEntry.owner !== state.auth?.username) return;
  const { month, label, before, after } = undoEntry;
  const days = state.db[month]?.days;
  const index = days?.findIndex(day => day.d === label);
  if (index === undefined || index < 0 || JSON.stringify(days[index]) !== JSON.stringify(after)) return toastError("Esse lançamento mudou desde a última edição. Confira os valores antes de alterar.");
  if (before) days[index] = before;
  else days.splice(index, 1);
  undoEntry = null;
  document.getElementById("undoSaleButton").hidden = true;
  document.getElementById("undoDailyEntryButton").hidden = true;
  saveState(); renderAll(); renderEntryPreview(); toastSuccess("Alteração desfeita");
}

function clearSale() {
  state.platforms.forEach((p) => {
    const e = document.getElementById(`sale_${p.key}`);
    if (e) e.value = "";
    const o = document.getElementById(`orders_${p.key}`);
    if (o) o.value = "";
  });
  persistSaleDraft();
}

function updateCell(di, key, el) {
  const rv = parseMoney(el.value ?? el.textContent);
  if (!Number.isFinite(rv) || rv < 0) {
    el.setAttribute("aria-invalid", "true");
    toastError("Informe um valor válido, como 1.234,56, maior ou igual a zero.");
    return;
  }
  const isOrder = key === "orders" || key.startsWith("orders_");
  if (isOrder && !Number.isInteger(rv)) return toastError("Informe uma quantidade inteira de pedidos.");
  const v = isOrder ? Math.max(0, Math.round(rv)) : rv;
  if (Number(state.db[state.currentMonth].days[di][key] || 0) === v) return;
  el.removeAttribute("aria-invalid");
  const before = structuredClone(state.db[state.currentMonth].days[di]);
  state.db[state.currentMonth].days[di][key] = v;
  undoEntry = { owner: state.auth?.username, month: state.currentMonth, label: before.d, before, after: structuredClone(state.db[state.currentMonth].days[di]) };
  document.getElementById("undoSaleButton").hidden = false;
  document.getElementById("undoDailyEntryButton").hidden = false;
  saveState();
  renderAll();
  toastSuccess("Valor atualizado");
}
/* ═══ BIND DE EVENTOS DO FORMULÁRIO ═══ */
export function bindEntryEvents() {
  document.querySelectorAll("#saleInputs, #inputDate, #inputMonth, #saleEntryMode").forEach(el => {
    el.addEventListener("input", persistSaleDraft);
    el.addEventListener("change", persistSaleDraft);
  });
  document.getElementById("undoSaleButton")?.addEventListener("click", undoLastEntry);
  document.getElementById("undoDailyEntryButton")?.addEventListener("click", undoLastEntry);
  document.getElementById("registerSaleButton")?.addEventListener("click", addSale);
  document.getElementById("clearSaleButton")?.addEventListener("click", clearSale);

  const dt = document.getElementById("dailyDetailsTable");
  if (dt) {
    dt.addEventListener("focusin", (e) => {
      const cell = e.target.closest(".ceditable");
      if (!cell) return;
      cell.dataset.originalValue = cell.value;
      cell.select();
    });
    dt.addEventListener("keydown", event => {
      const cell = event.target.closest(".ceditable");
      if (!cell) return;
      if (event.key === "Escape" && cell.value !== cell.dataset.originalValue) { event.preventDefault(); event.stopPropagation(); cell.value = cell.dataset.originalValue; cell.blur(); }
      if (event.key === "Enter") { event.preventDefault(); cell.blur(); }
    });
    dt.addEventListener("blur", (e) => {
      const cell = e.target.closest(".ceditable");
      if (!cell) return;
      updateCell(Number(cell.dataset.dayIndex), cell.dataset.platformKey, cell);
    }, true);
  }
}
