import { state, parsePeriodKey } from "../../core/state.js";
import { ALL_MONTHS } from "../../core/constants.js";
import { apiRequest } from "../../core/api.js";
import { R, escapeHtml as esc, escapeAttribute as attr } from "../../core/format.js";
import { appIcon } from "../../ui/app-icons.js";
import { CATEGORIES, validDay, normalized } from "./returns-analysis.calc.mjs";
import { createMlPanel, ML_ERRORS } from "./returns-analysis-ml.ui.js";

const BASE = "/api/return-analysis";
const money = cents => cents == null ? "—" : R(cents / 100);
const dateText = value => value ? value.slice(0, 10).split("-").reverse().join("/") : "Não informada";
const el = id => document.getElementById(id);
const errors = {
  ...ML_ERRORS,
  ra_platform_required: "Escolha uma plataforma ativa para a loja. Salve alterações pendentes no cadastro antes de importar.",
  ra_shop_required: "Informe um nome para identificar a loja (até 80 caracteres). Use o mesmo nome nas próximas importações.",
  ra_invalid_data: "A base contém dados inválidos. Confira datas, quantidades e identificadores dos arquivos.",
  ra_limit: "A base da loja excede 15.000 registros. Reduza o volume dos arquivos.", ra_empty_import: "Nenhum registro disponível para importar.",
  ra_preview_required: "Confira os arquivos antes de confirmar a importação.",
  ra_preview_expired: "A base mudou em outra sessão. Confira os arquivos novamente antes de confirmar.",
  ra_invalid_range: "Escolha um intervalo válido de até 367 dias.", ra_range_too_large: "Há muitos registros neste intervalo. Reduza o período ou filtre uma loja.",
  too_many_requests: "Limite de consultas atingido. Aguarde um minuto e tente novamente."
};
let owner = "", busy = false, generation = 0, worker = null, cancelRead = null, parsed = null, pending = null, latest = null, offset = 0, timer, mlPanel;
const current = user => owner === user && state.auth?.username === user;
function message(text, error = false) { el("raNotice").textContent = text; el("raNotice").classList.toggle("ra-error", error); }
function filterValues() {
  return { from: el("raFrom").value, to: el("raTo").value, basis: el("raBasis").value, view: el("raView").value,
    platformKey: el("raPlatform").value, shopKey: el("raShop").value, reasonMode: el("raReasonMode").value,
    category: el("raCategory").value, q: el("raSearch").value.trim() };
}
function scopeSelection() { return latest?.scopes.find(scope => scope.platformKey === el("raPlatform").value && scope.shopKey === el("raShop").value); }
function controls() {
  const root = el("dashboard-panel-returnsAnalysis"); root.setAttribute("aria-busy", String(busy));
  root.querySelectorAll("button,input,select").forEach(input => { input.disabled = busy; });
  el("raConfirm").disabled = busy || !pending;
  el("raPrevious").disabled = busy || offset === 0;
  el("raNext").disabled = busy || latest?.nextOffset == null;
  el("raExportBase").disabled = busy || !scopeSelection();
  el("raClear").disabled = busy || !scopeSelection();
  el("raCancelPreview").disabled = busy && !worker;
  mlPanel?.controls(busy);
}
async function run(action) {
  if (busy) return;
  const user = owner; busy = true; controls();
  try { await action(user); }
  catch (error) { if (current(user)) { if (error.message === "ra_preview_expired") invalidatePreview(); message(errors[error.message] || error.message || "Não foi possível concluir a operação.", true); } }
  finally { if (owner === user) { busy = false; controls(); } }
}
function initialRange() {
  const period = parsePeriodKey(state.currentMonth), month = ALL_MONTHS.indexOf(period.month);
  const end = new Date(period.year, month + 1, 0), today = new Date();
  const day = period.year === today.getFullYear() && month === today.getMonth() ? today.getDate() : end.getDate();
  const prefix = `${period.year}-${String(month + 1).padStart(2, "0")}`;
  return { from: `${prefix}-01`, to: `${prefix}-${String(day).padStart(2, "0")}` };
}
function build() {
  const root = el("dashboard-panel-returnsAnalysis");
  root.innerHTML = `
    <section class="card ra-hero"><div><span class="ra-eyebrow">PÓS-VENDA · DADOS CONFERÍVEIS</span><h2>Devoluções que realmente aconteceram</h2><p>Produtos, quantidades e motivos das devoluções físicas finalizadas. Solicitações abertas e reembolsos sem retorno não entram nos rankings.</p></div><div class="ra-actions"><button class="btn btn-primary" id="raOpenImport" type="button">${appIcon("upload")}Importar relatórios</button><button class="btn btn-secondary" id="raOpenMl" type="button">${appIcon("refresh")}Sincronizar Mercado Livre</button></div></section>
    <section class="card ra-filters" aria-label="Filtros da análise de devoluções">
      <label class="fg"><span class="flabel">De</span><input class="finput" type="date" id="raFrom"></label><label class="fg"><span class="flabel">Até</span><input class="finput" type="date" id="raTo"></label>
      <label class="fg"><span class="flabel">Analisar por</span><select class="finput" id="raBasis"><option value="completion">Data de conclusão</option><option value="sale">Data da venda</option></select></label>
      <label class="fg"><span class="flabel">Plataforma</span><select class="finput" id="raPlatform"><option value="">Todas as plataformas</option></select></label>
      <label class="fg"><span class="flabel">Loja</span><select class="finput" id="raShop"><option value="">Todas as lojas</option></select></label>
      <label class="fg ra-search"><span class="flabel">Buscar pedido, devolução, SKU ou produto</span><input class="finput" type="search" id="raSearch" maxlength="120" placeholder="Ex.: SKU, número do pedido ou motivo"></label>
      <button class="btn btn-secondary" id="raRefresh" type="button">${appIcon("refresh")}Atualizar</button>
    </section>
    <p class="ra-notice" id="raNotice" role="status" aria-live="polite">Consultando a base de análise…</p>
    <div class="ra-kpis" id="raKpis"></div><div class="ra-category-chips" id="raCategoryChips" aria-label="Situações das ocorrências"></div>
    <div id="raEmpty" class="card ra-empty" hidden>${appIcon("returns")}<h2>Comece importando ou consultando a API</h2><p>Shopee: importe devoluções detalhadas, pedidos atuais e anteriores e, se disponível, as estatísticas. Mercado Livre: use a conta já conectada, sem planilhas. Minha Renda não é necessário.</p><button class="btn btn-primary" type="button" data-ra-import>Selecionar arquivos</button></div>
    <details class="card ra-import" id="raMlBox"></details>
    <div class="ra-rank-grid"><section class="card"><div class="card-header"><div><h2 class="card-title">Produtos mais devolvidos</h2><p class="card-sub">Somente devoluções físicas finalizadas. Produtos e SKUs não são misturados entre lojas.</p></div><select class="finput" id="raProductMode" aria-label="Agrupar produtos por"><option value="product">Produto / SKU principal</option><option value="sku">SKU da variação</option></select></div><div id="raProducts"></div></section>
      <section class="card"><div class="card-header"><div><h2 class="card-title">Motivos mais frequentes</h2><p class="card-sub">Categorias sugeridas não substituem o motivo original da plataforma.</p></div><select class="finput" id="raReasonMode" aria-label="Origem dos motivos"><option value="suggested">Sugeridos pelas observações</option><option value="official">Motivos oficiais</option></select></div><div id="raReasons"></div></section></div>
    <section class="card"><div class="card-header"><div><h2 class="card-title">Dias com devoluções finalizadas</h2><p class="card-sub">Shopee: última data entre recebimento e reembolso. API Mercado Livre: encerramento e recebimento comprovados, sem presumir data do crédito. No modo venda, usa a venda original.</p></div></div><div class="ra-timeline" id="raTimeline" tabindex="0" role="region" aria-label="Evolução diária das devoluções"></div></section>
    <section class="card"><div class="card-header"><h2 class="card-title">Por plataforma</h2></div><div class="ra-table-wrap" tabindex="0" role="region" aria-label="Devoluções finalizadas por plataforma"><table class="ra-table"><thead><tr><th>Plataforma</th><th>Devoluções</th><th>Unidades</th><th>Reembolsos informados</th></tr></thead><tbody id="raPlatforms"></tbody></table></div></section>
    <details class="card ra-reconciliation" open><summary>Conferência com o painel da plataforma</summary><p class="card-sub">Métricas comerciais não são o extrato financeiro. A conferência usa plataforma, loja e intervalo, sem aplicar a busca por produto/motivo ou o filtro de situação.</p><label class="fg ra-view-label"><span class="flabel">Visão da estatística Shopee</span><select class="finput" id="raView"><option value="placed">Pedido Feito</option><option value="paid">Produto Pago</option></select></label><p class="ra-notice" id="raCoverage"></p><div class="ra-table-wrap" tabindex="0" role="region" aria-label="Conferência de totais"><table class="ra-table"><thead><tr><th>Indicador</th><th>Estatística da plataforma</th><th>Detalhe dos arquivos</th><th>Leitura</th></tr></thead><tbody id="raReconciliation"></tbody></table></div></details>
    <section class="card"><div class="card-header"><div><h2 class="card-title">Ocorrências e rastreabilidade</h2><p class="card-sub">Abra um caso para conferir as evidências e a origem. Pendentes usam a data de movimentação disponível, sem serem tratados como finalizados.</p></div><select class="finput" id="raCategory" aria-label="Situação das ocorrências"><option value="all">Todas para conferência</option>${Object.entries(CATEGORIES).map(([key, label]) => `<option value="${key}">${esc(label)}</option>`).join("")}</select></div>
      <div class="ra-table-wrap" tabindex="0" role="region" aria-label="Ocorrências de devoluções"><table class="ra-table ra-records-table"><thead><tr><th>Pedido / devolução</th><th>Produto / SKU</th><th>Situação</th><th>Data do filtro</th><th>Valor informado</th><th></th></tr></thead><tbody id="raRows"></tbody></table></div>
      <div class="ra-pagination"><span id="raPage"></span><div><button class="btn btn-secondary" id="raPrevious" type="button">Anterior</button><button class="btn btn-secondary" id="raNext" type="button">Próxima</button></div></div>
    </section><section class="card ra-detail" id="raDetail" hidden></section>
    <details class="card ra-import" id="raImportBox"><summary>Importar e cruzar relatórios</summary><p class="card-sub">Shopee: selecione pedidos, cancelamentos, devoluções detalhadas e estatísticas da mesma loja. Pode incluir meses anteriores. Outras plataformas: use o modelo padrão. Esta etapa não conecta novas APIs.</p>
      <div class="ra-import-fields"><label class="fg"><span class="flabel">Plataforma de destino</span><select class="finput" id="raImportPlatform"></select></label><label class="fg"><span class="flabel">Identificação da loja</span><input class="finput" id="raImportShop" maxlength="80" placeholder="Ex.: minha_loja" autocomplete="off"></label><label class="fg ra-files"><span class="flabel">Arquivos da mesma loja (até 20 arquivos e 30 MB no total)</span><input class="finput" id="raFiles" type="file" multiple accept=".xlsx,.xls,.csv,.json"></label></div>
      <p class="ra-privacy">A leitura ocorre no navegador. Só campos necessários à análise são enviados; nomes, CPF, telefone e endereços dos compradores não são importados. Detalhes pessoais identificados nas observações são omitidos.</p>
      <div class="ra-actions"><button class="btn btn-primary" id="raPrepare" type="button">Conferir arquivos</button><button class="btn btn-secondary" id="raCancelPreview" type="button">Cancelar prévia</button><button class="btn btn-secondary" id="raTemplate" type="button">Baixar modelo padrão</button></div>
      <div class="ra-preview" id="raPreview" aria-live="polite"></div><button class="btn btn-primary" id="raConfirm" type="button" disabled>Confirmar importação na análise</button>
      <p class="card-sub">Reimportar atualiza os identificadores presentes, sem somar outra vez. Registros ausentes no novo arquivo não são apagados. Use relatórios recentes. Seus lançamentos, metas e projeções de vendas não são alterados.</p>
    </details>
    <section class="card ra-data-actions"><div><h2 class="card-title">Seus dados, conferíveis</h2><p class="card-sub">Exporte as ocorrências do filtro ou uma base JSON da loja selecionada. Essa base é separada do backup de lançamentos e pode ser reimportada aqui.</p></div><div class="ra-actions"><button class="btn btn-secondary" id="raExportCsv" type="button">Exportar ocorrências CSV</button><button class="btn btn-secondary" id="raExportBase" type="button" title="Selecione uma plataforma e uma loja">Exportar base JSON</button><button class="btn btn-secondary" id="raClear" type="button">Excluir base da loja</button></div></section>
    <details class="card ra-method"><summary>Regras e limitações da análise</summary><p>Nas planilhas, o ranking exige status final reconhecido, data do reembolso, rastreamento de retorno concluído com data e ausência de contestação indicada. Na API Mercado Livre, exige devolução entregue e encerrada, dinheiro devolvido, quantidade/item associados e recebimento final datado, sem revisão/contestação pendente. Entrega apenas no warehouse não comprova recebimento no vendedor; restock no Mercado Livre exige revisão final compatível.</p><p>Uma devolução pode ter vários itens: o caso é contado uma vez por devolução/pedido e as quantidades vêm dos itens. Não rateamos um reembolso total entre produtos sem informação explícita. Na API, o total de reembolso do pedido aparece separadamente e não é atribuído a um caso. Valores ausentes ficam pendentes. Rankings não provam taxa de defeito ou responsabilidade do vendedor.</p><p>Produtos usam o SKU principal da própria loja; quando ausente, o nome do produto. Motivos sugeridos são regras de leitura das observações, sujeitos à sua conferência; a API preserva os motivos oficiais e não busca mensagens de compradores. Datas de venda, recebimento, encerramento e reembolso não são intercambiáveis. Esta página não transfere ocorrências automaticamente para o mês anterior nem modifica o fechamento até o dia 9 usado nas projeções.</p><p id="raHistory"></p></details>`;
  const range = initialRange(); el("raFrom").value = range.from; el("raTo").value = range.to; el("raCategory").value = "completed";
  const active = state.platforms.filter(platform => !platform.archived);
  el("raImportPlatform").innerHTML = '<option value="">Selecione a plataforma</option>' + active.map(platform => `<option value="${attr(platform.key)}">${esc(platform.name)}</option>`).join("");
  const suggested = active.filter(platform => /shopee/.test(normalized(platform.name + " " + platform.key)));
  if (suggested.length === 1) el("raImportPlatform").value = suggested[0].key;
  mlPanel = createMlPanel({ root: el("raMlBox"), ...range, run, current, controlsChanged: controls, onApplied: async (result, user) => {
    if (!current(user)) return;
    latest ||= { scopes: [] };
    if (!latest.scopes.some(scope => scope.platformKey === result.scope.platformKey && scope.shopKey === result.scope.shopKey)) latest.scopes.push(result.scope);
    selectors(); el("raPlatform").value = result.scope.platformKey; selectors(); el("raShop").value = result.scope.shopKey;
    el("raFrom").value = result.from; el("raTo").value = result.to; offset = 0; invalidatePreview(); await refresh(user);
    message("Sincronização do Mercado Livre confirmada na análise. Lançamentos e projeções de vendas preservados.");
  } });
  el("raOpenMl").onclick = () => mlPanel.open();
  bind(root);
}
function platformName(key) { return state.platforms.find(platform => platform.key === key)?.name || key; }
function selectors() {
  const selectedPlatform = el("raPlatform").value, selectedShop = el("raShop").value;
  const keys = new Set([...state.platforms.map(platform => platform.key), ...(latest?.scopes || []).map(scope => scope.platformKey)]);
  el("raPlatform").innerHTML = '<option value="">Todas as plataformas</option>' + [...keys].map(key => `<option value="${attr(key)}">${esc(platformName(key))}</option>`).join("");
  el("raPlatform").value = selectedPlatform;
  const shops = (latest?.scopes || []).filter(scope => scope.platformKey === selectedPlatform);
  el("raShop").innerHTML = '<option value="">Todas as lojas</option>' + shops.map(scope => `<option value="${attr(scope.shopKey)}">${esc(scope.shopName)}</option>`).join("");
  el("raShop").value = shops.some(scope => scope.shopKey === selectedShop) ? selectedShop : "";
}
async function refresh(user = owner) {
  const ticket = ++generation, filters = filterValues();
  message("Consultando a base de análise…");
  const data = await apiRequest(`${BASE}?${new URLSearchParams({ ...filters, offset })}`);
  if (!current(user) || ticket !== generation) return;
  latest = data; selectors(); render(data); controls();
}
function kpi(label, value, note) { return `<section class="card ra-kpi"><span>${label}</span><strong>${value}</strong><small>${note}</small></section>`; }
function bars(rows, product = false) {
  if (!rows.length) return '<p class="ra-muted">Nenhuma devolução física finalizada neste recorte.</p>';
  const max = Math.max(...rows.map(row => row.cases), 1);
  return rows.slice(0, 12).map(row => `<div class="ra-rank"><div class="ra-rank-title"><strong>${esc(row.label)}</strong><b>${row.cases}</b></div>${product && row.product && row.product !== row.label ? `<small>${esc(row.product)}</small>` : ""}${product ? `<small>${esc(platformName(row.platformKey))} · ${esc(row.shopName)}</small>` : ""}<div class="ra-track"><span style="width:${(row.cases / max * 100).toFixed(1)}%"></span></div><small>${row.cases} caso(s) · ${row.units} unidade(s)${row.missingQuantity ? " · quantidade parcial" : ""}</small></div>`).join("") + (rows.length > 12 ? `<p class="ra-muted">12 primeiros de ${rows.length} grupos. Use a busca ou exporte as ocorrências para conferir todos.</p>` : "");
}
function render(data) {
  const g = data.groups, attention = g.pending.cases + g.returnedPending.cases + g.review.cases;
  const completedAmountNote = g.completed.refundCents === null ? "Nenhum valor por devolução informado; o total do pedido fica separado." :
    g.completed.missingAmounts ? `${g.completed.missingAmounts} valor(es) pendente(s). Soma parcial dos valores informados.` : "Valores informados, sem conciliação de extrato.";
  el("raKpis").innerHTML = kpi("Devoluções físicas finalizadas", g.completed.cases, `${g.completed.orders} pedido(s) · ${g.completed.units} unidade(s)${g.completed.missingQuantities ? " · quantidade parcial" : ""}`) +
    kpi("Reembolsos dessas devoluções", money(g.completed.refundCents), completedAmountNote) +
    kpi("Apenas reembolso", g.refundOnly.cases, `${money(g.refundOnly.refundCents)}${g.refundOnly.missingAmounts ? " · valor parcial/pendente" : ""} · sem contar retorno físico`) +
    kpi("Precisam de atenção", attention, "Em andamento, validação pendente ou contestação");
  el("raCategoryChips").innerHTML = Object.entries(CATEGORIES).map(([key, label]) => `<button class="ra-chip ra-${key}" type="button" data-ra-category="${key}" aria-pressed="${el("raCategory").value === key}">${esc(label)} <b>${g[key].cases}</b></button>`).join("");
  el("raEmpty").hidden = data.scopes.some(scope => scope.records > 0);
  el("raProducts").innerHTML = bars(el("raProductMode").value === "sku" ? data.skus : data.products, true); el("raReasons").innerHTML = bars(data.reasons);
  const max = Math.max(1, ...data.days.map(day => day.cases));
  el("raTimeline").innerHTML = data.days.length ? data.days.map(day => `<div class="ra-day" title="${attr(`${dateText(day.label)}: ${day.cases} devoluções finalizadas`)}"><b>${day.cases}</b><div><span style="height:${Math.max(2, day.cases / max * 100).toFixed(1)}%"></span></div><small>${dateText(day.label).slice(0, 5)}</small></div>`).join("") : '<p class="ra-muted">Nenhum dia com devoluções finalizadas no recorte.</p>';
  el("raPlatforms").innerHTML = data.platforms.map(row => `<tr><th>${esc(platformName(row.label))}</th><td>${row.cases}</td><td>${row.units}</td><td>${money(row.refundCents)}</td></tr>`).join("") || '<tr><td colspan="4">Sem devoluções físicas finalizadas para exibir.</td></tr>';
  renderReconciliation(data.reconciliation);
  el("raRows").innerHTML = data.records.map((row, index) => `<tr><th><strong>${esc(row.orderId)}</strong><small>${esc(row.id)} · ${esc(platformName(row.platformKey))} / ${esc(row.shopName)}</small></th><td>${row.items.map(item => `<div>${esc(item.product || "Produto não identificado")}<small>${esc(item.sku || "Sem SKU")} · ${item.quantity ?? "?"} un.</small></div>`).join("") || "Itens não identificados"}</td><td><span class="ra-chip ra-${row.category}">${esc(CATEGORIES[row.category])}</span></td><td>${dateText(row.date)}</td><td>${money(row.refundCents)}${row.category !== "completed" && row.category !== "refundOnly" ? '<small>Não somado como finalizado</small>' : ""}</td><td><button class="btn btn-secondary" type="button" data-ra-open="${index}" aria-label="Conferir devolução ${attr(row.id)}">Conferir</button></td></tr>`).join("") || '<tr><td colspan="6">Nenhuma ocorrência nesta situação e período. Ajuste os filtros ou importe os relatórios.</td></tr>';
  el("raPage").textContent = `${data.tableTotal} ocorrência(s) · página ${offset / 50 + 1}`;
  el("raDetail").hidden = true;
  el("raHistory").textContent = data.imports.length ? `Últimas importações: ${data.imports.slice(0, 5).map(item => `${item.shopKey} · ${new Date(item.importedAt).toLocaleString("pt-BR")} · ${item.sources.join(", ")}`).join("; ")}.` : "Nenhuma importação gravada ainda.";
  const missing = [data.missingOrders ? `${data.missingOrders} ocorrência(s) sem pedido cruzado: importe os pedidos dos meses anteriores` : "", data.missingItems ? `${data.missingItems} caso(s) com item sem correspondência` : "", data.unknownDates ? `${data.unknownDates} ocorrência(s) sem data útil, fora do recorte` : ""].filter(Boolean);
  message(missing.length ? missing.join(". ") + "." : "Dados carregados. Rankings usam somente devoluções físicas finalizadas; os demais casos permanecem disponíveis para conferência.");
}
function renderReconciliation(r) {
  const reported = r.reported, detail = r.detailed;
  const compare = (a, b) => a == null || b == null ? "Dados insuficientes" : a === b ? "Quantidade confere" : "Diferença a conferir";
  const rows = [
    ["Pedidos", reported.orders, detail.orders, compare(reported.orders, detail.orders), false],
    ["Pedidos cancelados", reported.cancelledOrders, detail.cancelledOrders, compare(reported.cancelledOrders, detail.cancelledOrders), false],
    ["Pedidos devolvidos / reembolsados", reported.returnedOrders, detail.returnedOrders, `${compare(reported.returnedOrders, detail.returnedOrders)} · não comprova retorno físico`, false],
    ["Vendas (BRL) × subtotal dos produtos", reported.salesCents, detail.subtotalCents, "Conceitos distintos; não conciliado por preço/ajuste", true],
    ["Vendas sem os descontos da Shopee", reported.salesWithoutShopeeCents, null, "Métrica comercial da estatística", true],
    ["Vendas canceladas", reported.cancelledCents, null, "Não somadas às devoluções físicas", true],
    ["Vendas devolvidas/reembolsadas × reembolso datado", reported.returnedCents, detail.refundDatedCents, r.differenceCents == null ? "Sem estatística para comparar" : `Diferença: ${money(r.differenceCents)} · não conciliada financeiramente`, true]
  ];
  el("raReconciliation").innerHTML = rows.map(([label, a, b, note, monetary]) => `<tr><th>${label}</th><td>${monetary ? money(a) : a ?? "—"}</td><td>${monetary ? money(b) : b ?? "—"}</td><td>${esc(note)}</td></tr>`).join("");
  if (r.api?.orders) el("raReconciliation").insertAdjacentHTML("beforeend", [
    ["API Mercado Livre — pedidos no recorte", r.api.orders, "Pedidos únicos em BRL da base consultada; não é métrica comercial do painel"],
    ["API Mercado Livre — venda de produtos", money(r.api.salesCents), "Valor dos itens dos pedidos consultados, antes de tarifas e custos"],
    ["API Mercado Livre — cancelados", r.api.cancelledOrders, "Cancelamentos separados das devoluções físicas"],
    ["API Mercado Livre — reembolso total dos pedidos", money(r.api.refundedCents), `Pode incluir frete e outros casos; não rateado por devolução. ${r.api.missingRefunds} pedido(s) sem valor confirmado; soma parcial quando houver pendências.`]
  ].map(([label, value, note]) => `<tr><th>${label}</th><td>—</td><td>${esc(String(value))}</td><td>${esc(note)}</td></tr>`).join(""));
  const partial = r.coverage.some(scope => !scope.complete) || r.missingStatsScopes;
  el("raCoverage").textContent = !r.hasStats ? (r.api?.orders ? "A API do Mercado Livre fornece dados operacionais, não as estatísticas comerciais da Shopee. Os totais operacionais estão separados abaixo e não são apresentados como igualdade com o painel." : "Sem estatística comercial neste recorte. Importe o relatório de desempenho para comparar com o painel; não usamos os totais dos lançamentos como substituto.") :
    `Estatísticas disponíveis de ${dateText(r.availableFrom)} a ${dateText(r.availableTo)}.${partial ? " Cobertura parcial: ajuste o intervalo ao mesmo corte dos arquivos antes de comparar os totais." : " Cobertura diária completa do intervalo nas lojas com estatística."} A data de conclusão do ranking não altera a data de criação/pagamento usada nesta conferência.${detail.missingRefundAmounts ? ` ${detail.missingRefundAmounts} valor(es) detalhado(s) está(ão) pendente(s); soma parcial.` : ""}${r.missingStatsAmounts ? " Há valores comerciais ausentes; suas somas são parciais." : ""}`;
}
function detail(index) {
  const row = latest?.records[index]; if (!row) return;
  const values = [
    ["Situação na análise", CATEGORIES[row.category]], ["Status no relatório", row.status || "Em branco — não presumido"], ["Solução", row.solution || "Não informada"],
    ["Data da venda", dateText(row.soldAt)], ["Recebimento informado", `${dateText(row.deliveredAt)} · ${row.tracking || "Sem rastreamento"}`], ["Data do reembolso", dateText(row.refundAt)],
    ["Valor informado no relatório", money(row.refundCents)], ["Motivo oficial", row.reason || "Não informado"], ["Motivo sugerido (conferir)", row.suggestedReason],
    ["Observação do comprador", row.note || "Não informada"], ["Contestação indicada", row.dispute || "Não informada"], ["Observação do vendedor", row.sellerNote || "Não informada"],
    ["Origem da devolução", `${row.source.file} · ${row.source.sheet}${row.source.kind === "api" ? "" : ` · linha ${row.source.row}`}`],
    ["Cruzamento do pedido", row.linkedOrder ? `${row.linkedItems} de ${row.items.length} item(ns) correspondido(s) · ${row.linkedSource.file} · ${row.linkedSource.kind === "api" ? row.linkedSource.sheet : `linha ${row.linkedSource.row}`}` : "Sem correspondência: importe ou consulte o pedido correto"]
  ];
  if (row.api) values.push(["Conta / devolução na API", `${row.api.sellerId} / ${row.api.returnId || "Não confirmada"}`],
    ["Reclamações associadas", row.api.claims.map(claim => `${claim.id}: ${claim.status} / ${claim.stage} / ${claim.resolution || "Sem resolução"}`).join("; ")],
    ["Status do dinheiro / encerramento", `${row.api.moneyStatus || "Não informado"} · ${dateText(row.api.closedAt)} (não é data de crédito)`],
    ["Recebimento logístico", row.api.shipments.map(shipment => `${shipment.id}: ${shipment.type} / ${shipment.destination} / ${shipment.status} · ${dateText(shipment.deliveredAt)}`).join("; ") || "Sem retorno físico comprovado"],
    ["Revisões da devolução", row.api.reviews.map(review => `${review.stage} / vendedor: ${review.sellerStatus || "Não informado"} / destino: ${review.destination || "Não informado"}${review.sellerReason ? " / " + review.sellerReason : ""}`).join("; ") || "Não informadas ou não exigidas"],
    ["Reembolso total do pedido (não atribuído ao caso)", money(row.api.orderRefundCents)], ["Pendências de comprovação", row.api.issues.join("; ") || "Nenhuma divergência técnica indicada. Confira os status e revisões acima."]);
  el("raDetail").innerHTML = `<div class="card-header"><div><h2 class="card-title">Devolução ${esc(row.id)}</h2><p class="card-sub">Pedido ${esc(row.orderId)} · ${esc(row.shopName)}</p></div><button type="button" class="btn btn-secondary" id="raCloseDetail">Fechar</button></div><dl>${values.map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl><p class="card-sub">O valor preenchido em um caso pendente/cancelado não comprova desembolso. Uma contestação indicada não é resolvida automaticamente pelo rastreamento.</p>`;
  el("raDetail").hidden = false; el("raCloseDetail").onclick = () => { el("raDetail").hidden = true; };
  el("raDetail").scrollIntoView({ block: "start", behavior: "smooth" });
}
function invalidatePreview() { pending = null; el("raConfirm").disabled = true; el("raPreview").replaceChildren(); }
function stopWorker() { worker?.terminate(); worker = null; cancelRead?.(new Error("Leitura cancelada.")); cancelRead = null; }
async function readFiles(files, user) {
  if (!files.length) throw new Error("Selecione os relatórios para conferir.");
  if (files.length > 20 || files.some(file => file.size > 10 * 1024 * 1024) || files.reduce((sum, file) => sum + file.size, 0) > 30 * 1024 * 1024) throw new Error("Use até 20 arquivos, no máximo 10 MB cada e 30 MB no total.");
  if (files.some(file => /\.json$/i.test(file.name)) && files.length !== 1) throw new Error("Reimporte uma base JSON sozinha, sem outras planilhas no mesmo lote.");
  const buffers = await Promise.all(files.map(async file => ({ name: file.name, modifiedAt: file.lastModified, buffer: await file.arrayBuffer() })));
  if (!current(user)) throw new Error("Leitura cancelada: a sessão mudou.");
  return new Promise((resolve, reject) => {
    worker = new Worker("/scripts/features/returns-analysis/returns-analysis.worker.js"); cancelRead = reject;
    worker.onmessage = ({ data }) => {
      if (data.progress) { if (current(user)) el("raPreview").textContent = data.progress; return; }
      worker.terminate(); worker = null; cancelRead = null;
      if (data.error) reject(new Error(data.error)); else resolve(data.result);
    };
    worker.onerror = () => { worker?.terminate(); worker = null; cancelRead = null; reject(new Error("Falha ao ler os arquivos. Confira o formato e tente novamente.")); };
    controls();
    worker.postMessage({ files: buffers }, buffers.map(file => file.buffer));
  });
}
async function prepare(user) {
  invalidatePreview();
  if (!el("raImportPlatform").value) throw new Error("Selecione a plataforma de destino.");
  if (!parsed) {
    const result = await readFiles([...el("raFiles").files], user);
    if (!current(user)) return;
    parsed = result;
  }
  if (!current(user)) return;
  if (!el("raImportShop").value.trim() && parsed.suggestedShop) el("raImportShop").value = parsed.suggestedShop;
  const body = { platformKey: el("raImportPlatform").value, shopName: el("raImportShop").value.trim(), data: parsed.data };
  if (!body.shopName) throw new Error("Informe a identificação da loja e confira novamente.");
  const serialized = JSON.stringify(body);
  if (new Blob([serialized]).size > 4 * 1024 * 1024) throw new Error("Os dados extraídos ultrapassam 4 MB. Divida a importação em lotes menores.");
  const preview = await apiRequest(`${BASE}/preview`, { method: "POST", body: serialized });
  if (!current(user)) return;
  pending = { body, preview, owner: user };
  const names = { orders: "Pedidos únicos", cases: "Devoluções / solicitações", stats: "Dias por visão comercial" };
  el("raPreview").innerHTML = `<h3>Confira antes de gravar: ${esc(preview.scope.shopName)}</h3><p>${esc(platformName(body.platformKey))} · apenas dados da análise, sem alterar o dashboard de vendas.</p><div class="ra-table-wrap"><table class="ra-table"><thead><tr><th>Tipo</th><th>Novos</th><th>Atualizados</th><th>Sem alteração</th><th>Total da base após o lote</th></tr></thead><tbody>${Object.entries(preview.changes).map(([kind, counts]) => `<tr><th>${names[kind]}</th><td>${counts.added}</td><td>${counts.updated}</td><td>${counts.unchanged}</td><td>${preview.counts[kind]}</td></tr>`).join("")}</tbody></table></div><p>Classificação de toda a base da loja após o lote, antes dos filtros: ${Object.entries(preview.groups).map(([key, value]) => `${esc(CATEGORIES[key])}: <b>${value}</b>`).join(" · ")}.</p>${parsed.warnings.map(warning => `<p class="ra-warning">${esc(warning)}</p>`).join("")}${preview.transitions.length ? `<p class="ra-warning">Mudanças de situação: ${preview.transitions.map(item => `${esc(item.id)}: ${esc(CATEGORIES[item.before])} → ${esc(CATEGORIES[item.after])}`).join("; ")}. Confira se selecionou os relatórios mais recentes.</p>` : ""}<details><summary>Arquivos e abas reconhecidos</summary><ul>${parsed.manifest.map(item => `<li>${esc(item.file)} · ${esc(item.sheet)} · ${item.records} registro(s)</li>`).join("") || "<li>Base JSON do Kanri</li>"}</ul></details>`;
  const linkage = document.createElement("p");
  linkage.className = preview.linkage.missingOrders || preview.linkage.missingItems ? "ra-warning" : "";
  linkage.textContent = `Cruzamento após o lote: ${preview.linkage.missingOrders} caso(s) sem pedido e ${preview.linkage.missingItems} caso(s) com item sem correspondência.${preview.linkage.missingOrders ? " Importe também pedidos anteriores para completar a conferência." : ""}`;
  el("raPreview").append(linkage);
  message("Prévia preparada. Nada foi gravado ainda. Confira a loja, os totais e as situações antes de confirmar.");
}
async function confirm(user) {
  if (!pending || pending.owner !== user) throw new Error("Confira os arquivos novamente.");
  const importData = pending;
  await apiRequest(`${BASE}/import`, { method: "POST", body: JSON.stringify({ ...importData.body, fingerprint: importData.preview.fingerprint }) });
  if (!current(user)) return;
  const dates = parsed.data.stats.map(row => row.date).sort();
  if (dates.length) { el("raFrom").value = dates[0]; el("raTo").value = dates.at(-1); }
  // As opções da loja serão preenchidas pela próxima consulta.
  const platformKey = importData.preview.scope.platformKey, shopKey = importData.preview.scope.shopKey;
  latest ||= { scopes: [] };
  if (!latest.scopes.some(scope => scope.platformKey === platformKey && scope.shopKey === shopKey)) latest.scopes.push(importData.preview.scope);
  selectors(); el("raPlatform").value = platformKey; selectors(); el("raShop").value = shopKey;
  invalidatePreview(); parsed = null; el("raFiles").value = ""; offset = 0;
  await refresh(user); message("Importação salva no servidor. Repetir os mesmos arquivos não duplica os registros.");
}
function download(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type })); const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = value => { const text = String(value ?? ""); return `"${(/^[\s]*[=+\-@\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`; };
function csv(rows) { return "\ufeff" + rows.map(row => row.map(csvCell).join(";")).join("\r\n"); }
async function exportCsv(user) {
  const data = await apiRequest(`${BASE}?${new URLSearchParams({ ...filterValues(), export: "1" })}`);
  if (!current(user)) return;
  const rows = [["Plataforma", "Loja", "ID da devolução", "ID do pedido", "Produto", "SKU", "Quantidade", "Situação na análise", "Status original", "Venda", "Entrega devolução", "Reembolso", "Valor informado total do caso (só primeira linha)", "Motivo oficial", "Motivo sugerido", "Origem", "Aba ou endpoint", "Linha do arquivo", "Encerramento API (não data de crédito)", "Devolução na API", "Reclamações associadas", "Pendências API"]];
  for (const row of data.records) (row.items.length ? row.items : [{}]).forEach((item, index) => rows.push([platformName(row.platformKey), row.shopName, row.id, row.orderId, item.product, item.sku, item.quantity, CATEGORIES[row.category], row.status,
    row.soldAt, row.deliveredAt, row.refundAt, index === 0 && row.refundCents !== null ? (row.refundCents / 100).toFixed(2).replace(".", ",") : "", row.reason, row.suggestedReason, row.source.file, row.source.sheet, row.source.kind === "api" ? "" : item.row || row.source.row,
    row.api?.closedAt || "", row.api?.returnId || "", row.api?.claims.map(claim => claim.id).join("; ") || "", row.api?.issues.join("; ") || ""]));
  download(csv(rows), `devolucoes-${filterValues().from}-${filterValues().to}.csv`, "text/csv;charset=utf-8");
}
function template() {
  download(csv([["ID da Devolução", "ID do pedido", "Data da venda", "Data do reembolso", "Data de entrega da devolução", "Status da Devolução / Reembolso", "Solução para Retorno e Reembolso", "Status de rastreamento de devolução", "Produto", "SKU", "SKU principal", "Variação", "Quantidade devolvida", "Valor reembolsado (R$)", "Motivo da Devolução", "Observações da Devolução", "Motivo da disputa", "Observação do vendedor"]]), "modelo-analise-devolucoes.csv", "text/csv;charset=utf-8");
  message("Modelo baixado. Preencha uma linha por item e datas com ano. Para finalizadas: status Aprovada, solução Retorno e Reembolso, rastreamento Devolução concluída e as datas de entrega e reembolso. Não repita o mesmo item em duas linhas.");
}
function openImport() { el("raImportBox").open = true; el("raImportBox").scrollIntoView({ block: "start", behavior: "smooth" }); el("raImportShop").focus({ preventScroll: true }); }
function bind(root) {
  root.addEventListener("change", event => {
    const id = event.target.id;
    if (id === "raProductMode") { if (latest) el("raProducts").innerHTML = bars(event.target.value === "sku" ? latest.skus : latest.products, true); return; }
    if (["raFiles", "raImportPlatform", "raImportShop"].includes(id)) { if (id === "raFiles") parsed = null; invalidatePreview(); return; }
    if (["raFrom", "raTo", "raBasis", "raPlatform", "raShop", "raReasonMode", "raCategory", "raView"].includes(id)) {
      if (id === "raPlatform") { el("raShop").value = ""; selectors(); }
      offset = 0; void run(refresh);
    }
  });
  el("raImportShop").addEventListener("input", invalidatePreview);
  el("raSearch").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { offset = 0; void run(refresh); }, 350); });
  root.addEventListener("click", event => {
    const open = event.target.closest("[data-ra-open]"); if (open) detail(Number(open.dataset.raOpen));
    const category = event.target.closest("[data-ra-category]"); if (category) { el("raCategory").value = category.dataset.raCategory; offset = 0; void run(refresh); }
    if (event.target.closest("[data-ra-import]")) openImport();
  });
  el("raOpenImport").onclick = openImport;
  el("raRefresh").onclick = () => { offset = 0; void run(refresh); };
  el("raPrepare").onclick = () => void run(prepare);
  el("raConfirm").onclick = () => void run(confirm);
  el("raCancelPreview").onclick = () => { stopWorker(); parsed = null; invalidatePreview(); message("Prévia descartada. Nenhum registro foi alterado."); };
  el("raPrevious").onclick = () => { offset = Math.max(0, offset - 50); void run(refresh); };
  el("raNext").onclick = () => { if (latest?.nextOffset != null) { offset = latest.nextOffset; void run(refresh); } };
  el("raTemplate").onclick = template;
  el("raExportCsv").onclick = () => void run(exportCsv);
  el("raExportBase").onclick = () => void run(async user => {
    const selected = scopeSelection(); if (!selected) return;
    const base = await apiRequest(`${BASE}/export?${new URLSearchParams({ platformKey: selected.platformKey, shopKey: selected.shopKey })}`);
    if (current(user)) download(JSON.stringify(base, null, 2), `base-devolucoes-${selected.shopKey}.json`, "application/json");
  });
  el("raClear").onclick = () => void run(async user => {
    const selected = scopeSelection(); if (!selected || !window.confirm(`Excluir somente a base de análise da loja ${selected.shopName}? Os lançamentos de vendas e devoluções do dashboard não serão alterados. Exporte a base JSON antes se precisar preservá-la.`)) return;
    await apiRequest(BASE, { method: "DELETE", body: JSON.stringify({ platformKey: selected.platformKey, shopKey: selected.shopKey, expectedVersion: selected.version }) });
    if (current(user)) { invalidatePreview(); offset = 0; await refresh(user); message("Base da análise excluída. Lançamentos e projeções do dashboard preservados."); }
  });
}
export function init() {
  if (!state.auth?.username) return;
  if (owner !== state.auth.username || !el("raFrom")) {
    stopWorker(); clearTimeout(timer); generation++; owner = state.auth.username; busy = false; latest = null; pending = null; parsed = null; offset = 0; build();
  }
  if (!busy) void run(async user => { await refresh(user); if (current(user)) await mlPanel.load(user); });
}
