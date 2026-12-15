import { normalized, normalizeData, validDay, dateValue } from "./returns-analysis.calc.mjs";

const blank = value => value == null || ["", "-", "n/a"].includes(normalized(value));
export function sheetMoney(value) {
  if (blank(value)) return null;
  const raw = typeof value === "number" ? value : String(value).replace(/R\$|\s/g, "");
  const number = typeof raw === "number" ? raw : Number(raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw);
  if (!Number.isFinite(number) || number < 0 || !Number.isSafeInteger(Math.round(number * 100))) throw new Error("Valor monetário inválido.");
  return Math.round(number * 100);
}
export function sheetDate(value) {
  if (blank(value)) return "";
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error("Data inválida.");
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}T${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}:${String(value.getSeconds()).padStart(2, "0")}`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 36526 || value > 73415) throw new Error("Data numérica inválida.");
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400000));
    if (!validDay(date.toISOString().slice(0, 10))) throw new Error("Data numérica inválida.");
    return date.toISOString().slice(0, 19);
  }
  let text = String(value).trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(.*)$/.exec(text);
  if (br) text = `${br[3]}-${br[2]}-${br[1]}${br[4]}`;
  if (!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(text) || !validDay(text.slice(0, 10))) throw new Error("Data inválida ou sem ano.");
  return dateValue(text);
}
function count(value, nullable = false) {
  if (nullable && blank(value)) return null;
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0 || blank(value)) throw new Error("Quantidade inválida.");
  return result;
}
function identifier(value) {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value >= 1e15)) throw new Error("Identificador numérico longo: exporte os IDs como texto para não perder dígitos.");
  return String(value ?? "").trim();
}
function table(rows) {
  const index = rows.slice(0, 30).findIndex(row => {
    const names = row.map(normalized);
    return names.includes("id do pedido") || names.includes("data") && names.includes("vendas (brl)") && names.includes("pedidos devolvidos / reembolsados");
  });
  if (index < 0) return null;
  const names = rows[index].map(normalized);
  const get = (row, ...aliases) => {
    const column = names.findIndex(name => aliases.some(alias => normalized(alias) === name));
    return column < 0 ? "" : row[column] ?? "";
  };
  const has = (...aliases) => names.some(name => aliases.some(alias => normalized(alias) === name));
  const kind = has("ID da Devolução") && has("ID do pedido") ? "cases" : has("ID do pedido") && has("Nome do Produto", "Produto") ? "orders" : has("Vendas (BRL)") ? "stats" : "";
  return { kind, get, has, rows: rows.slice(index + 1).map((row, i) => ({ values: row, row: index + i + 2 })) };
}
const itemKey = item => JSON.stringify([item.sku, item.product, item.variant]);
function addItem(items, item) {
  if (items.some(existing => itemKey(existing) === itemKey(item))) throw new Error("O mesmo SKU/item aparece mais de uma vez no mesmo pedido ou devolução. Confira as linhas antes de importar.");
  items.push(item);
}
function same(values, label) {
  const unique = [...new Set(values.filter(value => value !== "" && value !== null))];
  if (unique.length > 1) throw new Error(`O mesmo identificador tem ${label} diferentes no arquivo.`);
  return unique[0] ?? "";
}
function readOrders(t, source, kind) {
  const map = new Map();
  for (const { values: row, row: line } of t.rows) {
    if (!row.some(value => !blank(value))) continue;
    const id = identifier(t.get(row, "ID do pedido"));
    if (!id || normalized(id) === "id do pedido") throw new Error(`Linha ${line}: pedido sem ID válido.`);
    const get = (...aliases) => t.get(row, ...aliases);
    const record = { id, soldAt: sheetDate(get("Data de criação do pedido", "Data da venda")), paidAt: sheetDate(get("Hora do pagamento do pedido", "Data do pagamento")),
      status: String(get("Status do pedido")), returnedQuantity: count(get("Returned quantity", "Quantidade devolvida"), true), items: [], source: { ...source, row: line } };
    if (!map.has(id)) map.set(id, record);
    const old = map.get(id);
    for (const key of ["soldAt", "paidAt", "status"]) old[key] = same([old[key], record[key]], key);
    const item = { sku: identifier(get("Número de referência SKU", "SKU")), parentSku: identifier(get("Nº de referência do SKU principal", "SKU principal")),
      product: String(get("Nome do Produto", "Produto")), variant: String(get("Nome da variação", "Variação")), quantity: count(get("Quantidade"), true),
      subtotalCents: sheetMoney(get("Subtotal do produto")), row: line };
    if (old.items.length) old.returnedQuantity = old.returnedQuantity === null || record.returnedQuantity === null ? null : old.returnedQuantity + record.returnedQuantity;
    addItem(old.items, item);
  }
  return [...map.values()].map(row => ({ row, priority: kind === "cancelled" ? 2 : 1 }));
}
function readCases(t, source) {
  if (!t.has("Quantidade de Devoluções", "Quantidade devolvida")) throw new Error("O relatório detalhado não informa a quantidade devolvida.");
  const map = new Map();
  for (const { values: row, row: line } of t.rows) {
    if (!row.some(value => !blank(value))) continue;
    const get = (...aliases) => t.get(row, ...aliases);
    const id = identifier(get("ID da Devolução")), orderId = identifier(get("ID do pedido"));
    if (!id || !orderId) throw new Error(`Linha ${line}: devolução sem ID ou pedido.`);
    const record = { id, orderId, soldAt: sheetDate(get("Data de criação do pedido", "Data da venda")), refundAt: sheetDate(get("Tempo decorrido de reemboslo", "Data do reembolso")),
      deliveredAt: sheetDate(get("Tempo de entrega de devolução concluída", "Data de entrega da devolução")),
      startedAt: sheetDate(get("Tempo de envio de devolução")), status: String(get("Status da Devolução / Reembolso")),
      solution: String(get("Solução para Retorno e Reembolso")), tracking: String(get("Status de rastreamento de devolução")),
      reason: String(get("Motivo da Devolução")), note: String(get("Observações da Devolução")), sellerNote: String(get("Observação do vendedor")), dispute: String(get("Motivo da disputa")),
      refundCents: sheetMoney(get("Quantia total de reembolsos", "Valor reembolsado (R$)")), amountAmbiguous: false, items: [], source: { ...source, row: line } };
    if (!map.has(id)) map.set(id, { record, amounts: [], reasons: [], notes: [] });
    const group = map.get(id);
    for (const key of ["orderId", "soldAt", "refundAt", "deliveredAt", "startedAt", "status", "solution", "tracking", "dispute", "sellerNote"]) {
      group.record[key] = same([group.record[key], record[key]], key);
    }
    group.amounts.push(record.refundCents); group.reasons.push(record.reason); group.notes.push(record.note);
    addItem(group.record.items, { sku: identifier(get("SKU da Variação", "SKU")), parentSku: identifier(get("SKU principal")),
      product: String(get("Nome do Produto", "Produto")), variant: String(get("Nome da variação", "Variação")),
      quantity: count(get("Quantidade de Devoluções", "Quantidade devolvida"), true), subtotalCents: null, row: line });
  }
  return [...map.values()].map(({ record, amounts, reasons, notes }) => {
    const known = [...new Set(amounts.filter(value => value !== null))];
    // Sem documentação do valor por item, não somar um total de devolução repetido.
    record.amountAmbiguous = known.length > 1;
    record.refundCents = known.length === 1 ? known[0] : null;
    record.reason = [...new Set(reasons.filter(Boolean))].join("; "); record.note = [...new Set(notes.filter(Boolean))].join("; ");
    return { row: record, priority: 1 };
  });
}
function readStats(t, source, sheet) {
  const name = normalized(sheet);
  const view = /pago|paid/.test(name) ? "paid" : /feito|placed/.test(name) ? "placed" : "";
  if (!view) throw new Error(`Aba ${sheet}: não foi possível distinguir pedidos feitos de pagos.`);
  const fields = { orders: "Pedidos", cancelledOrders: "Pedidos Cancelados", returnedOrders: "Pedidos Devolvidos / Reembolsados", salesCents: "Vendas (BRL)",
    salesWithoutShopeeCents: "Vendas Sem os Descontos da Shopee", cancelledCents: "Vendas Canceladas", returnedCents: "Vendas Devolvidas / Reembolsadas" };
  if (Object.values(fields).some(field => !t.has(field))) throw new Error(`Aba ${sheet}: faltam colunas das métricas comerciais.`);
  const result = [], summaries = [];
  for (const { values: row, row: line } of t.rows) {
    const rawDate = t.get(row, "Data"), date = String(rawDate).trim();
    if (!date || normalized(date) === "data") continue;
    const record = { date: "", view, source: { ...source, row: line } };
    for (const [key, field] of Object.entries(fields)) record[key] = key.endsWith("Cents") ? sheetMoney(t.get(row, field)) : count(t.get(row, field));
    if (/^\d{2}\/\d{2}\/\d{4}-\d{2}\/\d{2}\/\d{4}$/.test(date)) { summaries.push(record); continue; }
    record.date = sheetDate(rawDate).slice(0, 10); result.push({ row: record, priority: 1 });
  }
  if (!result.length) throw new Error(`Aba ${sheet}: não há datas diárias. O resumo não pode ser contado como outro dia.`);
  if (summaries.length === 1) {
    for (const key of Object.keys(fields)) {
      if (result.every(item => item.row[key] !== null) && summaries[0][key] !== null && result.reduce((sum, item) => sum + item.row[key], 0) !== summaries[0][key]) {
        throw new Error(`Aba ${sheet}: a soma diária de ${fields[key]} não confere com o resumo. Exporte o relatório novamente.`);
      }
    }
  }
  return result;
}
export function parseAnalysisFiles(files) {
  const collected = { orders: new Map(), cases: new Map(), stats: new Map() }, manifest = [], warnings = [], shops = new Set();
  const ordered = [...files].sort((a, b) => (a.modifiedAt || 0) - (b.modifiedAt || 0) || a.name.localeCompare(b.name));
  for (const file of ordered) {
    const shop = /^(.*?)\.shopee-shop-stats\./i.exec(file.name)?.[1]; if (shop) shops.add(shop);
    let recognized = 0;
    for (const sheet of file.sheets) {
      const t = table(sheet.rows); if (!t?.kind) continue;
      recognized++;
      const source = { file: file.name, sheet: sheet.name, row: 1 };
      const subtype = /order\.cancelled/i.test(file.name) ? "cancelled" : t.kind;
      let records;
      try { records = t.kind === "orders" ? readOrders(t, source, subtype) : t.kind === "cases" ? readCases(t, source) : readStats(t, source, sheet.name); }
      catch (error) { throw new Error(`${file.name} · ${sheet.name}: ${error.message}`, { cause: error }); }
      manifest.push({ file: file.name, sheet: sheet.name, kind: subtype, records: records.length });
      const sheetKeys = new Set();
      for (const entry of records) {
        const key = t.kind === "stats" ? `${entry.row.view}:${entry.row.date}` : entry.row.id;
        if (sheetKeys.has(key)) throw new Error(`${file.name}: há datas/identificadores duplicados na aba ${sheet.name}.`);
        sheetKeys.add(key);
        const old = collected[t.kind].get(key);
        if (old && old.file !== file.name) {
          if (old.priority > entry.priority) continue;
          warnings.push("Identificadores repetidos entre arquivos são atualizados, não somados. Confira a prévia e use relatórios recentes.");
        }
        collected[t.kind].set(key, { ...entry, file: file.name });
      }
    }
    if (!recognized) throw new Error(`${file.name}: formato não reconhecido. Use os relatórios Shopee de pedidos, devoluções detalhadas e estatísticas, ou o modelo padrão.`);
  }
  if (shops.size > 1) throw new Error("Há estatísticas de lojas diferentes. Importe uma loja por vez.");
  const data = normalizeData(Object.fromEntries(Object.entries(collected).map(([key, map]) => [key, [...map.values()].map(entry => entry.row)])));
  if (!data.orders.length && !data.cases.length && !data.stats.length) throw new Error("Os arquivos não contêm registros para importar.");
  if (!data.cases.length) warnings.push("Nenhum relatório detalhado de devoluções neste lote. Pedidos e estatísticas serão guardados para cruzamentos futuros, mas não comprovam devoluções físicas.");
  if (data.cases.some(row => row.amountAmbiguous)) warnings.push("Há devoluções com valores diferentes entre itens. Os valores desses casos ficam pendentes; não será feito rateio presumido.");
  return { data, manifest, warnings: [...new Set(warnings)], suggestedShop: [...shops][0] || "" };
}
