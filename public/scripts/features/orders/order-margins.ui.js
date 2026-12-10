import { apiRequest } from "../../core/api.js";
import { state } from "../../core/state.js";
import { parseMoney } from "../../core/format.js";
import { toastSuccess, toastError } from "../../ui/toast.js";

const BASE = "/api/order-margins";
const fields = {
  productCostCents: "Custo total dos produtos", packagingCents: "Embalagem", taxCents: "Impostos",
  otherCents: "Outros custos", feeOverrideCents: "Tarifa do pedido — ajuste opcional",
  shippingOverrideCents: "Frete — ajuste opcional", productRefundCents: "Reembolso dos produtos"
};
const missingLabels = { productCostCents: "produto", packagingCents: "embalagem", taxCents: "impostos", otherCents: "outros custos",
  feeCents: "tarifa", shippingCents: "frete", productRefundCents: "reembolso dos produtos", review: "conferência dos custos" };
const sourceLabels = { manual: "Informado por você", billing: "Planilha", order: "Planilha", shipment: "Planilha", allocated: "Planilha", sku: "Cadastro por SKU" };
const statusLabels = { paid: "Pago", cancelled: "Cancelado" };
const errors = {
  om_invalid_order: "A planilha gerou pedidos com campos inválidos. Confira o arquivo e tente novamente.",
  om_empty_import: "Nenhum pedido válido foi encontrado para importar.",
  om_invalid_date_range: "Escolha um intervalo válido de até 367 dias.",
  om_invalid_filters: "Confira os filtros informados.",
  om_range_too_large: "Há muitos pedidos neste intervalo. Reduza o período ou use a busca.",
  om_invalid_costs: "Confira os custos: use valores positivos ou zero. Campos vazios ficam pendentes ou usam o valor da planilha/SKU.",
  om_cost_conflict: "Os custos deste pedido mudaram em outra sessão. Descarte o rascunho e abra o pedido novamente antes de salvar.",
  om_order_not_found: "Pedido não encontrado. Importe a planilha novamente.",
  too_many_requests: "Limite de consultas atingido. Aguarde um minuto e tente novamente."
};
let owner = "", busy = false, bound = false, offset = 0, next = null, selected = null, dirty = false;

const el = id => document.getElementById(id);
const money = value => value === null || value === undefined ? "Pendente" : (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const percent = value => value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dateText = value => new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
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
  catch (error) { if (state.auth?.username === requestedOwner) { const text = errors[error.message] || "Não foi possível concluir a operação. Tente novamente."; status(text); toastError(text); } }
  finally { busy = false; controls(); if (requestedOwner !== owner) void run(load); }
}
function active(user) { return user === owner && user === state.auth?.username; }
function input() {
  return { from: el("orderMarginFrom").value, to: el("orderMarginTo").value,
    q: el("orderMarginQuery").value.trim(), status: el("orderMarginStatus").value, margin: el("orderMarginFilter").value };
}
function cell(row, text, className = "") { const td = document.createElement("td"); td.textContent = text; td.className = className; row.append(td); return td; }
function summaryCard(label, value, sub) {
  const card = document.createElement("div"); card.className = "card order-margin-kpi";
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
    summaryCard("Vendas com cálculo", money(s.salesCents), `${s.calculated} pedidos com custos conferidos`),
    summaryCard("Resultado dos pedidos", money(s.profitCents), "Depois dos custos e reembolsos informados"),
    summaryCard("Margem sobre vendas", percent(s.marginPercent), "Resultado ÷ vendas dos pedidos com cálculo"),
    summaryCard("Precisam de atenção", String(s.pending), "Pedidos pagos com custos pendentes")
  );
  const body = el("orderMarginRows"); body.replaceChildren();
  for (const item of data.records) {
    const { order: o, calculation: c } = item;
    const row = document.createElement("tr");
    const first = cell(row, `${o.id}\n${dateText(o.dateCreated)} · ${o.statusText || statusLabels[o.status] || o.status}`);
    first.className = "order-reference";
    cell(row, o.items.map(p => `${p.quantity} × ${p.title}${p.sku ? ` · ${p.sku}` : ""}`).join("\n"), "order-products");
    cell(row, money(o.grossCents), "order-number");
    cell(row, money(c.costs.feeCents), "order-number"); cell(row, money(c.costs.shippingCents), "order-number"); cell(row, money(c.costs.productCostCents), "order-number");
    cell(row, money(c.profitCents), `order-number${c.profitCents < 0 ? " margin-negative" : ""}`); cell(row, percent(c.marginPercent), "order-number");
    const stateCell = cell(row, !c.eligible ? "Fora do cálculo" : !c.ready ? "Custos pendentes" : "Conferido");
    stateCell.className = !c.ready ? "margin-pending" : "";
    const action = document.createElement("button"); action.className = "btn btn-secondary"; action.type = "button"; action.textContent = "Analisar";
    action.setAttribute("aria-label", `Analisar pedido ${o.id}`);
    action.addEventListener("click", () => void run(async user => {
      if (dirty) { status("Salve ou descarte as alterações do pedido aberto antes de analisar outro."); return; }
      const details = await apiRequest(`${BASE}/${encodeURIComponent(o.id)}`);
      if (!active(user)) return;
      renderDetail(details);
      el("orderMarginDetail").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    const td = document.createElement("td"); td.append(action); row.append(td); body.append(row);
  }
  if (!data.records.length) { const row = document.createElement("tr"); cell(row, "Nenhum pedido encontrado. Importe a planilha ou ajuste os filtros.").colSpan = 10; body.append(row); }
  el("orderMarginPage").textContent = `${data.total} pedidos · página ${offset / 50 + 1}`;
  status(data.importedAt ? `Planilha importada em ${new Date(data.importedAt).toLocaleString("pt-BR")}. Os indicadores consideram todos os pedidos do filtro com custos preenchidos e conferidos.`
    : "Importe a exportação de vendas do Mercado Livre para analisar os pedidos.");
}
function fieldHelp(field, data) {
  const c = data.calculation;
  const fallbacks = { productCostCents: [c.catalog.productCostCents, "Custo atual do cadastro por SKU"], packagingCents: [c.catalog.packagingCents, "Embalagem atual do cadastro por SKU"],
    feeOverrideCents: [data.order.saleFeeCents, "Tarifa informada na planilha"], shippingOverrideCents: [data.order.shippingCents, "Frete informado na planilha"],
    productRefundCents: [data.order.refundsKnown && data.order.refundedCents === 0 ? 0 : null, "Reembolso dos produtos"] };
  if (field === "productRefundCents" && data.order.refundedCents > 0) {
    return `A planilha informa ${money(data.order.refundedCents)} em cancelamentos/reembolsos, que podem incluir frete. Informe abaixo apenas a parcela dos produtos.`;
  }
  const fallback = fallbacks[field];
  if (!fallback) return "Informe o valor total deste pedido; use 0 se não houver custo.";
  return fallback[0] !== null && fallback[0] !== undefined ? `${fallback[1]}: ${money(fallback[0])}. Vazio usa esse valor.`
    : "Sem valor na planilha. Informe o total deste pedido; use 0 se não houver custo.";
}
function renderDetail(data) {
  selected = data; dirty = false;
  const { order: o, calculation: c, settings: s } = data;
  el("orderMarginDetail").hidden = false;
  el("orderMarginDetailTitle").textContent = `Pedido ${o.id}`;
  el("orderMarginDetailSub").textContent = `${dateText(o.dateCreated)} · ${o.statusText || statusLabels[o.status] || o.status} · ${o.items.map(item => `${item.quantity} × ${item.title}`).join("; ")}`;
  el("orderMarginResult").textContent = c.ready ? `${money(c.profitCents)} · margem ${percent(c.marginPercent)}` : "Margem pendente";
  el("orderMarginMissing").textContent = !c.eligible ? "O cálculo considera somente pedidos pagos em BRL." : c.missing.length
    ? `Falta conferir: ${c.missing.map(field => missingLabels[field] || field).join(", ")}.` : "Cálculo baseado nos custos conferidos. Despesas fixas só entram se você as incluir em outros custos.";
  const breakdown = [
    ["Venda de produtos", money(o.grossCents)], ["Tarifa", `${money(c.costs.feeCents)} · ${sourceLabels[c.sources.fee] || ""}`],
    ["Frete do vendedor", `${money(c.costs.shippingCents)} · ${sourceLabels[c.sources.shipping] || ""}`],
    ["Produtos", `${money(c.costs.productCostCents)} · ${sourceLabels[c.sources.product] || ""}`], ["Embalagem", money(c.costs.packagingCents)],
    ["Impostos", money(c.costs.taxCents)], ["Outros custos", money(c.costs.otherCents)], ["Reembolso dos produtos", money(c.costs.productRefundCents)]
  ];
  const dl = el("orderMarginBreakdown"); dl.replaceChildren();
  for (const [label, value] of breakdown) { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = label; dd.textContent = value; dl.append(dt, dd); }
  el("orderMarginSourceNote").textContent = [
    o.source ? `Importado da planilha ${o.source}.` : "Importado de planilha.",
    "A tarifa e o frete não fazem parte da exportação de vendas: informe-os nos campos abaixo quando a planilha não os trouxer.",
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
  return costs;
}
function mount() {
  el("dashboard-panel-orders").innerHTML = `
    <section class="card order-margin-intro"><div><span class="order-margin-eyebrow">PLANILHA · RESULTADO POR PEDIDO</span><h2>Saiba quanto sobra de cada venda</h2><p class="card-sub">Importe a exportação de vendas do Mercado Livre. Venda menos tarifa, frete, produto, embalagem, impostos e demais custos. Margem = resultado ÷ valor da venda.</p></div><div class="order-margin-actions"><input type="file" id="orderMarginFile" accept=".xlsx,.xls,.csv" hidden><button class="btn btn-primary" id="orderMarginImport" type="button">Importar planilha</button><button class="btn btn-secondary" id="orderMarginClear" type="button">Excluir pedidos</button></div></section>
    <section class="card"><form id="orderMarginFilters" class="order-margin-filters">
      <label class="fg"><span class="flabel">De</span><input class="finput" id="orderMarginFrom" type="date" required></label>
      <label class="fg"><span class="flabel">Até</span><input class="finput" id="orderMarginTo" type="date" required></label>
      <label class="fg order-margin-search"><span class="flabel">Pedido, produto ou SKU</span><input class="finput" id="orderMarginQuery" maxlength="100" placeholder="Buscar pedidos"></label>
      <label class="fg"><span class="flabel">Status</span><select class="finput" id="orderMarginStatus"><option value="all">Todos</option><option value="paid">Pagos</option><option value="cancelled">Cancelados</option></select></label>
      <label class="fg"><span class="flabel">Resultado</span><select class="finput" id="orderMarginFilter"><option value="all">Todos</option><option value="pending">Custos pendentes</option><option value="profit">Resultado ≥ 0</option><option value="loss">Prejuízo</option></select></label>
      <button class="btn btn-primary" type="submit">Consultar</button>
    </form><p class="card-sub">Importe o relatório de vendas do Mercado Livre (.xlsx, .xls ou .csv). Reimportar atualiza os pedidos pelo número da venda, sem duplicar. Os custos de produto e embalagem podem vir do cadastro da calculadora quando o SKU corresponde a um único produto.</p><p id="orderMarginNotice" role="status" aria-live="polite">Carregando pedidos…</p></section>
    <div class="order-margin-kpis" id="orderMarginKpis"></div>
    <section class="card"><div class="order-margin-table"><table aria-label="Resultado por pedido"><thead><tr><th>Pedido</th><th>Produtos</th><th>Venda</th><th>Tarifa</th><th>Frete</th><th>Custo produto</th><th>Resultado</th><th>Margem</th><th>Situação</th><th>Ações</th></tr></thead><tbody id="orderMarginRows"></tbody></table></div><div class="order-margin-actions"><button class="btn btn-secondary" id="orderMarginPrevious" type="button">Anterior</button><span id="orderMarginPage"></span><button class="btn btn-secondary" id="orderMarginNext" type="button">Próxima</button></div></section>
    <section class="card order-margin-detail" id="orderMarginDetail" aria-labelledby="orderMarginDetailTitle" hidden>
      <header class="order-margin-detail-header"><div><h2 id="orderMarginDetailTitle"></h2><p class="card-sub" id="orderMarginDetailSub"></p></div></header>
      <p id="orderMarginSourceNote" class="card-sub"></p>
      <div class="order-margin-detail-grid"><div class="order-margin-calculation"><span class="flabel">RESULTADO DO PEDIDO</span><strong id="orderMarginResult"></strong><p id="orderMarginMissing" class="card-sub"></p><dl id="orderMarginBreakdown"></dl></div>
      <form id="orderMarginCostForm"><h3>Custos deste pedido</h3><p class="card-sub">Os campos são totais do pedido, não valores por unidade. Valores digitados substituem a origem indicada abaixo do campo. Deixar vazio volta a usar a planilha ou o cadastro por SKU, quando disponível.</p><div class="order-margin-cost-fields" id="orderMarginCostFields"></div>
      <label class="fg"><span class="flabel">Observações</span><textarea class="finput" id="orderMarginNote" maxlength="1000" rows="2"></textarea></label>
      <label class="order-margin-review"><input id="orderMarginReviewed" type="checkbox">Conferi os custos e os valores informados, sem repetir despesas.</label><p class="card-sub" id="orderMarginDirty" hidden>Há alterações não salvas. Salve para recalcular a margem.</p>
      <div class="order-margin-actions"><button class="btn btn-primary" type="submit">Salvar e calcular margem</button><button class="btn btn-secondary" id="orderMarginDiscard" type="button">Descartar alterações</button></div></form></div>
    </section>`;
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
    const file = el("orderMarginFile").files?.[0];
    if (!file) return;
    status("Lendo a planilha de vendas…");
    const parsed = await readSheet(file);
    if (!active(user)) return;
    status(`Importando ${parsed.orders.length} pedido(s) da planilha ${parsed.fileName}…`);
    const saved = await apiRequest(`${BASE}/import`, { method: "POST", body: JSON.stringify({ orders: parsed.orders.map(order => ({ ...order, source: parsed.fileName })) }) });
    if (!active(user)) return;
    el("orderMarginFile").value = "";
    offset = 0; selected = null; dirty = false; el("orderMarginDetail").hidden = true;
    const days = parsed.orders.map(order => order.day).sort();
    if (days.length && (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000 <= 367) {
      el("orderMarginFrom").value = days[0];
      el("orderMarginTo").value = days[days.length - 1];
    }
    await load(user);
    toastSuccess(`${saved.imported} pedido(s) importados. ${parsed.warnings.join(" ")}`.trim());
  }));
  el("orderMarginClear").addEventListener("click", () => void run(async user => {
    if (!window.confirm("Excluir todos os pedidos importados desta análise? Os custos informados também serão removidos.")) return;
    await apiRequest(BASE, { method: "DELETE" });
    if (!active(user)) return;
    offset = 0; selected = null; dirty = false; next = null; el("orderMarginDetail").hidden = true; el("orderMarginKpis").replaceChildren();
    await load(user); toastSuccess("Pedidos importados excluídos.");
  }));
  el("orderMarginFilters").addEventListener("submit", event => { event.preventDefault(); offset = 0; void run(load); });
  el("orderMarginPrevious").addEventListener("click", () => { offset = Math.max(0, offset - 50); void run(load); });
  el("orderMarginNext").addEventListener("click", () => { offset = next ?? 0; void run(load); });
  el("orderMarginDetail").addEventListener("input", event => {
    if (!event.target.matches("input, textarea")) return;
    dirty = true; el("orderMarginDirty").hidden = false;
    el("orderMarginResult").textContent = "Alterações não salvas";
    el("orderMarginMissing").textContent = "Salve os custos para atualizar o resultado deste pedido.";
    if (event.target.id !== "orderMarginReviewed") el("orderMarginReviewed").checked = false;
    controls();
  });
  el("orderMarginDiscard").addEventListener("click", () => void run(async user => {
    if (!selected) return;
    const details = await apiRequest(`${BASE}/${encodeURIComponent(selected.order.id)}`);
    if (active(user)) renderDetail(details);
  }));
  el("orderMarginCostForm").addEventListener("submit", event => {
    event.preventDefault(); void run(async user => {
      const costs = readCosts();
      status("Salvando os custos e recalculando a margem…");
      const details = await apiRequest(`${BASE}/${encodeURIComponent(selected.order.id)}/costs`, { method: "POST", body: JSON.stringify({ costs, expectedUpdatedAt: selected.updatedAt }) });
      if (!active(user)) return;
      renderDetail(details); await load(user); toastSuccess("Custos salvos e margem recalculada.");
    });
  });
  window.addEventListener("beforeunload", event => {
    if (dirty && owner === state.auth?.username) { event.preventDefault(); event.returnValue = ""; }
  });
}
export function init() {
  if (!bound) { mount(); bound = true; bind(); }
  if (owner !== state.auth?.username) {
    owner = state.auth?.username || ""; selected = null; dirty = false; offset = 0; next = null;
    el("orderMarginDetail").hidden = true; el("orderMarginRows").replaceChildren(); el("orderMarginKpis").replaceChildren();
    const format = date => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    const today = new Date(), start = new Date(today.getTime());
    start.setDate(1); start.setMonth(start.getMonth() - 11);
    el("orderMarginFrom").value = format(start); el("orderMarginTo").value = format(today);
    el("orderMarginQuery").value = ""; el("orderMarginStatus").value = "all"; el("orderMarginFilter").value = "all";
  }
  if (!dirty) void run(load);
}
