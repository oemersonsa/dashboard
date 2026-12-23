import { apiRequest } from "../../core/api.js";
import { state, saveState, normalizePricingProfile, getAvailablePeriods, getPeriodLabel, parsePeriodKey, getPeriodYear } from "../../core/state.js";
import { ALL_MONTHS } from "../../core/constants.js";
import { enhanceMonthSelect, syncMonthPickers } from "../../ui/month-picker.js";
import { MARKETPLACE_PRICING_PRESETS } from "../../core/constants.js";
import { parseMoney } from "../../core/format.js";
import { platformMatchesMarketplace } from "../sales/sales-sheet.calc.js";
import { toastSuccess, toastError } from "../../ui/toast.js";
import { platformIcon } from "../../ui/icons.js";

const BASE = "/api/order-margins";
const fields = {
  productCostCents: "Custo total dos produtos", packagingCents: "Embalagem", taxCents: "Impostos",
  otherCents: "Outros custos", feeOverrideCents: "Tarifa do pedido — ajuste opcional",
  shippingOverrideCents: "Frete — ajuste opcional", adsCents: "Ads — ajuste opcional",
  affiliateCents: "Programa de afiliados — ajuste opcional", productRefundCents: "Reembolso dos produtos"
};
const missingLabels = { productCostCents: "produto", packagingCents: "embalagem", taxCents: "impostos", otherCents: "outros custos",
  feeCents: "tarifa", shippingCents: "frete", adsCents: "ads", affiliateCents: "afiliados", productRefundCents: "reembolso dos produtos",
  review: "conferência dos custos", returnInProgress: "devolução em andamento (aguardando o desfecho)", charges: "despesas selecionadas" };
const sourceLabels = { manual: "Informado por você", billing: "Planilha", order: "Planilha", shipment: "Planilha", allocated: "Planilha",
  sku: "Cadastro do produto", platform: "Estimativa da plataforma", flex: "Flex do Mercado Livre", none: "Sem custo", "included-in-fee": "Inclusos na tarifa da planilha" };
const statusLabels = { paid: "Pago", cancelled: "Cancelado" };
const marketplaceLabels = { "mercado livre": "Mercado Livre", shein: "Shein", tiktok: "TikTok", nuvemshop: "Nuvemshop", magalu: "Magalu", shopee: "Shopee" };
const errors = {
  om_invalid_order: "A planilha gerou pedidos com campos inválidos. Confira o arquivo e tente novamente.",
  om_empty_import: "Nenhum pedido válido foi encontrado para importar.",
  om_invalid_date_range: "Escolha um intervalo válido de até 367 dias.",
  om_invalid_filters: "Confira os filtros informados.",
  om_range_too_large: "Há muitos pedidos neste intervalo. Reduza o período ou use a busca.",
  om_invalid_costs: "Confira os custos: use valores positivos ou zero. Campos vazios ficam pendentes ou usam o valor da planilha, da plataforma ou do produto.",
  om_cost_conflict: "Os custos deste pedido mudaram em outra sessão. Descarte o rascunho e abra o pedido novamente antes de salvar.",
  om_order_not_found: "Pedido não encontrado no servidor. Ele pode ter sido excluído ou a importação não foi concluída. Reimporte a planilha e tente novamente.",
  not_found: "O servidor não encontrou este pedido (404). Verifique se o sistema está atualizado, reimporte a planilha e tente novamente.",
  unauthorized: "Sessão expirada. Entre novamente na conta e tente novamente.",
  too_many_requests: "Limite de consultas atingido. Aguarde um minuto e tente novamente."
};
// Traduz o motivo real da falha (código do servidor, status HTTP ou erro de
// rede) em mensagem legível, em vez de um genérico "tente novamente".
function formatError(error) {
  const code = String(error?.message || "");
  if (errors[code]) return errors[code];
  const failed = code.match(/^backend_request_failed_(\d+)$/);
  if (failed) {
    const statusCode = failed[1];
    if (statusCode === "404") return "O servidor não encontrou o pedido (404). Ele pode ter sido excluído ou a importação não foi concluída. Reimporte a planilha e tente novamente.";
    if (statusCode === "401") return errors.unauthorized;
    if (statusCode === "413") return "A requisição é grande demais para o servidor (413). Importe um período menor por vez.";
    if (statusCode === "429") return errors.too_many_requests;
    if (Number(statusCode) >= 500) return `Erro interno do servidor (${statusCode}). Tente novamente em instantes; se repetir, avise o suporte.`;
    return `A requisição falhou no servidor (${statusCode}). Tente novamente.`;
  }
  if (!error?.status && /fetch|network|load failed/i.test(code)) {
    return `Sem conexão com o servidor. Verifique sua internet e tente novamente.${code && code !== "Failed to fetch" ? ` (detalhe: ${code})` : ""}`;
  }
  if (code && code.length <= 90) return `Não foi possível concluir a operação (${code}). Tente novamente.`;
  return "Não foi possível concluir a operação. Tente novamente.";
}
let owner = "", busy = false, bound = false, offset = 0, next = null, selected = null, dirty = false, productsExpanded = true;
let pendingImports = [];

const el = id => document.getElementById(id);
const money = value => value === null || value === undefined ? "Pendente" : (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const percent = value => value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dateText = value => new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
function dateLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { day: "—", time: "" };
  const parts = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).formatToParts(date).map(part => [part.type, part.value]));
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return { day: `${parts.day || ""} ${(parts.month || "").replace(/\./g, "")}`.trim(), time: parts.minute ? `${hour}:${parts.minute}` : "" };
}
const platformByKey = key => (state.platforms || []).find(platform => platform.key === key);
function platformLabelOf(order) {
  return order?.shopName || platformByKey(order?.platformKey)?.name || marketplaceLabels[order?.platformKey] || order?.platformKey || "Mercado Livre";
}
function orderPath(order) {
  const key = encodeURIComponent(order?.platformKey || "mercado-livre");
  return `${BASE}/${key}/${encodeURIComponent(order?.id || "")}`;
}
function status(text) { el("orderMarginNotice").textContent = text; }
function controls() {
  el("dashboard-panel-orders").setAttribute("aria-busy", String(busy));
  el("dashboard-panel-orders").querySelectorAll("button, input, select, textarea").forEach(input => { input.disabled = busy; });
  el("orderMarginPrevious").disabled = busy || offset === 0;
  el("orderMarginNext").disabled = busy || next === null;
  el("orderMarginImport").disabled = busy;
  el("orderMarginClear").disabled = busy;
}
async function run(action) {
  if (busy) return;
  const requestedOwner = owner;
  busy = true; controls();
  try { await action(requestedOwner); }
  catch (error) { if (state.auth?.username === requestedOwner) { const text = formatError(error); status(text); toastError(text); } }
  finally { busy = false; controls(); if (requestedOwner !== owner) void run(load); }
}
function active(user) { return user === owner && user === state.auth?.username; }
async function flushState() {
  try { await window.dashboard?.saveNow?.(); } catch { /* o sync em segundo plano continua tentando */ }
}
function input() {
  const range = rangeDates();
  return { from: range.from, to: range.to,
    q: "", status: el("orderMarginStatus").value, margin: el("orderMarginFilter").value,
    sort: el("orderMarginSort")?.value || "date",
    platform: el("orderMarginPlatform")?.value || "all" };
}
const isoDayOf = date => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
function currentPeriodKey() {
  const [year, month] = isoDayOf(new Date()).split("-");
  return `${year}-${ALL_MONTHS[Number(month) - 1]}`;
}
const pad2 = value => String(value).padStart(2, "0");
function rangeDates() {
  const value = el("orderMarginRange")?.value || currentPeriodKey();
  const today = new Date();
  const todayKey = isoDayOf(today);
  if (value === "custom") return { from: el("orderMarginFrom")?.value || "", to: el("orderMarginTo")?.value || "" };
  if (/^year-\d{4}$/.test(value)) {
    const year = Number(value.slice(5));
    return { from: `${year}-01-01`, to: year === today.getFullYear() ? todayKey : `${year}-12-31` };
  }
  if (/^\d+$/.test(value)) {
    const days = Math.max(1, Number(value));
    return { from: isoDayOf(new Date(today.getTime() - (days - 1) * 86400000)), to: todayKey };
  }
  const { year, month } = parsePeriodKey(value);
  const index = ALL_MONTHS.indexOf(month);
  const from = `${year}-${pad2(index + 1)}-01`;
  const isCurrentMonth = year === today.getFullYear() && index === today.getMonth();
  const to = isCurrentMonth ? todayKey : `${year}-${pad2(index + 1)}-${pad2(new Date(year, index + 1, 0).getDate())}`;
  return { from, to };
}
function syncRangeOptions() {
  const select = el("orderMarginRange");
  if (!select) return;
  const currentYear = new Date().getFullYear();
  const years = [...new Set([currentYear, currentYear - 1, currentYear - 2, ...getAvailablePeriods().map(getPeriodYear).filter(year => Number.isFinite(year) && year > 1900)])].sort((a, b) => b - a);
  const monthsGroup = el("orderMarginRangeMonths");
  if (monthsGroup) {
    const options = years.flatMap(year => ALL_MONTHS.map(month => {
      const value = `${year}-${month}`;
      return `<option value="${value}">${getPeriodLabel(value)}</option>`;
    })).join("");
    if (monthsGroup.innerHTML !== options) monthsGroup.innerHTML = options;
  }
  const yearsGroup = el("orderMarginRangeYears");
  if (yearsGroup) {
    const options = years.map(year => `<option value="year-${year}">Ano ${year}</option>`).join("");
    if (yearsGroup.innerHTML !== options) yearsGroup.innerHTML = options;
  }
  if (![...select.options].some(option => option.value === select.value)) select.value = currentPeriodKey();
}
function syncCustomVisibility() {
  const custom = el("orderMarginCustomDates");
  if (custom) custom.hidden = el("orderMarginRange")?.value !== "custom";
}
let taxDirty = false;
function syncTaxField() {
  const field = el("orderMarginTaxRate");
  const platformEl = el("orderMarginPlatform");
  if (!field || !platformEl) return;
  // Sem plataforma específica, o Aplicar vale para todas as plataformas.
  field.disabled = busy;
  const applyBtn = el("orderMarginTaxApply");
  if (applyBtn) applyBtn.disabled = busy;
  field.placeholder = "Imposto padrão";
  const key = platformEl.value;
  if (key && key !== "all" && !taxDirty) field.value = formatDecimal(profileFor(key)?.taxRate);
}
async function applyToolbarTax(user) {
  const field = el("orderMarginTaxRate");
  if (!field) return false;
  const key = el("orderMarginPlatform")?.value || "all";
  const raw = field.value.trim().replace(/%\s*$/, "").trim();
  const parsed = raw ? parseMoney(raw) : null;
  if (!raw || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    const text = "Informe o imposto padrão: percentual entre 0 e 100.";
    status(text); toastError(text);
    return false;
  }
  const platformName = key === "all" ? "todas as plataformas" : (platformByKey(key)?.name || key);
  const targetKeys = key === "all"
    ? (state.platforms || []).map(platform => platform.key).filter(Boolean)
    : [key];
  for (const targetKey of targetKeys) {
    const profile = profileFor(targetKey);
    if (!profile) continue;
    profile.taxRate = parsed;
    profile.sourceType = "custom";
    profile.lastReviewedAt = "";
    state.pricing.profiles[targetKey] = profile;
  }
  saveState();
  taxDirty = false;
  if (key !== "all" && el("orderMarginProfilePlatform")?.value === key && el("orderProfileTaxRate")) el("orderProfileTaxRate").value = formatDecimal(parsed);
  // Todos os pedidos (sem limitar ao período do seletor): a API aceita
  // intervalos de até 367 dias, então percorre ano a ano.
  let applied = 0;
  const currentYear = new Date().getFullYear();
  for (let year = currentYear; year >= currentYear - 9; year -= 1) {
    const from = `${year}-01-01`;
    const to = year === currentYear ? isoDayOf(new Date()) : `${year}-12-31`;
    let pageOffset = 0;
    for (;;) {
      const data = await apiRequest(`${BASE}?${new URLSearchParams({ from, to, q: "", status: "all", margin: "all", sort: "date", platform: key, offset: pageOffset })}`);
      if (!active(user)) return false;
      for (const item of data.records) {
        if (!item.calculation?.eligible) continue;
        const taxCents = Math.round(item.order.grossCents * parsed / 100);
        const details = await apiRequest(orderPath(item.order));
        if (!active(user)) return false;
        const base = details.settings || {};
        await apiRequest(`${orderPath(item.order)}/costs`, { method: "POST", body: JSON.stringify({
          costs: {
            productCostCents: base.productCostCents ?? null,
            packagingCents: base.packagingCents ?? null,
            taxCents,
            otherCents: base.otherCents ?? null,
            feeOverrideCents: base.feeOverrideCents ?? null,
            shippingOverrideCents: base.shippingOverrideCents ?? null,
            productRefundCents: base.productRefundCents ?? null,
            adsCents: base.adsCents ?? null,
            affiliateCents: base.affiliateCents ?? null,
            reviewed: base.reviewed === true,
            note: base.note || "",
            includedChargeIds: [],
            itemAssociations: base.itemAssociations || {}
          },
          expectedUpdatedAt: details.updatedAt
        }) });
        applied += 1;
        status(`Aplicando imposto padrão… ${applied} pedido(s) atualizado(s).`);
      }
      if (data.nextOffset === null || data.nextOffset === undefined) break;
      pageOffset = data.nextOffset;
    }
  }
  await flushState();
  await load(user);
  toastSuccess(`Imposto de ${formatDecimal(parsed)}% aplicado a ${applied} pedido(s) de ${platformName}.`);
  return true;
}
function cell(row, text, className = "") { const td = document.createElement("td"); td.textContent = text; td.className = className; row.append(td); return td; }
function summaryCard(label, value, sub) {
  const card = document.createElement("div"); card.className = "order-summary-item";
  const title = document.createElement("span"); title.textContent = label;
  const number = document.createElement("strong"); number.textContent = value;
  const help = document.createElement("small"); help.textContent = sub;
  card.append(title, number, help); return card;
}
async function load(user) {
  status("Consultando os pedidos importados…");
  const data = await apiRequest(`${BASE}?${new URLSearchParams({ ...input(), offset })}`);
  if (!active(user)) return;
  next = data.nextOffset;
  const s = data.summary;
  el("orderMarginKpis").replaceChildren(
    summaryCard("Receita líquida apurada", money(s.netSalesCents ?? s.salesCents), "bruta " + money(s.salesCents)),
    summaryCard("Lucro de contribuição", money(s.profitCents), s.calculated + " pedidos apurados"),
    summaryCard("Margem média", percent(s.marginPercent), "lucro ÷ receita líquida"),
    summaryCard("Pedidos com prejuízo", String(s.lossCount ?? 0), "resultado negativo"),
    summaryCard("Abaixo da meta", String(s.belowGoalCount ?? 0), "margem abaixo da meta"),
    summaryCard("Aguardando apuração", String(s.pending), "custos pendentes")
  );
  const body = el("orderMarginRows"); body.replaceChildren();
  const countEl = el("orderMarginCount");
  if (countEl) countEl.textContent = data.total === 1 ? "1 venda" : data.total + " vendas";
  for (const item of data.records) {
    const { order: o, calculation: c } = item;
    const cancelled = !c.eligible;
    const row = document.createElement("tr");
    if (cancelled) row.className = "is-cancelled";

    const { day, time } = dateLabel(o.dateCreated);
    const dateCell = cell(row, "", "order-date");
    const dayEl = document.createElement("span"); dayEl.className = "order-date-day"; dayEl.textContent = day;
    const timeEl = document.createElement("span"); timeEl.className = "order-date-time"; timeEl.textContent = time;
    dateCell.append(dayEl, timeEl);

    const stateText = cancelled
      ? (o.status === "cancelled" ? "Cancelado" : "Fora do cálculo")
      : !c.ready
        ? (o.returnState === "in_progress" ? "Aguardando apuração — devolução em andamento" : "Aguardando apuração")
        : c.profitCents < 0 ? "Prejuízo" : c.belowGoal ? "Apurado · abaixo da meta" : c.reviewed === false ? "Apurado · não conferido" : "Apurado";

    const orderCell = document.createElement("td"); orderCell.className = "order-ref-cell";
    const head = document.createElement("div"); head.className = "order-ref-head";
    const icon = document.createElement("span"); icon.className = "order-platform-icon";
    icon.innerHTML = platformIcon(platformByKey(o.platformKey) || { key: o.platformKey, name: platformLabelOf(o), color: "#2563eb" });
    const idBtn = document.createElement("button");
    idBtn.type = "button"; idBtn.className = "order-id-btn"; idBtn.textContent = "#" + o.id;
    idBtn.setAttribute("aria-label", "Analisar pedido " + o.id);
    idBtn.addEventListener("click", () => void run(async user => {
      if (dirty) { status("Salve ou descarte as alterações do pedido aberto antes de analisar outro."); return; }
      let details;
      try { details = await apiRequest(orderPath(o)); }
      catch (error) {
        if (active(user)) showDetailError(o, formatError(error));
        return;
      }
      if (!active(user)) return;
      renderDetail(details);
      el("orderMarginDetail").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    head.append(icon, idBtn);
    const platformLine = document.createElement("span"); platformLine.className = "order-platform-line"; platformLine.textContent = platformLabelOf(o);
    const statusLine = document.createElement("span");
    statusLine.className = "order-status-line" + (!c.ready && !cancelled ? " is-pending" : "");
    statusLine.textContent = stateText;
    if (cancelled && o.statusText && o.statusText !== stateText) statusLine.title = o.statusText;
    else if (!c.ready && c.missing?.length) statusLine.title = "Falta conferir: " + c.missing.map(field => missingLabels[field] || field).join(", ");
    orderCell.append(head, platformLine, statusLine);
    row.append(orderCell);

    const prodCell = cell(row, "", "order-products");
    const qty = document.createElement("span"); qty.className = "order-qty";
    qty.textContent = o.items.reduce((sum, p) => sum + (p.quantity || 1), 0) + " unid.";
    prodCell.append(qty);
    for (const p of o.items) {
      const line = document.createElement("span"); line.className = "order-item-line";
      line.textContent = p.quantity + " × " + p.title + (p.sku ? " · " + p.sku : "");
      prodCell.append(line);
    }

    cell(row, money(o.grossCents), "order-number order-gross");

    const feeCell = cell(row, cancelled ? "—" : money(c.costs.feeCents), "order-number");
    if (!cancelled && c.costs.feeCents !== null && c.costs.feeCents !== undefined && c.sources?.fee === "platform") {
      const sub = document.createElement("small"); sub.className = "order-cost-sub"; sub.textContent = "estimado";
      feeCell.append(sub);
    }
    cell(row, cancelled ? "—" : money(c.costs.shippingCents), "order-number");
    cell(row, cancelled ? "—" : money(c.costs.productCostCents), "order-number");

    const tax = c.costs.taxCents, pack = c.costs.packagingCents;
    const taxKnown = tax !== null && tax !== undefined, packKnown = pack !== null && pack !== undefined;
    const impCell = cell(row, "", "order-number");
    if (cancelled) impCell.textContent = "—";
    else if (!taxKnown && !packKnown) impCell.textContent = "Pendente";
    else if (taxKnown && packKnown) impCell.textContent = money(tax + pack);
    else {
      impCell.textContent = money(taxKnown ? tax : pack);
      const sub = document.createElement("small"); sub.className = "order-cost-sub";
      sub.textContent = taxKnown ? "sem embalagem" : "sem imposto";
      impCell.append(sub);
    }

    cell(row, cancelled ? "—" : money(c.profitCents),
      "order-number order-profit" + (!c.ready && !cancelled ? " is-pending" : "") + (c.profitCents < 0 && !cancelled ? " margin-negative" : ""));

    const marginCell = cell(row, "", "order-number");
    const pill = document.createElement("span");
    const marginValue = cancelled ? null : c.marginPercent;
    pill.className = "order-margin-pill" + (marginValue === null || marginValue === undefined ? " is-pending" : marginValue < 0 ? " is-negative" : "");
    pill.textContent = cancelled ? "—" : percent(c.marginPercent);
    marginCell.append(pill);

    body.append(row);
  }
  if (!data.records.length) { const row = document.createElement("tr"); cell(row, "Nenhum pedido encontrado. Importe a planilha ou ajuste os filtros.").colSpan = 10; body.append(row); }
  el("orderMarginPage").textContent = data.total + " pedidos · página " + (offset / 50 + 1);
  syncTaxField();
  status(data.importedAt ? `Planilha importada em ${new Date(data.importedAt).toLocaleString("pt-BR")}. Os indicadores consideram todos os pedidos do filtro com custos preenchidos e conferidos.`
    : "Importe a planilha de vendas de um marketplace para analisar os pedidos.");
}
function fieldHelp(field, data) {
  const c = data.calculation;
  const platformFallback = (costField, source) => c.sources[source] === "platform" ? c.costs[costField] : null;
  const fallbacks = {
    productCostCents: [c.catalog.productCostCents, "Custo atual do cadastro do produto (SKU, modelo ou título)"],
    packagingCents: [c.catalog.packagingCents ?? platformFallback("packagingCents", "packaging"), c.catalog.packagingCents !== null && c.catalog.packagingCents !== undefined ? "Embalagem atual do cadastro do produto (SKU, modelo ou título)" : "Embalagem padrão da plataforma"],
    taxCents: [data.order.taxCents ?? platformFallback("taxCents", "tax"), data.order.taxCents !== null && data.order.taxCents !== undefined ? "Imposto informado na planilha" : "Imposto padrão da plataforma (% sobre a venda)"],
    feeOverrideCents: [data.order.saleFeeCents ?? platformFallback("feeCents", "fee"), data.order.saleFeeCents !== null && data.order.saleFeeCents !== undefined ? "Tarifa informada na planilha" : "Tarifa padrão da plataforma (comissão + taxa + fixa)"],
    shippingOverrideCents: [data.order.shippingCents ?? platformFallback("shippingCents", "shipping"), data.order.shippingCents !== null && data.order.shippingCents !== undefined ? "Frete informado na planilha" : "Frete padrão da plataforma"],
    adsCents: [platformFallback("adsCents", "ads"), "Ads padrão da plataforma (% sobre a venda + fixo)"],
    affiliateCents: [platformFallback("affiliateCents", "affiliate"), "Afiliados padrão da plataforma (% sobre a venda + fixo)"],
    productRefundCents: [data.order.refundsKnown && data.order.refundedCents === 0 ? 0 : null, "Reembolso dos produtos"],
    otherCents: [0, "Outras despesas não informadas"] };
  if (field === "taxCents" && data.order.taxIncludedInFee) {
    return "A tarifa desta planilha já inclui os impostos (ex.: tarifa de venda e impostos do Mercado Livre): o imposto não é somado de novo. Informe um valor só se houver imposto separado não incluído na tarifa.";
  }
  if (field === "productRefundCents" && data.order.refundedCents > 0) {
    return `A planilha informa ${money(data.order.refundedCents)} em cancelamentos/reembolsos, que podem incluir frete. Informe abaixo apenas a parcela dos produtos.`;
  }
  const fallback = fallbacks[field];
  if (!fallback) return "Informe o valor total deste pedido; use 0 se não houver custo.";
  return fallback[0] !== null && fallback[0] !== undefined ? `${fallback[1]}: ${money(fallback[0])}. Vazio usa esse valor.`
    : "Sem valor na planilha nem padrão na plataforma. Informe o total deste pedido; use 0 se não houver custo.";
}
function showDetailError(order, reason) {
  selected = null; dirty = false;
  el("orderMarginDetail").hidden = false;
  el("orderMarginDetailTitle").textContent = `Pedido ${order.id}`;
  el("orderMarginDetailSub").textContent = `${platformLabelOf(order)} · ${dateText(order.dateCreated)} · ${order.statusText || statusLabels[order.status] || order.status}`;
  el("orderMarginResult").textContent = "Não foi possível abrir o pedido";
  el("orderMarginMissing").textContent = reason;
  el("orderMarginBreakdown").replaceChildren();
  el("orderMarginCostFields").replaceChildren();
  el("orderMarginSourceNote").textContent = `Motivo: ${reason}`;
  el("orderMarginDirty").hidden = true;
  status(reason);
  controls();
  el("orderMarginDetail").scrollIntoView({ behavior: "smooth", block: "start" });
}
function renderDetail(data) {
  selected = data; dirty = false;
  const { order: o, calculation: c, settings: s } = data;
  el("orderMarginDetail").hidden = false;
  el("orderMarginDetailTitle").textContent = `Pedido ${o.id}`;
  el("orderMarginDetailSub").textContent = `${platformLabelOf(o)} · ${dateText(o.dateCreated)} · ${o.statusText || statusLabels[o.status] || o.status} · ${o.items.map(item => `${item.quantity} × ${item.title}`).join("; ")}`;
  el("orderMarginResult").textContent = c.ready ? `Lucro de contribuição ${money(c.profitCents)} · margem ${percent(c.marginPercent)} sobre a receita líquida` : "Aguardando apuração";
  el("orderMarginMissing").textContent = !c.eligible ? "Pedido cancelado ou fora do BRL: não entra como venda válida nem no lucro." : c.missing.length
    ? `Falta conferir: ${c.missing.map(field => missingLabels[field] || field).join(", ")}. Sem esses dados o pedido fica aguardando apuração — nenhum custo é inventado.`
    : s.reviewed ? "Apurado com os custos conferidos. Lucro de contribuição não é lucro líquido (não inclui despesas fixas não lançadas aqui)."
      : "Apurado automaticamente com os custos da planilha, do cadastro e dos padrões da plataforma. Marque “Conferi os custos” abaixo quando revisar este pedido, principalmente se houver despesas não lançadas aqui. Lucro de contribuição não é lucro líquido.";
  const productSource = `${sourceLabels[c.sources.product] || ""}${c.catalog?.effectiveFrom ? ` · custo vigente desde ${dateText(`${c.catalog.effectiveFrom}T12:00:00-03:00`)}` : ""}`;
  const breakdown = [
    ["Receita bruta da venda", money(o.grossCents)],
    ["Descontos do vendedor (−)", `${money(c.sellerDiscountCents)} · ${sourceLabels[c.sources.discount] || ""}`],
    ["Reembolso de produtos (−)", money(c.costs.productRefundCents)],
    ["Receita líquida de venda", money(c.netRevenueCents)],
    ["Tarifa/comissão (−)", `${money(c.costs.feeCents)} · ${sourceLabels[c.sources.fee] || ""}`],
    ["Frete pago pelo vendedor (−)", `${money(c.costs.shippingCents)} · ${sourceLabels[c.sources.shipping] || ""}`],
    ["Custo dos produtos (−)", `${money(c.costs.productCostCents)} · ${productSource}`],
    ["Embalagem (−)", `${money(c.costs.packagingCents)} · ${sourceLabels[c.sources.packaging] || ""}`],
    ["Impostos (−)", `${money(c.costs.taxCents)} · ${sourceLabels[c.sources.tax] || ""}`],
    ["Publicidade atribuída (−)", `${money(c.costs.adsCents)} · ${sourceLabels[c.sources.ads] || ""}`],
    ["Comissão de afiliados (−)", `${money(c.costs.affiliateCents)} · ${sourceLabels[c.sources.affiliate] || ""}`],
    ["Outras despesas (−)", money(c.costs.otherCents)],
    ["Créditos/bônus e receita de envio (+)", `${money(c.creditCents)} · ${sourceLabels[c.sources.credit] || ""}`],
    ["Lucro de contribuição", money(c.profitCents)],
    ["Margem sobre a receita líquida", percent(c.marginPercent)]
  ];
  const dl = el("orderMarginBreakdown"); dl.replaceChildren();
  for (const [label, value] of breakdown) { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = label; dd.textContent = value; dl.append(dt, dd); }
  el("orderMarginSourceNote").textContent = [
    `${platformLabelOf(o)}${o.source ? ` · Importado da planilha ${o.source}` : ""}.`,
    "Tarifa, frete e impostos vêm da planilha quando ela os traz; o que faltar usa os custos padrão da plataforma ou o ajuste manual abaixo.",
    o.refundedCents > 0 ? `A planilha informa ${money(o.refundedCents)} em reembolsos, que podem incluir frete. Confirme abaixo apenas a parcela referente aos produtos.` : ""
  ].filter(Boolean).join(" ");
  const container = el("orderMarginCostFields"); container.replaceChildren();
  for (const [field, label] of Object.entries(fields)) {
    const wrapper = document.createElement("label"); wrapper.className = "fg";
    const caption = document.createElement("span"); caption.className = "flabel"; caption.textContent = `${label} (R$)`;
    const input = document.createElement("input"); input.className = "finput"; input.type = "text"; input.inputMode = "decimal";
    input.id = `orderCost-${field}`; input.value = s[field] === null || s[field] === undefined ? "" : (s[field] / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const help = document.createElement("small"); help.className = "card-sub"; help.id = `${input.id}-help`; help.textContent = fieldHelp(field, data); input.setAttribute("aria-describedby", help.id);
    wrapper.append(caption, input, help); container.append(wrapper);
  }
  const links = el("orderMarginItemLinks");
  if (links) {
    links.replaceChildren();
    const associations = s.itemAssociations || {};
    (o.items || []).forEach((item, index) => {
      const wrapper = document.createElement("label"); wrapper.className = "fg";
      const caption = document.createElement("span"); caption.className = "flabel";
      caption.textContent = `Produto do item ${index + 1}: ${item.quantity} × ${item.title}${item.sku ? ` · ${item.sku}` : ""}`;
      const select = document.createElement("select");
      select.className = "finput"; select.id = `orderItemProduct-${index}`; select.dataset.itemIndex = String(index);
      const automatic = document.createElement("option");
      automatic.value = ""; automatic.textContent = "Automático (SKU/modelo/título)";
      select.append(automatic);
      for (const product of state.pricing.products || []) {
        const option = document.createElement("option");
        option.value = product.id;
        option.textContent = `${product.name}${product.sku ? ` · ${product.sku}` : ""} · ${money(Math.round((product.productCost || 0) * 100))}/un`;
        if (associations[String(index)] === product.id) option.selected = true;
        select.append(option);
      }
      wrapper.append(caption, select);
      links.append(wrapper);
    });
  }
  el("orderMarginReviewed").checked = Boolean(s.reviewed); el("orderMarginNote").value = s.note || "";
  el("orderMarginDirty").hidden = true;
  controls();
}
function readCosts() {
  const costs = {};
  for (const field of Object.keys(fields)) {
    const value = el(`orderCost-${field}`).value.trim();
    const parsed = value ? parseMoney(value) : null;
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) throw new Error("om_invalid_costs");
    costs[field] = parsed === null ? null : Math.round(parsed * 100);
  }
  costs.note = el("orderMarginNote").value.trim(); costs.reviewed = el("orderMarginReviewed").checked;
  costs.includedChargeIds = [];
  costs.itemAssociations = {};
  document.querySelectorAll("[data-item-index]").forEach(select => {
    if (select.value) costs.itemAssociations[select.dataset.itemIndex] = select.value;
  });
  return costs;
}

/* ─── Plataformas: filtro da lista, destino da importação e perfil de custos ─── */
function fillPlatformSelect(select, { includeAll = false, onlyActive = false } = {}) {
  if (!select) return;
  const current = select.value;
  select.replaceChildren();
  if (includeAll) {
    const option = document.createElement("option");
    option.value = "all"; option.textContent = "Todas as plataformas";
    select.append(option);
  }
  for (const platform of state.platforms || []) {
    if (onlyActive && platform.archived) continue;
    const option = document.createElement("option");
    option.value = platform.key;
    option.textContent = platform.archived ? `${platform.name} (arquivada)` : platform.name;
    select.append(option);
  }
  if ([...select.options].some(option => option.value === current)) select.value = current;
  select.disabled = busy || !select.options.length;
}
function refreshPlatformSelects() {
  fillPlatformSelect(el("orderMarginPlatform"), { includeAll: true });
  fillPlatformSelect(el("orderMarginImportPlatform"), { onlyActive: true });
  fillPlatformSelect(el("orderMarginProfilePlatform"), { onlyActive: true });
  updateClearLabel();
}
function updateClearLabel() {
  const button = el("orderMarginClear");
  if (!button) return;
  const filter = el("orderMarginPlatform")?.value || "all";
  button.textContent = filter === "all" ? "Excluir pedidos" : "Excluir desta plataforma";
}
function profileFor(platformKey) {
  const platform = platformByKey(platformKey);
  if (!platform) return null;
  state.pricing.profiles ||= {};
  return state.pricing.profiles[platformKey] ||= normalizePricingProfile(platform, {}, MARKETPLACE_PRICING_PRESETS);
}
const formatDecimal = value => value === null || value === undefined ? "" : Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function renderProfileForm() {
  const select = el("orderMarginProfilePlatform");
  if (!select) return;
  const profile = profileFor(select.value);
  const setValue = (id, value) => { const input = el(id); if (input) input.value = formatDecimal(value); };
  setValue("orderProfileCommission", profile?.commissionRate);
  setValue("orderProfileTransaction", profile?.transactionRate);
  setValue("orderProfileFixedFee", profile?.fixedFee);
  setValue("orderProfileExtraShipping", profile?.extraShippingCost);
  setValue("orderProfilePackaging", profile?.packagingDefaultCost);
  setValue("orderProfileTaxRate", profile?.taxRate);
  setValue("orderProfileGoal", profile?.marginGoalPercent);
  setValue("orderProfileAdsRate", profile?.adsRate);
  setValue("orderProfileAdsFixed", profile?.adsFixedFee);
  setValue("orderProfileAffiliateRate", profile?.affiliateRate);
  setValue("orderProfileAffiliateFixed", profile?.affiliateFixedFee);
}
// null quando vazio (não configurado); NaN sinaliza valor inválido quando
// allowBlankNull é false quem decide é o chamador.
function readProfileValue(id, { nullable = false, rate = false } = {}) {
  const raw = el(id)?.value.trim() || "";
  if (!raw) return nullable ? null : 0;
  const parsed = parseMoney(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || (rate && parsed > 100)) throw new Error("om_invalid_costs");
  return parsed;
}
function saveProfileForm() {
  const key = el("orderMarginProfilePlatform")?.value;
  const platform = platformByKey(key);
  if (!platform) { status("Cadastre uma plataforma antes de configurar os custos padrão."); return false; }
  const profile = profileFor(key);
  const values = {
    commissionRate: readProfileValue("orderProfileCommission", { rate: true }),
    transactionRate: readProfileValue("orderProfileTransaction", { rate: true }),
    fixedFee: readProfileValue("orderProfileFixedFee"),
    extraShippingCost: readProfileValue("orderProfileExtraShipping"),
    packagingDefaultCost: readProfileValue("orderProfilePackaging", { nullable: true }),
    taxRate: readProfileValue("orderProfileTaxRate", { nullable: true, rate: true }),
    marginGoalPercent: readProfileValue("orderProfileGoal", { nullable: true, rate: true }),
    adsRate: readProfileValue("orderProfileAdsRate", { nullable: true, rate: true }),
    adsFixedFee: readProfileValue("orderProfileAdsFixed", { nullable: true }),
    affiliateRate: readProfileValue("orderProfileAffiliateRate", { nullable: true, rate: true }),
    affiliateFixedFee: readProfileValue("orderProfileAffiliateFixed", { nullable: true })
  };
  Object.assign(profile, values, { sourceType: "custom", lastReviewedAt: "" });
  state.pricing.profiles[key] = profile;
  saveState();
  return platform;
}

/* ─── Cadastro simples de produtos (reaproveita state.pricing.products) ─── */
function mirrorActiveProduct() {
  const products = state.pricing.products || [];
  if (!products.some(product => product.id === state.pricing.activeProductId)) {
    state.pricing.activeProductId = products[0]?.id || "";
  }
  const activeProduct = products.find(product => product.id === state.pricing.activeProductId);
  if (!activeProduct) return;
  for (const field of ["productCost", "packagingCost", "extraCost", "shippingSubsidy", "taxRate", "returnReserveRate", "manualPrice"]) {
    state.pricing[field] = activeProduct[field] ?? 0;
  }
}
function resetProductForm() {
  el("orderProductId").value = "";
  el("orderProductSku").value = "";
  el("orderProductCost").value = "";
  el("orderProductPackaging").value = "";
}
function productsExpandedKey() { return `order-margins-products-expanded:${state.auth?.username || ""}`; }
function loadProductsExpanded() {
  try { return localStorage.getItem(productsExpandedKey()) !== "0"; } catch { return true; }
}
function updateProductsToggle() {
  const toggle = el("orderProductsToggle");
  if (!toggle) return;
  const count = (state.pricing.products || []).length;
  toggle.setAttribute("aria-expanded", String(productsExpanded));
  toggle.textContent = productsExpanded ? `Encolher lista (${count}) ▴` : `Expandir lista (${count}) ▾`;
}
function setProductsExpanded(expanded, { save = true } = {}) {
  productsExpanded = expanded;
  const list = el("orderProductList");
  if (list) list.hidden = !expanded;
  updateProductsToggle();
  if (save) {
    try { localStorage.setItem(productsExpandedKey(), expanded ? "1" : "0"); } catch { /* preferência só em memória */ }
  }
}
function renderProducts() {
  const container = el("orderProductList");
  if (!container) return;
  container.replaceChildren();
  const products = state.pricing.products || [];
  updateProductsToggle();
  if (!products.length) {
    const empty = document.createElement("p");
    empty.className = "card-sub";
    empty.textContent = "Nenhum produto cadastrado ainda.";
    container.append(empty);
    return;
  }
  for (const product of products) {
    const row = document.createElement("div"); row.className = "order-product-row";
    const info = document.createElement("div");
    const name = document.createElement("strong"); name.textContent = product.sku || product.name;
    const detail = document.createElement("small");
    const history = Array.isArray(product.costHistory) ? product.costHistory : [];
    const latest = history.length ? history[history.length - 1] : null;
    detail.textContent = `${product.sku && product.sku !== product.name ? `SKU ${product.sku} · ` : ""}Produto ${money(Math.round((product.productCost || 0) * 100))}/un · Embalagem ${money(Math.round((product.packagingCost || 0) * 100))}/un${latest && latest.effectiveFrom > "1970-01-01" ? ` · custo atual desde ${dateText(`${latest.effectiveFrom}T12:00:00-03:00`)} (pedidos antigos mantêm o custo da época)` : ""}`;
    info.append(name, detail);
    const actions = document.createElement("div"); actions.className = "order-margin-actions order-product-actions";
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "btn btn-secondary"; edit.textContent = "Editar";
    edit.dataset.productAction = "edit"; edit.dataset.productId = product.id;
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "btn btn-secondary"; remove.textContent = "Excluir";
    remove.dataset.productAction = "remove"; remove.dataset.productId = product.id;
    actions.append(edit, remove);
    row.append(info, actions);
    container.append(row);
  }
}
function readProductForm() {
  const sku = el("orderProductSku").value.trim().slice(0, 40);
  const id = el("orderProductId").value;
  const existing = id ? (state.pricing.products || []).find(product => product.id === id) : null;
  const name = existing?.name || sku;
  const costRaw = el("orderProductCost").value.trim();
  const packagingRaw = el("orderProductPackaging").value.trim();
  const productCost = costRaw ? parseMoney(costRaw) : 0;
  const packagingCost = packagingRaw ? parseMoney(packagingRaw) : 0;
  return { id: el("orderProductId").value, name, sku, productCost, packagingCost };
}

function mount() {
  el("dashboard-panel-orders").innerHTML = `
    <section class="card orders-import-bar"><div class="orders-import-text"><strong>Importar pedidos</strong><span>Planilha de vendas (.xlsx, .xls ou .csv) de qualquer marketplace. A prévia é mostrada antes de gravar; reimportar atualiza pelo número do pedido, sem duplicar.</span></div><div class="orders-import-actions"><label class="fg orders-import-platform"><span class="flabel">Plataforma</span><select class="finput" id="orderMarginImportPlatform" aria-label="Plataforma de destino da importação"></select></label><input type="file" id="orderMarginFile" accept=".xlsx,.xls,.csv" multiple hidden><button class="btn btn-primary" id="orderMarginImport" type="button">Importar planilha</button><button class="btn btn-secondary" id="orderMarginClear" type="button">Excluir pedidos</button></div><details class="orders-import-history"><summary>Histórico de importações</summary><div id="orderMarginImportHistory"><p class="card-sub">Nenhuma importação registrada.</p></div></details></section>
    <section class="card" id="orderMarginImportPreview" hidden><h2>Prévia da importação</h2><p class="card-sub">Confira antes de confirmar. Nada é gravado até a confirmação; reimportar atualiza os pedidos pelo número (plataforma + pedido), sem duplicar vendas nem despesas.</p><div id="orderMarginPreviewList"></div><div class="order-margin-actions"><button class="btn btn-primary" type="button" id="orderMarginPreviewConfirm">Confirmar importação</button><button class="btn btn-secondary" type="button" id="orderMarginPreviewCancel">Cancelar</button></div></section>
    <section class="card orders-card"><div class="orders-head"><div class="orders-head-title"><h2>Vendas</h2><span id="orderMarginCount" class="orders-count"></span></div></div><form id="orderMarginFilters" class="orders-toolbar"><label class="orders-field orders-range-field"><select class="finput" id="orderMarginRange" aria-label="Período das vendas"><optgroup label="Meses" id="orderMarginRangeMonths"></optgroup><optgroup label="Anos" id="orderMarginRangeYears"></optgroup><optgroup label="Atalhos"><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="180">Últimos 180 dias</option><option value="365">Últimos 12 meses</option><option value="custom">Personalizado</option></optgroup></select></label><span class="orders-custom-dates" id="orderMarginCustomDates" hidden><label class="orders-date-field"><span>De</span><input class="finput" id="orderMarginFrom" type="date" required aria-label="Data inicial"></label><label class="orders-date-field"><span>Até</span><input class="finput" id="orderMarginTo" type="date" required aria-label="Data final"></label></span><label class="orders-tax-field"><input class="finput" id="orderMarginTaxRate" inputmode="decimal" placeholder="Imposto padrão" aria-label="Imposto padrão em porcentagem"></label><button class="btn btn-secondary orders-tax-apply" id="orderMarginTaxApply" type="button">Aplicar</button><label class="orders-field"><select class="finput" id="orderMarginFilter" aria-label="Filtrar por margem"><option value="all">Margem: todas</option><option value="pending">Aguardando apuração</option><option value="profit">Lucro (≥ 0)</option><option value="loss">Prejuízo</option><option value="below_goal">Margem abaixo da meta</option></select></label><label class="orders-field"><select class="finput" id="orderMarginStatus" aria-label="Status"><option value="all">Status: todos</option><option value="paid">Pagos</option><option value="cancelled">Cancelados</option></select></label><label class="orders-field"><select class="finput" id="orderMarginPlatform" aria-label="Filtrar por plataforma"></select></label><label class="orders-field"><select class="finput" id="orderMarginSort" aria-label="Ordenar por"><option value="date">Mais recentes</option><option value="profit">Maior lucro</option><option value="margin">Maior margem</option><option value="sales">Maior faturamento</option></select></label><button class="btn btn-primary" type="submit">Consultar</button></form><p class="card-sub orders-notice" id="orderMarginNotice" role="status" aria-live="polite">Carregando pedidos…</p><div class="order-summary-strip" id="orderMarginKpis"></div><div class="order-margin-table orders-table"><table aria-label="Resultado por pedido"><thead><tr><th>Data</th><th>Pedido</th><th>Produtos</th><th class="num">Valor</th><th class="num">Tarifa</th><th class="num">Frete</th><th class="num">Custo</th><th class="num">Imp. + Emb.</th><th class="num">Lucro</th><th class="num">Margem</th></tr></thead><tbody id="orderMarginRows"></tbody></table></div><div class="order-margin-actions orders-pagination"><button class="btn btn-secondary" id="orderMarginPrevious" type="button">Anterior</button><span id="orderMarginPage"></span><button class="btn btn-secondary" id="orderMarginNext" type="button">Próxima</button></div></section>
    <section class="card order-margin-products"><header class="order-margin-section-head"><div><h2>Produtos</h2><p class="card-sub">Cadastro simples por SKU e custo. O custo do produto e a embalagem são por unidade e passam a valer para os pedidos correspondentes — pelo SKU completo ou só pelo modelo (parte antes do primeiro hífen).</p></div><button class="btn btn-secondary order-products-toggle" type="button" id="orderProductsToggle" aria-expanded="true" aria-controls="orderProductList">Encolher lista ▴</button></header>
      <form id="orderProductForm" class="order-product-form">
        <input type="hidden" id="orderProductId">
        <label class="fg"><span class="flabel">SKU</span><input class="finput" id="orderProductSku" maxlength="40" placeholder="Ex.: VEST-AZUL-M" required></label>
        <label class="fg"><span class="flabel">Custo do produto (R$/un)</span><input class="finput" id="orderProductCost" type="text" inputmode="decimal" placeholder="0,00"></label>
        <label class="fg"><span class="flabel">Custo de embalagem (R$/un)</span><input class="finput" id="orderProductPackaging" type="text" inputmode="decimal" placeholder="0,00"></label>
        <div class="order-margin-actions"><button class="btn btn-primary" type="submit" id="orderProductSave">Salvar produto</button><button class="btn btn-secondary" type="button" id="orderProductNew">Novo produto</button></div>
      </form>
      <div id="orderProductList" class="order-product-list"></div>
    </section>
    <section class="card order-margin-profile"><header class="order-margin-section-head"><div><h2>Custos padrão por plataforma</h2><p class="card-sub">Tarifa, frete padrão, embalagem, impostos, ads e afiliados de cada plataforma. Valem quando a planilha não traz o valor do pedido; valores da planilha e ajustes manuais do pedido têm prioridade. Deixe em branco o que não se aplica.</p></div></header>
      <form id="orderMarginProfileForm">
        <label class="fg"><span class="flabel">Plataforma</span><select class="finput" id="orderMarginProfilePlatform" aria-label="Plataforma dos custos padrão"></select></label>
        <div class="order-margin-costs-grid order-margin-profile-grid">
          <label class="fg"><span class="flabel">Comissão (% sobre a venda)</span><input class="finput" id="orderProfileCommission" type="text" inputmode="decimal" placeholder="0"></label>
          <label class="fg"><span class="flabel">Taxa de pagamento (% sobre a venda)</span><input class="finput" id="orderProfileTransaction" type="text" inputmode="decimal" placeholder="0"></label>
          <label class="fg"><span class="flabel">Taxa fixa por pedido (R$)</span><input class="finput" id="orderProfileFixedFee" type="text" inputmode="decimal" placeholder="0,00"></label>
          <label class="fg"><span class="flabel">Frete padrão (R$/pedido)</span><input class="finput" id="orderProfileExtraShipping" type="text" inputmode="decimal" placeholder="0,00"></label>
          <label class="fg"><span class="flabel">Embalagem padrão (R$/un)</span><input class="finput" id="orderProfilePackaging" type="text" inputmode="decimal" placeholder="0,00"></label>
          <label class="fg"><span class="flabel">Impostos (% sobre a venda)</span><input class="finput" id="orderProfileTaxRate" type="text" inputmode="decimal" placeholder="0"></label>
          <label class="fg"><span class="flabel">Meta de margem (%)</span><input class="finput" id="orderProfileGoal" type="text" inputmode="decimal" placeholder="Ex.: 20"></label>
          <label class="fg"><span class="flabel">Ads (% sobre a venda)</span><input class="finput" id="orderProfileAdsRate" type="text" inputmode="decimal" placeholder="0"></label>
          <label class="fg"><span class="flabel">Ads fixo (R$/pedido)</span><input class="finput" id="orderProfileAdsFixed" type="text" inputmode="decimal" placeholder="0,00"></label>
          <label class="fg"><span class="flabel">Afiliados (% sobre a venda)</span><input class="finput" id="orderProfileAffiliateRate" type="text" inputmode="decimal" placeholder="0"></label>
          <label class="fg"><span class="flabel">Afiliados fixo (R$/pedido)</span><input class="finput" id="orderProfileAffiliateFixed" type="text" inputmode="decimal" placeholder="0,00"></label>
        </div>
        <div class="order-margin-actions"><button class="btn btn-primary" type="submit" id="orderProfileSave">Salvar custos da plataforma</button></div>
      </form>
    </section>
    <section class="card order-margin-detail" id="orderMarginDetail" aria-labelledby="orderMarginDetailTitle" hidden>
      <header class="order-margin-detail-header"><div><h2 id="orderMarginDetailTitle"></h2><p class="card-sub" id="orderMarginDetailSub"></p></div></header>
      <p id="orderMarginSourceNote" class="card-sub"></p>
      <div class="order-margin-detail-grid"><div class="order-margin-calculation"><span class="flabel">RESULTADO DO PEDIDO</span><strong id="orderMarginResult"></strong><p id="orderMarginMissing" class="card-sub"></p><dl id="orderMarginBreakdown"></dl></div>
      <form id="orderMarginCostForm"><h3>Custos deste pedido</h3><p class="card-sub">Os campos são totais do pedido, não valores por unidade. Valores digitados substituem a origem indicada abaixo do campo. Deixar vazio volta a usar a planilha, o padrão da plataforma ou o cadastro do produto, quando disponível.</p><div class="order-margin-cost-fields" id="orderMarginCostFields"></div>
      <h3>Produto de cada item</h3><p class="card-sub">O casamento automático usa SKU completo, modelo ou título. Se não casar (ou casar errado), associe manualmente ao produto cadastrado — o custo usado é o vigente na data da venda.</p><div class="order-margin-cost-fields" id="orderMarginItemLinks"></div>
      <label class="fg"><span class="flabel">Observações</span><textarea class="finput" id="orderMarginNote" maxlength="1000" rows="2"></textarea></label>
      <label class="order-margin-review"><input id="orderMarginReviewed" type="checkbox">Conferi os custos e os valores informados, sem repetir despesas.</label><p class="card-sub" id="orderMarginDirty" hidden>Há alterações não salvas. Salve para recalcular a margem.</p>
      <div class="order-margin-actions"><button class="btn btn-primary" type="submit">Salvar e calcular margem</button><button class="btn btn-secondary" id="orderMarginDiscard" type="button">Descartar alterações</button></div></form></div>
    </section>`;
}
function renderImportPreview() {
  const list = el("orderMarginPreviewList");
  list.replaceChildren();
  for (const { parsed, destination } of pendingImports) {
    const detected = marketplaceLabels[parsed.marketplace] || parsed.marketplace || "marketplace";
    const days = parsed.orders.map(order => order.day).sort();
    const grossCents = parsed.orders.reduce((sum, order) => sum + (order.grossCents || 0), 0);
    const cancelled = parsed.orders.filter(order => order.status === "cancelled").length;
    const refunded = parsed.orders.filter(order => (order.refundedCents || 0) > 0).length;
    const block = document.createElement("div");
    block.className = "order-margin-preview-item";
    const title = document.createElement("strong");
    title.textContent = `${parsed.fileName} → ${destination.name}`;
    const detail = document.createElement("p");
    detail.className = "card-sub";
    detail.textContent = `${detected} · ${parsed.orders.length} pedido(s)${days.length ? ` · ${days[0]} a ${days[days.length - 1]}` : ""} · valor bruto ${money(grossCents)}${cancelled ? ` · ${cancelled} cancelado(s)` : ""}${refunded ? ` · ${refunded} com reembolso` : ""}`;
    block.append(title, detail);
    for (const warning of parsed.warnings || []) {
      const note = document.createElement("p");
      note.className = "card-sub"; note.textContent = warning;
      block.append(note);
    }
    list.append(block);
  }
  el("orderMarginImportPreview").hidden = false;
  el("orderMarginImportPreview").scrollIntoView({ behavior: "smooth", block: "start" });
}
async function loadImports(user) {
  const container = el("orderMarginImportHistory");
  if (!container) return;
  try {
    const rows = await apiRequest(`${BASE}/imports`);
    if (!active(user)) return;
    container.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "card-sub"; empty.textContent = "Nenhuma importação registrada.";
      container.append(empty);
      return;
    }
    const table = document.createElement("table");
    table.className = "order-import-history-table";
    const head = document.createElement("thead");
    head.innerHTML = "<tr><th>Data</th><th>Arquivo</th><th>Plataforma</th><th>Pedidos</th><th>Novos</th><th>Atualizados</th></tr>";
    const body = document.createElement("tbody");
    for (const row of rows) {
      const tr = document.createElement("tr");
      const label = platformByKey(row.platformKey)?.name || row.platformKey;
      const cells = [
        new Date(row.importedAt).toLocaleString("pt-BR"),
        row.fileName || "—",
        label,
        String(row.orders), String(row.created), String(row.updated)
      ];
      for (const text of cells) { const td = document.createElement("td"); td.textContent = text; tr.append(td); }
      body.append(tr);
    }
    table.append(head, body);
    const wrap = document.createElement("div");
    wrap.className = "order-import-history-wrap";
    wrap.append(table);
    container.append(wrap);
  } catch { /* histórico é complementar; a lista de pedidos segue funcionando */ }
}
function readSheet(file) {
  if (file.size > 20 * 1024 * 1024) return Promise.reject(new Error("A planilha deve ter no máximo 20 MB."));
  return file.arrayBuffer().then(buffer => new Promise((resolve, reject) => {
    const worker = new Worker("/scripts/features/orders/order-margins.worker.js");
    worker.onmessage = ({ data }) => {
      if (data.progress) { status(data.progress); return; }
      worker.terminate();
      if (data.error) reject(new Error(data.error)); else resolve(data.result);
    };
    worker.onerror = () => { worker.terminate(); reject(new Error("Falha ao ler a planilha. Confira o formato e tente novamente.")); };
    worker.postMessage({ name: file.name, buffer }, [buffer]);
  }));
}
function bind() {
  el("orderMarginImport").addEventListener("click", () => el("orderMarginFile").click());
  el("orderMarginFile").addEventListener("change", () => void run(async user => {
    if (dirty) { status("Salve ou descarte as alterações do pedido aberto antes de importar outra planilha."); return; }
    const files = [...(el("orderMarginFile").files || [])];
    if (!files.length) return;
    const chosen = platformByKey(el("orderMarginImportPlatform")?.value);
    if (!chosen) { status("Cadastre uma plataforma antes de importar pedidos."); return; }
    pendingImports = [];
    for (const file of files) {
      status(`Lendo a planilha ${file.name}…`);
      let parsed;
      try { parsed = await readSheet(file); }
      catch (error) {
        if (active(user)) { status(`Não foi possível ler ${file.name}: ${formatError(error)}`); toastError(formatError(error)); }
        continue;
      }
      if (!active(user)) return;
      // Se a exportação identifica um único marketplace cadastrado, ela define
      // a plataforma de destino mesmo que o seletor estivesse em outra.
      const suggested = (state.platforms || []).filter(platform =>
        !platform.archived && parsed.marketplace && platformMatchesMarketplace(parsed.marketplace, platform.name));
      const destination = suggested.length === 1 ? suggested[0] : chosen;
      pendingImports.push({ parsed, destination });
    }
    el("orderMarginFile").value = "";
    if (!pendingImports.length) return;
    renderImportPreview();
    status(`${pendingImports.length} planilha(s) lida(s). Confira a prévia e confirme para gravar.`);
  }));
  el("orderMarginPreviewCancel").addEventListener("click", () => {
    pendingImports = [];
    el("orderMarginImportPreview").hidden = true;
    status("Importação cancelada. Nada foi gravado.");
  });
  el("orderMarginPreviewConfirm").addEventListener("click", () => void run(async user => {
    if (!pendingImports.length) return;
    const toImport = pendingImports;
    pendingImports = [];
    el("orderMarginImportPreview").hidden = true;
    const results = [];
    for (const { parsed, destination } of toImport) {
      const detected = marketplaceLabels[parsed.marketplace] || parsed.marketplace || "marketplace";
      status(`Importando ${parsed.orders.length} pedido(s) da planilha ${parsed.fileName} para ${destination.name}…`);
      const saved = await apiRequest(`${BASE}/import`, { method: "POST", body: JSON.stringify({
        fileName: parsed.fileName, reportType: parsed.reportType || "sales", marketplace: parsed.marketplace || "",
        orders: parsed.orders.map(order => ({ ...order, source: parsed.fileName, platformKey: destination.key, shopName: destination.name }))
      }) });
      if (!active(user)) return;
      results.push(`${detected}: ${saved.created ?? saved.imported} novo(s), ${saved.updated ?? 0} atualizado(s)`);
      const platformFilter = el("orderMarginPlatform");
      if (platformFilter && [...platformFilter.options].some(option => option.value === destination.key)) platformFilter.value = destination.key;
      const days = parsed.orders.map(order => order.day).sort();
      if (days.length && (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000 <= 367) {
        el("orderMarginRange").value = "custom";
        syncCustomVisibility(); syncMonthPickers();
        el("orderMarginFrom").value = days[0];
        el("orderMarginTo").value = days[days.length - 1];
      }
    }
    offset = 0; selected = null; dirty = false; el("orderMarginDetail").hidden = true;
    updateClearLabel();
    await load(user);
    await loadImports(user);
    toastSuccess(`Importação concluída — ${results.join(" · ")}.`);
  }));
  el("orderMarginClear").addEventListener("click", () => void run(async user => {
    const filter = el("orderMarginPlatform")?.value || "all";
    const scope = filter === "all" ? "todos os pedidos importados desta análise" : `os pedidos de ${platformByKey(filter)?.name || filter} nesta análise`;
    if (!window.confirm(`Excluir ${scope}? Os custos informados também serão removidos.`)) return;
    await apiRequest(`${BASE}?platform=${encodeURIComponent(filter)}`, { method: "DELETE" });
    if (!active(user)) return;
    offset = 0; selected = null; dirty = false; next = null; el("orderMarginDetail").hidden = true; el("orderMarginKpis").replaceChildren();
    await load(user); toastSuccess("Pedidos importados excluídos.");
  }));
  el("orderMarginFilters").addEventListener("submit", event => {
    event.preventDefault(); offset = 0;
    void run(async user => {
      if (taxDirty) await applyToolbarTax(user);
      else await load(user);
    });
  });
  el("orderMarginRange")?.addEventListener("change", () => {
    offset = 0;
    syncCustomVisibility();
    const range = rangeDates();
    if (el("orderMarginFrom")) el("orderMarginFrom").value = range.from;
    if (el("orderMarginTo")) el("orderMarginTo").value = range.to;
    void run(load);
  });
  el("orderMarginFrom")?.addEventListener("change", () => { offset = 0; void run(load); });
  el("orderMarginTo")?.addEventListener("change", () => { offset = 0; void run(load); });
  el("orderMarginTaxRate")?.addEventListener("input", () => { taxDirty = true; });
  el("orderMarginTaxApply")?.addEventListener("click", () => { void run(applyToolbarTax); });
  el("orderMarginPlatform").addEventListener("change", () => { offset = 0; taxDirty = false; updateClearLabel(); syncTaxField(); void run(load); });
  el("orderMarginPrevious").addEventListener("click", () => { offset = Math.max(0, offset - 50); void run(load); });
  el("orderMarginNext").addEventListener("click", () => { offset = next ?? 0; void run(load); });
  el("orderMarginDetail").addEventListener("input", event => {
    if (!event.target.matches("input, textarea, select")) return;
    dirty = true; el("orderMarginDirty").hidden = false;
    el("orderMarginResult").textContent = "Alterações não salvas";
    el("orderMarginMissing").textContent = "Salve os custos para atualizar o resultado deste pedido.";
    if (event.target.id !== "orderMarginReviewed") el("orderMarginReviewed").checked = false;
    controls();
  });
  el("orderMarginDiscard").addEventListener("click", () => void run(async user => {
    if (!selected) return;
    const details = await apiRequest(orderPath(selected.order));
    if (active(user)) renderDetail(details);
  }));
  el("orderMarginCostForm").addEventListener("submit", event => {
    event.preventDefault(); void run(async user => {
      const costs = readCosts();
      status("Salvando os custos e recalculando a margem…");
      const details = await apiRequest(`${orderPath(selected.order)}/costs`, { method: "POST", body: JSON.stringify({ costs, expectedUpdatedAt: selected.updatedAt }) });
      if (!active(user)) return;
      renderDetail(details); await load(user); toastSuccess("Custos salvos e margem recalculada.");
    });
  });
  el("orderMarginProfilePlatform").addEventListener("change", renderProfileForm);
  el("orderMarginProfileForm").addEventListener("submit", event => {
    event.preventDefault(); void run(async user => {
      const platform = saveProfileForm();
      if (!platform) return;
      renderProfileForm();
      await flushState();
      await load(user);
      toastSuccess(`Custos padrão de ${platform.name} salvos. Pedidos sem valor na planilha passam a usar esses padrões.`);
    });
  });
  el("orderProductNew").addEventListener("click", () => { resetProductForm(); el("orderProductSku").focus(); });
  el("orderProductsToggle").addEventListener("click", () => setProductsExpanded(!productsExpanded));
  el("orderProductList").addEventListener("click", event => {
    const button = event.target.closest("[data-product-action]");
    if (!button) return;
    const product = (state.pricing.products || []).find(item => item.id === button.dataset.productId);
    if (!product) return;
    if (button.dataset.productAction === "edit") {
      el("orderProductId").value = product.id;
      el("orderProductSku").value = product.sku || "";
      el("orderProductCost").value = formatDecimal(product.productCost);
      el("orderProductPackaging").value = formatDecimal(product.packagingCost);
      el("orderProductSku").focus();
      return;
    }
    if (button.dataset.productAction === "remove") {
      if ((state.pricing.products || []).length <= 1) { status("Mantenha ao menos um produto cadastrado."); return; }
      if (!window.confirm(`Excluir o produto ${product.name}? Os pedidos correspondentes voltarão a ficar com custo pendente.`)) return;
      void run(async user => {
        state.pricing.products = state.pricing.products.filter(item => item.id !== product.id);
        mirrorActiveProduct();
        if (el("orderProductId").value === product.id) resetProductForm();
        saveState();
        renderProducts();
        await flushState();
        await load(user);
      });
      toastSuccess(`Produto ${product.name} excluído.`);
    }
  });
  el("orderProductForm").addEventListener("submit", event => {
    event.preventDefault(); void run(async user => {
      const values = readProductForm();
      if (!values.sku) { status("Informe o SKU do produto."); return; }
      if (!Number.isFinite(values.productCost) || values.productCost < 0 || !Number.isFinite(values.packagingCost) || values.packagingCost < 0) {
        status("Confira os custos do produto: use valores positivos ou zero."); return;
      }
      const duplicate = (state.pricing.products || []).some(product =>
        product.id !== values.id && values.sku && String(product.sku || "").trim().toLocaleLowerCase("pt-BR") === values.sku.toLocaleLowerCase("pt-BR"));
      if (duplicate) { status("Já existe um produto com este SKU. Use um SKU único para o casamento com os pedidos funcionar."); return; }
      state.pricing.products ||= [];
      // Histórico de custos: a mudança vale a partir de hoje; pedidos
      // anteriores continuam com o custo da vigência deles. Na primeira
      // alteração, o custo anterior é semeado como vigente desde sempre.
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      if (values.id && state.pricing.products.some(product => product.id === values.id)) {
        const product = state.pricing.products.find(item => item.id === values.id);
        const changed = Number(product.productCost || 0) !== values.productCost || Number(product.packagingCost || 0) !== values.packagingCost;
        if (changed) {
          product.costHistory = Array.isArray(product.costHistory) ? product.costHistory : [];
          if (!product.costHistory.length) {
            product.costHistory.push({ effectiveFrom: "1970-01-01", productCost: Number(product.productCost || 0), packagingCost: Number(product.packagingCost || 0) });
          }
          const existingToday = product.costHistory.findIndex(entry => entry.effectiveFrom === today);
          const entry = { effectiveFrom: today, productCost: values.productCost, packagingCost: values.packagingCost };
          if (existingToday >= 0) product.costHistory[existingToday] = entry; else product.costHistory.push(entry);
          product.costHistory.sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
        }
        Object.assign(product, { name: values.name, sku: values.sku, productCost: values.productCost, packagingCost: values.packagingCost });
        if (product.id === state.pricing.activeProductId) mirrorActiveProduct();
      } else {
        state.pricing.products.push({
          id: `produto-${Date.now()}`, name: values.name, sku: values.sku,
          productCost: values.productCost, packagingCost: values.packagingCost,
          costHistory: [{ effectiveFrom: "1970-01-01", productCost: values.productCost, packagingCost: values.packagingCost }],
          extraCost: 0, shippingSubsidy: 0, taxRate: 0, returnReserveRate: 0, manualPrice: 0
        });
      }
      saveState();
      resetProductForm();
      setProductsExpanded(true);
      renderProducts();
      await flushState();
      await load(user);
      toastSuccess("Produto salvo. Pedidos correspondentes passam a usar este custo.");
    });
  });
  window.addEventListener("beforeunload", event => {
    if (dirty && owner === state.auth?.username) { event.preventDefault(); event.returnValue = ""; }
  });
}
export function init() {
  if (!bound) { mount(); bound = true; bind(); }
  refreshPlatformSelects();
  syncRangeOptions();
  enhanceMonthSelect(el("orderMarginRange"));
  syncCustomVisibility();
  syncTaxField();
  setProductsExpanded(loadProductsExpanded(), { save: false });
  renderProducts();
  renderProfileForm();
  if (owner !== state.auth?.username) {
    owner = state.auth?.username || ""; selected = null; dirty = false; offset = 0; next = null; pendingImports = [];
    el("orderMarginDetail").hidden = true; el("orderMarginRows").replaceChildren(); el("orderMarginKpis").replaceChildren();
    const preview = el("orderMarginImportPreview"); if (preview) preview.hidden = true;
    syncRangeOptions();
    if (el("orderMarginRange")) el("orderMarginRange").value = currentPeriodKey();
    const range = rangeDates();
    el("orderMarginFrom").value = range.from; el("orderMarginTo").value = range.to;
    syncCustomVisibility(); syncMonthPickers();
    taxDirty = false;
    el("orderMarginStatus").value = "all"; el("orderMarginFilter").value = "all";
    const sortSelect = el("orderMarginSort"); if (sortSelect) sortSelect.value = "date";
    if (el("orderMarginPlatform")) el("orderMarginPlatform").value = "all";
    updateClearLabel();
    resetProductForm();
  }
  if (!dirty) void run(async user => { await load(user); await loadImports(user); });
}
