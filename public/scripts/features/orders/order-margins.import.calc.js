/*
 * Importador do relatório de vendas do Mercado Livre ("Vendas BR").
 *
 * Formato real observado (arquivo de 16/12/2026): cabeçalho na linha 6 após
 * linhas de título; uma linha por venda (vários itens de um mesmo pedido
 * vêm como vendas separadas ou resumidos numa linha "Pacote de N produtos"
 * no mesmo horário). Valores de tarifa, envio e cancelamento vêm NEGATIVOS
 * (são deduções no repasse "Total (BRL)") — por isso o sinal é convertido
 * aqui, uma única vez, para centavos positivos de custo.
 *
 * Composição conferida contra a coluna Total:
 *   Total = receita por produtos + acréscimo do comprador
 *         - taxa de parcelamento - tarifa de venda e impostos
 *         + receita por envio - tarifas de envio - custos extras de envio
 *         + descontos e bônus (assinado) + cancelamentos/reembolsos
 * "Tarifa de venda e impostos" combina comissão e impostos num valor só:
 * entra como tarifa com taxIncludedInFee, para o imposto nunca ser somado
 * de novo a partir de uma estimativa.
 */
import { parseSheinDate } from "../sales/shein-import.calc.js";

const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";
const isPackage = status => /^pacote de \d+ produtos?/.test(status);
const isCancelled = status => /cancel/.test(status);

export function returnStateOf(statusText) {
  const text = normalize(statusText);
  if (isCancelled(text)) return "none";
  if (/devolucao a caminho|devolucao em preparacao|devolucao revisada|devolvido no dia|mediacao|em revisao|em analise/.test(text)) return "in_progress";
  if (/devolu|reembols/.test(text)) return "finalized";
  return "none";
}
const RETURN_RANK = { none: 0, finalized: 1, in_progress: 2 };

function number(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim().replace(/R\$|BRL/gi, "").replace(/\s/g, "");
  if (!text) return NaN;
  const comma = text.lastIndexOf(","), dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) return Number(comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, ""));
  if (comma >= 0) return Number(text.replace(/\./g, "").replace(",", "."));
  if (/\.\d{3}$/.test(text) && !text.includes(",")) return Number(text.replace(/\./g, ""));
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
  for (const test of tests) {
    const index = names.findIndex(name => test.test(name));
    if (index >= 0) return index;
  }
  return -1;
}

function columns(headers) {
  const names = headers.map(normalize);
  const id = findColumn(names, [/^(n\.?[º°]?|numero)\s*(de\s*)?venda$/, /^id da venda$/, /^order id$/, /^(pedido|numero do pedido)$/]);
  return {
    id: id >= 0 ? id : findColumn(names, [/venda|pedido|order/]),
    date: findColumn(names, [/^(data|date)\s*(de|da)?\s*venda$/, /^(data|date)(\s|$)/]),
    status: findColumn(names, [/^(estado|status)$/, /status/]),
    units: findColumn(names, [/^unidades$/, /quantidade/, /^qtd$/]),
    revenue: findColumn(names, [/receita por produtos/, /^receita(?! por envio| por acrescimo)/, /^vendas?\s*\(brl\)/]),
    surchargeRevenue: findColumn(names, [/receita por acrescimo/]),
    instalmentFee: findColumn(names, [/taxa de parcelamento/]),
    feeWithTaxes: findColumn(names, [/tarifa de venda e impostos/]),
    fee: findColumn(names, [/^tarifa/, /comissao/, /taxa de venda/]),
    shippingRevenue: findColumn(names, [/receita por envio/]),
    shippingFee: findColumn(names, [/tarifas de envio/]),
    shippingByMeasure: findColumn(names, [/custo de envio com base/]),
    shippingByDifference: findColumn(names, [/custo por diferencas/]),
    shippingGeneric: findColumn(names, [/^frete(\s*\(brl\))?$/, /frete pago pelo vendedor/, /^frete$/]),
    discountsCredits: findColumn(names, [/descontos e bonus/, /^descontos?$/, /desconto do vendedor/]),
    refund: findColumn(names, [/cancelamentos e reembolsos/, /reembolsos?/, /^estornos?$/]),
    total: findColumn(names, [/^total\s*\(brl\)$/, /^total$/]),
    tax: findColumn(names, [/^impostos?$/, /^taxes$/, /valor do imposto/]),
    price: findColumn(names, [/preco unitario/, /valor unitario/]),
    title: findColumn(names, [/titulo do anuncio/, /^titulo$/, /^produto$/, /^anuncio$/]),
    sku: findColumn(names, [/^sku$/, /sku principal/, /^codigo sku$/]),
    listing: findColumn(names, [/# de anuncio/, /id do anuncio/, /numero do anuncio/]),
    variation: findColumn(names, [/^variacao$/]),
    packaged: findColumn(names, [/pacote de diversos produtos/]),
    advertising: findColumn(names, [/venda por publicidade/, /^publicidade$/]),
    shop: findColumn(names, [/^deposito$/])
  };
}

// Centavos com sinal preservado (colunas que podem creditar ou debitar).
function signedCents(row, column) {
  if (column < 0 || !present(row[column])) return null;
  const value = number(row[column]);
  return Number.isFinite(value) ? Math.round(value * 100) : NaN;
}
// Centavos de custo: a planilha traz deduções negativas; guardamos o custo
// positivo uma única vez. NaN sinaliza valor presente mas ilegível.
function costCents(row, column) {
  const signed = signedCents(row, column);
  return signed === null || Number.isNaN(signed) ? signed : Math.abs(signed);
}

function addItem(order, record) {
  const title = record.title || "Item do pedido";
  const sku = record.sku || "";
  const existing = order.items.find(item => item.title === title && item.sku === sku);
  if (existing) existing.quantity += record.units;
  else {
    const item = { title, sku, quantity: record.units };
    if (record.listing) item.listingId = record.listing;
    if (record.variation) item.variation = record.variation;
    order.items.push(item);
  }
}

// Rateio inteiro de centavos por peso (último alvo recebe a sobra).
function allocateCents(totalCents, targets, weightOf) {
  if (!targets.length || !totalCents) return;
  const sign = totalCents < 0 ? -1 : 1;
  let remaining = Math.abs(totalCents);
  const weights = targets.map(target => Math.max(0, weightOf(target) || 0));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  targets.forEach((target, index) => {
    let share;
    if (index === targets.length - 1) share = remaining;
    else {
      share = weightSum > 0 ? Math.floor(Math.abs(totalCents) * weights[index] / weightSum) : Math.floor(Math.abs(totalCents) / targets.length);
      share = Math.min(share, remaining);
    }
    remaining -= share;
    target.share = (target.share || 0) + sign * share;
  });
}

export function parseOrderMarginOrders(headers, rows, firstRow = 8) {
  const cols = columns(headers);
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
    if (!packageRow && (!Number.isFinite(gross) || gross < 0 || !Number.isInteger(units) || units <= 0)) {
      throw new Error(`Linha ${firstRow + index}: venda do Mercado Livre com data, valor ou quantidade inválidos.`);
    }
    const feeWithTaxes = costCents(row, cols.feeWithTaxes);
    const feeGeneric = cols.feeWithTaxes >= 0 ? null : costCents(row, cols.fee);
    const fee = feeWithTaxes !== null && feeWithTaxes !== undefined ? feeWithTaxes : feeGeneric;
    const shippingParts = [costCents(row, cols.shippingFee), costCents(row, cols.shippingByMeasure),
      costCents(row, cols.shippingByDifference), costCents(row, cols.shippingGeneric)];
    const shipping = shippingParts.some(value => value !== null && value !== undefined)
      ? shippingParts.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0) : null;
    const discountsCredits = signedCents(row, cols.discountsCredits);
    const record = {
      id, date, rawDate: String(rawDate ?? "").trim(), statusText, packageRow,
      sourceRow: firstRow + index,
      units: Number.isInteger(units) && units > 0 ? units : 1,
      grossCents: Number.isFinite(gross) && gross >= 0 ? Math.round(gross * 100) : 0,
      refundCents: costCents(row, cols.refund),
      feeCents: Number.isFinite(fee) ? fee : null,
      feeIncludesTax: cols.feeWithTaxes >= 0 && Number.isFinite(feeWithTaxes),
      instalmentCents: costCents(row, cols.instalmentFee),
      shippingCents: Number.isFinite(shipping) ? shipping : null,
      shippingRevenueCents: costCents(row, cols.shippingRevenue),
      surchargeCents: costCents(row, cols.surchargeRevenue),
      // Descontos e bônus é assinado: negativo é desconto do vendedor,
      // positivo é crédito/bônus do marketplace.
      sellerDiscountCents: discountsCredits !== null && discountsCredits < 0 ? -discountsCredits : null,
      marketplaceCreditCents: discountsCredits !== null && discountsCredits > 0 ? discountsCredits : null,
      taxCents: costCents(row, cols.tax),
      totalCents: signedCents(row, cols.total),
      title: cols.title >= 0 ? String(row[cols.title] ?? "").trim() : "",
      sku: cols.sku >= 0 ? String(row[cols.sku] ?? "").trim() : "",
      listing: cols.listing >= 0 ? String(row[cols.listing] ?? "").trim() : "",
      variation: cols.variation >= 0 ? String(row[cols.variation] ?? "").trim() : "",
      packaged: cols.packaged < 0 ? null : normalize(row[cols.packaged]) === "sim",
      advertising: cols.advertising >= 0 && normalize(row[cols.advertising]) === "sim"
    };
    if (record.refundCents !== null && !Number.isFinite(record.refundCents)) {
      throw new Error(`Linha ${firstRow + index}: reembolso inválido.`);
    }
    if (packageRow) packageRows++;
    else if (!hasRevenue) estimatedSales++;
    const key = `${dayKey(date)}|${record.rawDate}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  });

  const orders = new Map();
  const orderFor = (id, date) => {
    if (!orders.has(id)) orders.set(id, {
      id, day: dayKey(date), dateCreated: `${dayKey(date)}T12:00:00-03:00`, status: "paid", statusText: "",
      returnState: "none", currency: "BRL", grossCents: 0, refundedCents: 0, refundsKnown: cols.refund >= 0,
      saleFeeCents: null, shippingCents: null, taxCents: null, taxIncludedInFee: false,
      sellerDiscountCents: null, marketplaceCreditCents: null, shippingRevenueCents: null,
      marketplaceTotalCents: null, advertising: false,
      items: [], sourceRow: 0
    });
    return orders.get(id);
  };
  const sumKnown = (order, field, cents) => {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return;
    order[field] = (order[field] || 0) + cents;
  };
  const addSale = record => {
    const order = orderFor(record.id, record.date);
    if (!order.sourceRow || record.sourceRow < order.sourceRow) order.sourceRow = record.sourceRow;
    order.grossCents += record.grossCents + (Number.isFinite(record.surchargeCents) ? record.surchargeCents : 0);
    if (isCancelled(record.statusText)) order.status = "cancelled";
    if (record.statusText) order.statusText = record.statusText;
    const state = returnStateOf(record.statusText);
    if (RETURN_RANK[state] > RETURN_RANK[order.returnState]) order.returnState = state;
    if (record.advertising) order.advertising = true;
    if (!record.packageRow) addItem(order, record);
    else if (!order.items.length) addItem(order, { ...record, title: record.title || "Pacote de produtos" });
    sumKnown(order, "saleFeeCents", record.feeCents);
    sumKnown(order, "saleFeeCents", Number.isFinite(record.instalmentCents) ? record.instalmentCents : null);
    sumKnown(order, "shippingCents", record.shippingCents);
    sumKnown(order, "taxCents", record.taxCents);
    sumKnown(order, "sellerDiscountCents", record.sellerDiscountCents);
    sumKnown(order, "marketplaceCreditCents", record.marketplaceCreditCents);
    sumKnown(order, "shippingRevenueCents", record.shippingRevenueCents);
    sumKnown(order, "marketplaceTotalCents", record.totalCents);
    if (record.feeIncludesTax && Number.isFinite(record.feeCents)) order.taxIncludedInFee = true;
    order.refundedCents += record.refundCents || 0;
  };

  // Campos do resumo do pacote rateados entre os itens que ainda não trazem
  // o próprio valor (o resumo concentra tarifa/frete/reembolso quando as
  // linhas de item vêm sem esses valores; quando os itens já os trazem, o
  // resumo não é somado em dobro).
  const PACKAGE_FIELDS = ["refundCents", "feeCents", "shippingCents", "shippingRevenueCents",
    "surchargeCents", "instalmentCents", "sellerDiscountCents", "marketplaceCreditCents", "taxCents", "totalCents"];
  for (const group of groups.values()) {
    const products = group.filter(row => !row.packageRow);
    const packages = group.filter(row => row.packageRow);
    if (products.length && packages.length) {
      const packaged = products.filter(row => row.packaged !== false);
      const targets = packaged.length ? packaged : products;
      for (const field of PACKAGE_FIELDS) {
        const total = packages.reduce((sum, row) => sum + (Number.isFinite(row[field]) ? row[field] : 0), 0);
        if (!total) continue;
        const eligible = targets.filter(row => row[field] === null || row[field] === undefined);
        if (!eligible.length) continue;
        const shares = eligible.map(row => ({ row, share: 0 }));
        allocateCents(total, shares, entry => entry.row.grossCents);
        for (const { row, share } of shares) {
          row[field] = (row[field] || 0) + share;
          if (field === "feeCents" && packages.some(row2 => row2.feeIncludesTax)) row.feeIncludesTax = true;
        }
      }
    }
    const saleRows = products.length ? products : packages;
    saleRows.forEach(addSale);
  }

  // Coluna presente na planilha e linha em branco = nenhum valor cobrado
  // naquele componente (ex.: sem tarifa de envio para o vendedor). Sem a
  // coluna, o valor continua desconhecido (null) para o perfil/manual.
  const feeColumnExists = cols.feeWithTaxes >= 0 || cols.fee >= 0;
  const shippingColumnExists = [cols.shippingFee, cols.shippingByMeasure, cols.shippingByDifference, cols.shippingGeneric].some(column => column >= 0);
  for (const order of orders.values()) {
    if (feeColumnExists && order.saleFeeCents === null) order.saleFeeCents = 0;
    if (shippingColumnExists && order.shippingCents === null) order.shippingCents = 0;
    if (cols.tax >= 0 && order.taxCents === null) order.taxCents = 0;
  }

  if (!orders.size) throw new Error("Nenhum pedido do Mercado Livre foi encontrado na planilha.");
  if (packageRows) warnings.push(`${packageRows} linha(s) de resumo de pacote conciliadas com os itens; tarifa, frete e reembolso do resumo foram rateados sem somar em dobro.`);
  if (estimatedSales) warnings.push(`${estimatedSales} linha(s) sem "Receita por produtos": o valor foi calculado por preço unitário × unidades.`);
  if (skippedRows) warnings.push(`${skippedRows} linha(s) sem data ou número de venda foram ignoradas.`);
  if (cols.feeWithTaxes < 0 && cols.fee < 0 && cols.shippingFee < 0 && cols.shippingGeneric < 0) {
    warnings.push("A planilha não traz tarifa nem frete: preencha esses valores ao analisar cada pedido.");
  }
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
