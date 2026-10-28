import { apiRequest } from "../../core/api.js";
import { state } from "../../core/state.js";
import { escapeHtml as esc, escapeAttribute as attr } from "../../core/format.js";
import { CATEGORIES, validDay } from "./returns-analysis.calc.mjs";

const BASE = "/api/return-analysis/mercado-livre";
export const ML_ERRORS = {
  ml_not_configured: "A API do Mercado Livre ainda não está configurada no servidor. Confira Conexões.",
  ml_not_connected: "Conecte a conta do Mercado Livre em Conexões.", ml_account_required: "Selecione a conta do Mercado Livre.",
  ml_permission_denied: "O Mercado Livre negou acesso. Confira as permissões de pedidos e pós-venda da aplicação em Conexões.",
  ml_reconnect_required: "Reconecte a conta do Mercado Livre em Conexões.", ml_connection_changed: "A conexão mudou. Descarte a consulta e sincronize novamente.",
  ml_connection_busy: "A conta está renovando a autorização. Aguarde e continue a consulta.", ml_unavailable: "O Mercado Livre não respondeu. Você pode continuar a consulta sem perder as páginas concluídas.",
  ml_rate_limited: "O Mercado Livre limitou as consultas. Aguarde um minuto e clique em Continuar consulta.",
  ml_invalid_date_range: "Escolha um intervalo válido de até 93 dias para consultar a API.", ml_range_too_large: "A consulta excede o limite da API. Reduza o intervalo (até 2.000 reclamações e 9.950 resultados por bloco).",
  ml_invalid_response: "A API retornou dados que não foi possível validar. Nada foi aplicado à análise; tente continuar mais tarde.",
  ra_ml_run_required: "Inicie uma consulta antes de preparar a prévia.", ra_ml_run_not_found: "Essa consulta não está mais disponível. Atualize as contas e inicie novamente.",
  ra_ml_run_expired: "A consulta expirou após uma hora. Descarte e consulte novamente.", ra_ml_run_exists: "Já existe uma consulta dessa conta. Continue ou descarte a consulta anterior.",
  ra_ml_run_changed: "A consulta avançou em outra aba. Clique em Continuar consulta para retomar a versão atual.", ra_ml_run_busy: "A consulta está em andamento em outra aba. Aguarde e continue.",
  ra_ml_sync_incomplete: "Conclua todas as páginas antes de preparar a prévia. Resultados parciais não podem ser aplicados."
};
export function createMlPanel({ root, from, to, run, current, onApplied, controlsChanged }) {
  let status = null, job = null, preview = null, looping = false, paused = false, parentBusy = false;
  const el = id => root.querySelector(`#${id}`);
  root.innerHTML = `<summary>Sincronizar Mercado Livre pela API</summary><p class="card-sub">Use a conta já conectada. A consulta busca pedidos criados e reclamações criadas ou atualizadas no intervalo, e revisa casos já importados. Pedidos antigos vinculados são consultados à parte.</p>
    <p id="raMlConnection" class="ra-notice" role="status">Verificando as contas conectadas…</p>
    <div class="ra-import-fields"><label class="fg"><span class="flabel">Conta Mercado Livre</span><select class="finput" id="raMlSeller"></select></label><label class="fg"><span class="flabel">Plataforma de destino</span><select class="finput" id="raMlPlatform"></select></label><label class="fg"><span class="flabel">Consultar de</span><input type="date" class="finput" id="raMlFrom"></label><label class="fg"><span class="flabel">Até</span><input type="date" class="finput" id="raMlTo"></label></div>
    <p class="ra-privacy">Somente leitura da API: não aprova devoluções, não envia mensagens e não executa reembolsos. A confirmação grava exclusivamente a base desta análise, sem alterar os lançamentos de vendas.</p>
    <div class="ra-actions"><button class="btn btn-primary" id="raMlGo" type="button">Consultar e preparar prévia</button><button class="btn btn-secondary" id="raMlPause" type="button" disabled>Pausar consulta</button><button class="btn btn-secondary" id="raMlDiscard" type="button" disabled>Descartar consulta</button><button class="btn btn-secondary" id="raMlReload" type="button">Atualizar contas</button><a class="btn btn-secondary" href="#/connections">Abrir Conexões</a></div>
    <p id="raMlProgress" class="ra-notice" role="status" aria-live="polite"></p><div id="raMlPreview" class="ra-preview"></div><button class="btn btn-primary" type="button" id="raMlConfirm" disabled>Confirmar na análise de devoluções</button>
    <p class="card-sub">A consulta é manual, paginada e pode ser continuada por até uma hora, inclusive após recarregar. O ranking exige recebimento confirmado, encerramento e dinheiro devolvido, sem revisão/contestação pendente. Valores totais dos pedidos não são presumidos como valores de cada devolução.</p>`;
  el("raMlFrom").value = from; el("raMlTo").value = to;
  const platforms = state.platforms.filter(row => !row.archived);
  el("raMlPlatform").innerHTML = '<option value="">Selecione a plataforma</option>' + platforms.map(row => `<option value="${attr(row.key)}">${esc(row.name)}</option>`).join("");
  const candidates = platforms.filter(row => /mercado.?livre|^ml$/i.test(row.name + " " + row.key));
  if (candidates.length === 1) el("raMlPlatform").value = candidates[0].key;
  function controls(busy = parentBusy) {
    parentBusy = busy;
    el("raMlSeller").disabled = busy || !status?.accounts?.length;
    for (const id of ["raMlPlatform", "raMlFrom", "raMlTo"]) el(id).disabled = busy || Boolean(job);
    el("raMlGo").disabled = busy || !status?.configured || !el("raMlSeller").value;
    el("raMlPause").disabled = !looping || paused;
    el("raMlDiscard").disabled = busy || !job;
    el("raMlReload").disabled = busy;
    el("raMlConfirm").disabled = busy || !preview;
    el("raMlGo").textContent = job?.status === "ready" ? "Preparar prévia da consulta" : job ? "Continuar consulta" : "Consultar e preparar prévia";
  }
  function choose() {
    preview = null; el("raMlPreview").replaceChildren();
    job = status?.runs?.find(row => row.sellerId === el("raMlSeller").value) || null;
    if (job) { el("raMlPlatform").value = job.platformKey; el("raMlFrom").value = job.from; el("raMlTo").value = job.to; progress(); }
    else el("raMlProgress").textContent = "";
    controls();
  }
  async function load(user) {
    const data = await apiRequest(BASE); if (!current(user)) return;
    const selected = el("raMlSeller").value; status = data;
    const platform = el("raMlPlatform").value;
    const platforms = state.platforms.filter(row => !row.archived);
    el("raMlPlatform").innerHTML = '<option value="">Selecione a plataforma</option>' + platforms.map(row => `<option value="${attr(row.key)}">${esc(row.name)}</option>`).join("");
    el("raMlPlatform").value = platform;
    el("raMlSeller").innerHTML = '<option value="">Selecione a conta</option>' + data.accounts.map(row => `<option value="${attr(row.sellerId)}">${esc(row.nickname)} (${esc(row.sellerId)})</option>`).join("");
    el("raMlSeller").value = data.accounts.some(row => row.sellerId === selected) ? selected : data.accounts.length === 1 ? data.accounts[0].sellerId : "";
    el("raMlConnection").textContent = !data.configured ? ML_ERRORS.ml_not_configured : !data.connected ? ML_ERRORS.ml_not_connected : "Contas disponíveis. A consulta não começa até você solicitar.";
    choose();
  }
  function progress() {
    if (!job) return;
    const phases = { orders: "Consultando pedidos", claims_created: "Buscando reclamações por criação", claims_updated: "Buscando atualizações de reclamações antigas", known: "Incluindo casos já importados", details: "Conferindo devoluções, motivos, revisões e recebimento", linked_orders: "Cruzando pedidos antigos", ready: "Consulta concluída — falta conferir e confirmar" };
    const p = job.progress;
    el("raMlProgress").textContent = `${phases[p.phase] || p.phase}. Pedidos na busca: ${p.orders || 0}; devoluções/reclamações conferidas: ${p.details || 0}.${paused ? " Consulta pausada; os dados ainda não foram aplicados." : ""}`;
  }
  async function prepare(user) {
    const result = await apiRequest(BASE + "/preview", { method: "POST", body: JSON.stringify({ runId: job.id }) });
    if (!current(user)) return;
    preview = result;
    const types = { orders: "Pedidos", cases: "Devoluções / ocorrências", stats: "Estatística comercial (não fornecida pela API)" };
    el("raMlPreview").innerHTML = `<h3>Confira antes de gravar: ${esc(result.scope.shopName)}</h3><p>${esc(state.platforms.find(row => row.key === result.scope.platformKey)?.name || result.scope.platformKey)}</p><div class="ra-table-wrap"><table class="ra-table"><thead><tr><th>Tipo</th><th>Novos</th><th>Atualizados</th><th>Sem alteração</th><th>Referências substituídas</th></tr></thead><tbody>${Object.entries(result.changes).map(([kind, value]) => `<tr><th>${types[kind]}</th><td>${value.added}</td><td>${value.updated}</td><td>${value.unchanged}</td><td>${value.removed || 0}</td></tr>`).join("")}</tbody></table></div><p>Situação de toda a base após a confirmação: ${Object.entries(result.groups).map(([key, value]) => `${esc(CATEGORIES[key])}: <b>${value}</b>`).join(" · ")}.</p>${result.warnings.map(warning => `<p class="ra-warning">${esc(warning)}</p>`).join("")}<p>Cruzamento: ${result.linkage.missingOrders} caso(s) sem pedido; ${result.linkage.missingItems} com item sem correspondência segura.</p><details><summary>Amostra de até 20 ocorrências e motivos da API</summary><ul>${result.sample.map(row => `<li>${esc(row.id)} · pedido ${esc(row.orderId)} · ${esc(row.status)} · ${esc(row.reason || "Motivo não informado")}${row.issues.length ? " · Conferência necessária: " + esc(row.issues.join(", ")) : ""}</li>`).join("") || "<li>Nenhuma ocorrência encontrada neste intervalo.</li>"}</ul></details>`;
    controlsChanged();
  }
  async function sync(user) {
    await load(user); if (!current(user)) return;
    preview = null; el("raMlPreview").replaceChildren(); paused = false; looping = true; controls();
    try {
      if (!job) {
        if (!el("raMlPlatform").value) throw new Error("Escolha a plataforma de destino da conta do Mercado Livre.");
        const from = el("raMlFrom").value, to = el("raMlTo").value;
        if (!validDay(from) || !validDay(to) || from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 92) throw new Error(ML_ERRORS.ml_invalid_date_range);
        const created = await apiRequest(BASE + "/sync", { method: "POST", body: JSON.stringify({ sellerId: el("raMlSeller").value, platformKey: el("raMlPlatform").value, from, to }) });
        if (!current(user)) return; job = created;
      }
      while (current(user) && !paused && job.status === "collecting") {
        progress();
        const next = await apiRequest(BASE + "/sync", { method: "POST", body: JSON.stringify({ runId: job.id, expectedVersion: job.version }) });
        if (!current(user)) return; job = next;
      }
      progress();
      if (current(user) && job.status === "ready" && !paused) await prepare(user);
    } finally { if (current(user) && status && job) status.runs = [job, ...status.runs.filter(row => row.id !== job.id)]; looping = false; controlsChanged(); }
  }
  el("raMlSeller").onchange = choose;
  el("raMlReload").onclick = () => void run(load);
  el("raMlGo").onclick = () => void run(sync);
  el("raMlPause").onclick = () => { paused = true; progress(); controls(); };
  el("raMlDiscard").onclick = () => void run(async user => {
    if (!job) return;
    await apiRequest(BASE + "/cancel", { method: "POST", body: JSON.stringify({ runId: job.id }) });
    if (current(user)) { job = null; preview = null; await load(user); el("raMlProgress").textContent = "Consulta descartada. A base da análise e os lançamentos não foram alterados."; }
  });
  el("raMlConfirm").onclick = () => void run(async user => {
    if (!preview || !job) return;
    try {
      const result = await apiRequest(BASE + "/import", { method: "POST", body: JSON.stringify({ runId: job.id, fingerprint: preview.fingerprint }) });
      if (!current(user)) return;
      preview = null; job = null; el("raMlPreview").replaceChildren(); await load(user); await onApplied(result, user);
      el("raMlProgress").textContent = "Dados da API salvos na análise. Seus lançamentos de vendas não foram alterados.";
    } catch (error) { preview = null; controlsChanged(); throw error; }
  });
  return { load, controls, open() { root.open = true; root.scrollIntoView({ block: "start", behavior: "smooth" }); el("raMlSeller").focus({ preventScroll: true }); } };
}
