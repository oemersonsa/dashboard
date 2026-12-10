import { parseSheinDate } from "../sales/shein-import.calc.js";

const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";
const isPackage = status => /^pacote de \d+ produtos?/.test(status);
const isCancelled = status => /cancel/.test(status);

function number(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim().replace(/R\$/gi, "").replace(/\s/g, "");
  if (!text) return NaN;
  const comma = text.lastIndexOf(","), dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) return Number(comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, ""));
  if (comma >= 0) return Number(text.replace(/\./g, "").replace(",", "."));
  if (/\.\d{3}$/.test(text)) return Number(text.replace(/\./g, ""));
  return Number(text);
}

function parseDate(value) {
  const named = parseSheinDate(value);
  if (named) return named;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear() };
  }
  const text = String(value ?? "").trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    return month >= 1 && month <= 12 && day >= 1 && day <= new Date(year, month, 0).getDate() ? { day, month, year } : null;
  }
  match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (!match) return null;
  const day = Number(match[1]), month = Number(match[2]);
  const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(year, month, 0).getDate() ? { day, month, year } : null;
}

const dayKey = date => `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
const makeHeaders = row => row.map((cell, index) => String(cell ?? "").trim() || `Coluna ${index + 1}`);

export function isMercadoLivreOrdersExport(headers) {
  const names = headers.map(normalize);
  const hasId = names.some(name => /^(n\.?[º°]?|numero)\s*(de\s*)?venda$/.test(name) || /^id da venda$/.test(name) || /^order id$/.test(name) || /^(pedido|numero do pedido)$/.test(name));
  const hasDate = names.some(name => /^(data|date)\s*(de|da)?\s*venda$/.test(name));
  const hasMoney = names.some(name => /receita por produtos|preco unitario de venda|valor unitario/.test(name));
  return hasId && hasDate && hasMoney;
}

function findColumn(names, tests) {
  return names.findIndex(name => tests.some(test => test.test(name)));
}

function columns(headers) {
  const names = headers.map(normalize);
  const id = findColumn(names, [/^(n\.?[º°]?|numero)\s*(de\s*)?venda$/, /^id da venda$/, /^order id$/, /^(pedido|numero do pedido)$/]);
  return {
    id: id >= 0 ? id : findColumn(names, [/venda|pedido|order/]),
    date: findColumn(names, [/^(data|date)\s*(de|da)?\s*venda$/, /^(data|date)(\s|$)/]),
    status: findColumn(names, [/^(estado|status)$/, /status/]),
    units: findColumn(names, [/^unidades$/, /quantidade/, /^qtd$/]),
    revenue: findColumn(names, [/receita por produtos/, /^receita/, /^vendas?\s*\(brl\)/]),
    price: findColumn(names, [/preco unitario/, /valor unitario/]),
    refund: findColumn(names, [/cancelamentos e reembolsos/, /reembolsos?/, /^estornos?$/]),
    fee: findColumn(names, [/^tarifa/, /comissao/, /taxa de venda/]),
    shipping: findColumn(names, [/frete/, /custo de envio/]),
    title: findColumn(names, [/titulo do anuncio/, /^titulo$/, /^produto$/, /^anuncio$/]),
    sku: findColumn(names, [/^sku$/, /sku principal/, /^codigo sku$/]),
    packaged: findColumn(names, [/pacote de diversos produtos/])
  };
}

function addItem(order, row, quantity) {
  const title = row.title || "Item do pedido";
  const sku = row.sku || "";
  const existing = order.items.find(item => item.title === title && item.sku === sku);
  if (existing) existing.quantity += quantity;
  else order.items.push({ title, sku, quantity });
}

export function parseOrderMarginOrders(headers, rows, firstRow = 8) {
  const cols = columns(headers);
  const names = headers.map(normalize);
  if (cols.id < 0 || cols.date < 0 || (cols.revenue < 0 && cols.price < 0)) {
    throw new Error("A planilha não contém as colunas de número da venda, data e valor/receita por produtos.");
  }
  const warnings = [];
  const groups = new Map();
  let skippedRows = 0, estimatedSales = 0, packageRows = 0;

  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const rawDate = row[cols.date];
    const date = parseDate(rawDate);
    const id = String(row[cols.id] ?? "").trim();
    if (!date || !id) { skippedRows++; return; }
    const statusText = cols.status >= 0 ? normalize(row[cols.status]) : "";
    const packageRow = isPackage(statusText);
    const unitsValue = cols.units >= 0 ? number(row[cols.units]) : 1;
    const units = present(row[cols.units]) ? unitsValue : 1;
    const hasRevenue = cols.revenue >= 0 && present(row[cols.revenue]);
    const price = cols.price >= 0 ? number(row[cols.price]) : NaN;
    const gross = hasRevenue ? number(row[cols.revenue]) : price * units;
    const refundValue = cols.refund >= 0 ? number(row[cols.refund]) : 0;
    const refund = cols.refund >= 0 && present(row[cols.refund]) ? Math.abs(refundValue) : 0;
    if (!packageRow && (!Number.isFinite(gross) || gross < 0 || !Number.isInteger(units) || units <= 0)) {
      throw new Error(`Linha ${firstRow + index}: venda do Mercado Livre com data, valor ou quantidade inválidos.`);
    }
    if (!Number.isFinite(refund)) throw new Error(`Linha ${firstRow + index}: reembolso inválido.`);
    if (packageRow) packageRows++;
    else if (!hasRevenue) estimatedSales++;
    const fee = cols.fee >= 0 ? number(row[cols.fee]) : NaN;
    const shipping = cols.shipping >= 0 ? number(row[cols.shipping]) : NaN;
    const item = {
      id, date, rawDate: String(rawDate ?? "").trim(), statusText, packageRow,
      sourceRow: firstRow + index,
      units: Number.isInteger(units) && units > 0 ? units : 1,
      gross: Number.isFinite(gross) && gross >= 0 ? gross : 0,
      refund: Number.isFinite(refund) ? refund : 0,
      hasRefund: cols.refund >= 0 && present(row[cols.refund]),
      fee: Number.isFinite(fee) && fee >= 0 ? fee : null,
      shipping: Number.isFinite(shipping) && shipping >= 0 ? shipping : null,
      title: cols.title >= 0 ? String(row[cols.title] ?? "").trim() : "",
      sku: cols.sku >= 0 ? String(row[cols.sku] ?? "").trim() : "",
      packaged: cols.packaged < 0 ? null : normalize(row[cols.packaged]) === "sim"
    };
    const key = `${dayKey(date)}|${item.rawDate}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });

  const orders = new Map();
  const orderFor = (id, date) => {
    if (!orders.has(id)) orders.set(id, {
      id, day: dayKey(date), dateCreated: `${dayKey(date)}T12:00:00-03:00`, status: "paid", statusText: "",
      currency: "BRL", grossCents: 0, refundedCents: 0, refundsKnown: cols.refund >= 0,
      saleFeeCents: null, shippingCents: null, items: [], sourceRow: 0
    });
    return orders.get(id);
  };
  const addRefund = (id, date, cents) => {
    if (!cents) return;
    const order = orderFor(id, date);
    order.refundedCents += Math.round(cents * 100);
  };
  const addSale = (row, refund) => {
    const order = orderFor(row.id, row.date);
    if (!order.sourceRow || row.sourceRow < order.sourceRow) order.sourceRow = row.sourceRow;
    order.grossCents += Math.round(row.gross * 100);
    if (isCancelled(row.statusText)) order.status = "cancelled";
    if (row.statusText) order.statusText = row.statusText;
    addItem(order, row, row.units);
    if (row.fee !== null) order.saleFeeCents = (order.saleFeeCents || 0) + Math.round(row.fee * 100);
    if (row.shipping !== null) order.shippingCents = (order.shippingCents || 0) + Math.round(row.shipping * 100);
    addRefund(row.id, row.date, refund);
  };

  for (const group of groups.values()) {
    const products = group.filter(row => !row.packageRow);
    const packages = group.filter(row => row.packageRow);
    if (products.length) {
      const packageRefund = packages.reduce((sum, row) => sum + row.refund, 0);
      const packaged = products.filter(row => row.packaged !== false);
      const targets = packaged.length ? packaged : products;
      const packageGross = targets.reduce((sum, row) => sum + row.gross, 0);
      const allocated = new Map();
      if (packageRefund > 0 && packageGross > 0) {
        let remaining = packageRefund;
        targets.forEach((row, index) => {
          const share = index === targets.length - 1 ? remaining : packageRefund * row.gross / packageGross;
          remaining -= share;
          allocated.set(row.id, (allocated.get(row.id) || 0) + share);
        });
      }
      products.forEach(row => {
        const coveredByPackage = packageRefund > 0 && row.packaged !== false;
        const ownRefund = coveredByPackage ? 0 : row.refund;
        addSale(row, ownRefund);
        if (allocated.has(row.id)) {
          const share = allocated.get(row.id);
          if (share) addRefund(row.id, row.date, share);
          allocated.delete(row.id);
        }
      });
    } else {
      packages.forEach(row => addSale(row, row.refund));
    }
  }

  if (!orders.size) throw new Error("Nenhum pedido do Mercado Livre foi encontrado na planilha.");
  if (packageRows) warnings.push(`${packageRows} linha(s) de resumo de pacote conciliadas com os itens; os valores não foram somados em dobro.`);
  if (estimatedSales) warnings.push(`${estimatedSales} linha(s) sem "Receita por produtos": o valor foi calculado por preço unitário × unidades.`);
  if (skippedRows) warnings.push(`${skippedRows} linha(s) sem data ou número de venda foram ignoradas.`);
  if (!names.some(name => /tarifa|comissao|frete/.test(name))) warnings.push("A planilha não traz tarifa nem frete: preencha esses valores ao analisar cada pedido.");
  return { orders: [...orders.values()], warnings, skippedRows, packageRows, estimatedSales };
}

export function parseOrderMarginSheet(sheets) {
  for (const sheet of sheets) {
    for (let index = 0; index < Math.min(sheet.rows.length, 30); index++) {
      const headers = makeHeaders(sheet.rows[index]);
      if (!isMercadoLivreOrdersExport(headers)) continue;
      const result = parseOrderMarginOrders(headers, sheet.rows.slice(index + 1), index + 2);
      return { ...result, sheet: sheet.name };
    }
  }
  throw new Error("Esta planilha não parece ser a exportação de vendas do Mercado Livre. Use o arquivo com as colunas de venda, data, estado, unidades e receita por produtos.");
}
