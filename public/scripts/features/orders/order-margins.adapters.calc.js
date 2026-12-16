/*
 * Adaptadores por pedido para as exportações de venda de cada marketplace.
 *
 * A importação diária (features/sales) consolida os totais do dia; aqui a
 * mesma planilha é relida no grão do pedido para alimentar "Pedidos e
 * margens", capturando o que a exportação trouxer de tarifa/comissão, frete
 * e impostos. Colunas ausentes viram null: o perfil de custos da plataforma
 * (e depois o ajuste manual do pedido) preenche o que faltar.
 *
 * A Shopee tem dois tipos de arquivo: as estatísticas da loja (totais
 * agregados por dia/produto — sem número de pedido, tarifa ou frete por
 * pedido, inúteis para margem individual) e as exportações por pedido do
 * Seller Centre (relatório de pedidos e relatório financeiro/renda do
 * pedido). Só o segundo tipo gera pedidos aqui; o primeiro é reconhecido e
 * rejeitado com explicação, sem inventar pedidos.
 */
import { normalize, present } from "../../core/sheet-utils.js";
import { parseSheinDate, isSheinExport } from "../sales/shein-import.calc.js";
import { parseTikTokDate, isTikTokExport } from "../sales/tiktok-import.calc.js";
import { parseNuvemshopDate, isNuvemshopExport } from "../sales/nuvemshop-import.calc.js";
import { parseMagaluDate, isMagaluPackagesExport } from "../sales/magalu-import.calc.js";
import { parseOrderMarginSheet, isMercadoLivreOrdersExport, returnStateOf } from "./order-margins.import.calc.js";

const dayKey = date => `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
const makeHeaders = row => row.map((cell, index) => String(cell ?? "").trim() || `Coluna ${index + 1}`);

export function parseMoneyValue(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").trim().replace(/R\$|BRL/gi, "").replace(/\s/g, "");
  if (!text) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  let normalized = text;
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? "," : ".";
    const thousands = decimal === "," ? /\./g : /,/g;
    normalized = text.replace(thousands, "").replace(decimal, ".");
  } else if (comma >= 0) {
    normalized = /,\d{3}$/.test(text) ? text.replace(/,/g, "") : text.replace(/\./g, "").replace(",", ".");
  } else if (/\.\d{3}$/.test(text)) {
    normalized = text.replace(/\./g, "");
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

const toCents = value => value === null || value === undefined ? null : Math.round(value * 100);

function findHeader(sheets, detector) {
  for (const sheet of sheets || []) {
    const rows = sheet.rows || [];
    for (let index = 0; index < Math.min(rows.length, 30); index++) {
      const headers = makeHeaders(rows[index]);
      if (detector(headers)) return { headers, rows: rows.slice(index + 1), firstRow: index + 2, sheet: sheet.name };
    }
  }
  return null;
}

// Colunas opcionais de custo: busca flexível por nome normalizado, na ordem
// de prioridade informada. Retorna -1 quando a exportação não traz o custo.
function optionalColumn(names, patterns) {
  for (const pattern of patterns) {
    const index = names.findIndex(name => pattern.test(name));
    if (index >= 0) return index;
  }
  return -1;
}

const FEE_PATTERNS = [/^tarifa/, /comissao/, /commission/, /taxa de venda/, /sale fee/, /platform fee/, /service fee/];
const SHIPPING_PATTERNS = [/shipping fee after discount/, /^shipping fee$/, /original shipping fee/, /retail delivery fee/, /frete/, /custo de envio/];
const TAX_PATTERNS = [/^taxes$/, /^tax$/, /impostos?/];

function newOrder(id, date) {
  return {
    id, day: dayKey(date), dateCreated: `${dayKey(date)}T12:00:00-03:00`, status: "paid", statusText: "",
    returnState: "none", currency: "BRL", grossCents: 0, refundedCents: 0, refundsKnown: false,
    saleFeeCents: null, shippingCents: null, taxCents: null, taxIncludedInFee: false,
    sellerDiscountCents: null, marketplaceCreditCents: null, shippingRevenueCents: null,
    marketplaceTotalCents: null, advertising: false,
    items: [], sourceRow: 0
  };
}

function addItem(order, title, sku, quantity) {
  const safeTitle = String(title || "").trim() || "Item do pedido";
  const safeSku = String(sku || "").trim();
  const safeQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  const existing = order.items.find(item => item.title === safeTitle && item.sku === safeSku);
  if (existing) existing.quantity += safeQuantity;
  else order.items.push({ title: safeTitle, sku: safeSku, quantity: safeQuantity });
}

function costWarnings(orders) {
  const warnings = [];
  if (orders.length && orders.every(order => order.saleFeeCents === null && order.shippingCents === null)) {
    warnings.push("A planilha não traz tarifa nem frete por pedido: o perfil de custos da plataforma (ou o ajuste manual) preencherá esses valores.");
  }
  return warnings;
}

const isCancelledText = text => /cancel/.test(text);
const isReturnedText = text => /devolu|devolv|reembols|estorn|return|refund/.test(text);

/* ─── Shein ─── */
function parseSheinOrders(found) {
  const { headers, rows, firstRow, sheet } = found;
  const names = headers.map(normalize);
  const column = name => names.indexOf(name);
  const idColumn = column("numero do pedido");
  const dateColumn = column("data e hora de criacao do pedido");
  const priceColumn = column("preco do produto");
  const quantityColumn = column("numero de artigos vendidos");
  const statusColumn = column("status do produto");
  const orderStatusColumn = column("status do pedido");
  const skuColumn = optionalColumn(names, [/^shein-sku$/, /seller sku/, /^sku$/]);
  const titleColumn = optionalColumn(names, [/nome do produto/, /^titulo/, /^produto$/]);
  const feeColumn = optionalColumn(names, FEE_PATTERNS);
  const shippingColumn = optionalColumn(names, SHIPPING_PATTERNS);
  const taxColumn = optionalColumn(names, TAX_PATTERNS);
  if ([idColumn, dateColumn, priceColumn, quantityColumn, orderStatusColumn].some(index => index < 0)) {
    throw new Error("A exportação da Shein não contém todas as colunas de pedido, data, preço, quantidade e status.");
  }
  const orders = new Map();
  const returnedAmounts = new Map();
  let skippedRows = 0;
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const date = parseSheinDate(row[dateColumn]);
    const id = String(row[idColumn] ?? "").trim();
    const price = parseMoneyValue(row[priceColumn]);
    const quantity = parseMoneyValue(row[quantityColumn]);
    if (!date || !id) { skippedRows++; return; }
    if (price === null || price < 0 || quantity === null || !Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Linha ${firstRow + index}: pedido da Shein com data, preço ou quantidade inválidos.`);
    }
    if (!orders.has(id)) orders.set(id, newOrder(id, date));
    const order = orders.get(id);
    if (!order.sourceRow || firstRow + index < order.sourceRow) order.sourceRow = firstRow + index;
    const amountCents = Math.round(price * quantity * 100);
    order.grossCents += amountCents;
    const status = normalize(row[statusColumn] ?? row[orderStatusColumn]);
    const orderStatus = normalize(row[orderStatusColumn]);
    if (isCancelledText(status)) order.status = "cancelled";
    if (isReturnedText(status) && !isCancelledText(status)) {
      returnedAmounts.set(id, (returnedAmounts.get(id) || 0) + amountCents);
    }
    if (orderStatus && !order.statusText) order.statusText = String(row[orderStatusColumn]).trim().slice(0, 80);
    const sku = skuColumn >= 0 ? String(row[skuColumn] ?? "").trim() : "";
    const title = titleColumn >= 0 ? String(row[titleColumn] ?? "").trim() : "";
    addItem(order, title || sku || "Item do pedido", sku, quantity);
    const addCost = (columnIndex, field) => {
      if (columnIndex < 0 || !present(row[columnIndex])) return;
      const value = parseMoneyValue(row[columnIndex]);
      if (value !== null) order[field] = (order[field] || 0) + toCents(Math.abs(value));
    };
    addCost(feeColumn, "saleFeeCents");
    addCost(shippingColumn, "shippingCents");
    addCost(taxColumn, "taxCents");
  });
  if (!orders.size) throw new Error("Nenhum pedido da Shein foi encontrado na planilha.");
  for (const order of orders.values()) order.refundedCents = returnedAmounts.get(order.id) || 0;
  const result = [...orders.values()];
  return { orders: result, warnings: costWarnings(result), skippedRows, sheet };
}

/* ─── TikTok ─── */
function parseTikTokOrders(found) {
  const { headers, rows, firstRow, sheet } = found;
  const names = headers.map(normalize);
  const column = name => names.indexOf(name);
  const idColumn = column("order id");
  const statusColumn = column("order status");
  const typeColumn = names.findIndex(name => name.includes("cancel") && name.includes("return type"));
  const returnQtyColumn = column("sku quantity of return");
  const quantityColumn = optionalColumn(names, [/^quantity$/, /quantidade/]);
  const unitPriceColumn = column("sku unit original price");
  const beforeColumn = column("sku subtotal before discount");
  const platformDiscountColumn = column("sku platform discount");
  const sellerDiscountColumn = column("sku seller discount");
  const afterColumn = column("sku subtotal after discount");
  const orderAmountColumn = column("order amount");
  const refundColumn = column("order refund amount");
  const dateColumn = column("created time") >= 0 ? column("created time") : column("paid time");
  const skuColumn = optionalColumn(names, [/seller sku/, /^sku$/, /sku id/, /codigo sku/]);
  const titleColumn = optionalColumn(names, [/product name/, /nome do produto/, /^titulo/, /^produto$/]);
  const feeColumn = optionalColumn(names, FEE_PATTERNS);
  const shippingColumn = optionalColumn(names, SHIPPING_PATTERNS);
  const taxColumn = optionalColumn(names, TAX_PATTERNS);
  if ([idColumn, statusColumn, refundColumn, dateColumn].some(index => index < 0) || (afterColumn < 0 && orderAmountColumn < 0)) {
    throw new Error("A exportação da TikTok não contém todas as colunas de pedido, status, data, valor e reembolso.");
  }
  const aggregated = new Map();
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const id = String(row[idColumn] ?? "").trim();
    if (!/^\d+$/.test(id)) return; // linha de descrição das colunas
    const date = parseTikTokDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pedido da TikTok com data inválida.`);
    let amount = null;
    if (afterColumn >= 0 && present(row[afterColumn])) amount = parseMoneyValue(row[afterColumn]);
    else if (beforeColumn >= 0 && present(row[beforeColumn])) {
      const before = parseMoneyValue(row[beforeColumn]) ?? 0;
      const platformDiscount = platformDiscountColumn >= 0 ? parseMoneyValue(row[platformDiscountColumn]) ?? 0 : 0;
      const sellerDiscount = sellerDiscountColumn >= 0 ? parseMoneyValue(row[sellerDiscountColumn]) ?? 0 : 0;
      amount = Math.max(0, before - platformDiscount - sellerDiscount);
    } else if (unitPriceColumn >= 0 && quantityColumn >= 0 && present(row[unitPriceColumn])) {
      amount = (parseMoneyValue(row[unitPriceColumn]) ?? 0) * (parseMoneyValue(row[quantityColumn]) ?? 0);
    }
    const orderAmount = orderAmountColumn >= 0 ? parseMoneyValue(row[orderAmountColumn]) : null;
    const refund = refundColumn >= 0 ? parseMoneyValue(row[refundColumn]) : null;
    if ((amount !== null && amount < 0) || (refund !== null && refund < 0) || (orderAmount !== null && orderAmount < 0)) {
      throw new Error(`Linha ${firstRow + index}: pedido da TikTok com valor ou reembolso inválido.`);
    }
    if (!aggregated.has(id)) {
      aggregated.set(id, {
        order: newOrder(id, date), gross: 0, hasAmount: false, orderAmount: null, refund: null,
        statuses: [], types: [], returnQty: 0
      });
    }
    const entry = aggregated.get(id);
    const order = entry.order;
    if (!order.sourceRow || firstRow + index < order.sourceRow) order.sourceRow = firstRow + index;
    if (amount !== null) { entry.gross += amount; entry.hasAmount = true; }
    if (orderAmount !== null && (entry.orderAmount === null || orderAmount > entry.orderAmount)) entry.orderAmount = orderAmount;
    if (refund !== null && (entry.refund === null || refund > entry.refund)) entry.refund = refund;
    order.statusText = String(row[statusColumn] ?? "").trim().slice(0, 80) || order.statusText;
    entry.statuses.push(normalize(row[statusColumn]));
    if (typeColumn >= 0) entry.types.push(normalize(row[typeColumn]));
    if (returnQtyColumn >= 0) entry.returnQty += parseMoneyValue(row[returnQtyColumn]) ?? 0;
    const quantity = quantityColumn >= 0 ? parseMoneyValue(row[quantityColumn]) : 1;
    const sku = skuColumn >= 0 ? String(row[skuColumn] ?? "").trim() : "";
    const title = titleColumn >= 0 ? String(row[titleColumn] ?? "").trim() : "";
    addItem(order, title || sku || "Item do pedido", sku, Number.isInteger(quantity) && quantity > 0 ? quantity : 1);
    // Frete/taxa/imposto são valores do pedido repetidos por linha de SKU:
    // vale o maior, como no reembolso da consolidação diária.
    const takeMax = (columnIndex, field) => {
      if (columnIndex < 0 || !present(row[columnIndex])) return;
      const value = parseMoneyValue(row[columnIndex]);
      if (value !== null) {
        const cents = toCents(Math.abs(value));
        if (order[field] === null || cents > order[field]) order[field] = cents;
      }
    };
    takeMax(feeColumn, "saleFeeCents");
    takeMax(shippingColumn, "shippingCents");
    takeMax(taxColumn, "taxCents");
  });
  if (!aggregated.size) throw new Error("Nenhum pedido da TikTok foi encontrado na planilha.");
  const orders = [];
  for (const entry of aggregated.values()) {
    const order = entry.order;
    order.grossCents = Math.round((entry.hasAmount ? entry.gross : (entry.orderAmount ?? 0)) * 100);
    order.refundedCents = Math.round((entry.refund ?? 0) * 100);
    order.refundsKnown = true;
    const statuses = entry.statuses.join(" ");
    const types = entry.types.join(" ");
    if (isCancelledText(statuses) || isCancelledText(types)) order.status = "cancelled";
    orders.push(order);
  }
  return { orders, warnings: costWarnings(orders), skippedRows: 0, sheet };
}

/* ─── Nuvemshop ─── */
function parseNuvemshopOrders(found) {
  const { headers, rows, firstRow, sheet } = found;
  const names = headers.map(normalize);
  const column = name => names.indexOf(name);
  const idColumn = column("numero do pedido");
  const dateColumn = column("data");
  const orderStatusColumn = column("status do pedido");
  const paymentStatusColumn = column("status do pagamento");
  const shippingStatusColumn = column("status do envio");
  const priceColumn = column("valor do produto");
  const quantityColumn = column("quantidade comprada");
  const subtotalColumn = column("subtotal");
  const totalColumn = column("total");
  const refundColumn = column("estorno");
  const refundDateColumn = column("data de estorno");
  const cancellationDateColumn = column("data e hora do cancelamento");
  const discountColumn = column("desconto");
  const skuColumn = optionalColumn(names, [/^sku$/, /sku do produto/, /codigo do produto/, /codigo/]);
  const titleColumn = optionalColumn(names, [/nome do produto/, /^produto$/, /^titulo/, /produto - nome/]);
  const feeColumn = optionalColumn(names, FEE_PATTERNS);
  const taxColumn = optionalColumn(names, TAX_PATTERNS);
  if ([idColumn, dateColumn, orderStatusColumn].some(index => index < 0) || [priceColumn, subtotalColumn, totalColumn].every(index => index < 0)) {
    throw new Error("A exportação da Nuvemshop não contém todas as colunas de pedido, data, status e valor.");
  }
  const aggregated = new Map();
  let skippedRows = 0;
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const id = String(row[idColumn] ?? "").trim();
    if (!id) { skippedRows++; return; }
    const date = parseNuvemshopDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pedido da Nuvemshop com data inválida.`);
    const quantityValue = quantityColumn >= 0 && present(row[quantityColumn]) ? parseMoneyValue(row[quantityColumn]) : 1;
    let unit = priceColumn >= 0 && present(row[priceColumn]) ? parseMoneyValue(row[priceColumn]) : null;
    if (unit === null && subtotalColumn >= 0 && present(row[subtotalColumn])) unit = parseMoneyValue(row[subtotalColumn]);
    if (unit === null && totalColumn >= 0 && present(row[totalColumn])) unit = parseMoneyValue(row[totalColumn]);
    if (unit === null || unit < 0 || quantityValue === null || !Number.isInteger(quantityValue) || quantityValue <= 0) {
      throw new Error(`Linha ${firstRow + index}: pedido da Nuvemshop com valor ou quantidade inválidos.`);
    }
    if (!aggregated.has(id)) {
      aggregated.set(id, {
        order: newOrder(id, date), itemTotal: 0, subtotal: 0, discount: 0, total: null,
        refund: null, cancelled: false, returned: false
      });
    }
    const entry = aggregated.get(id);
    const order = entry.order;
    if (!order.sourceRow || firstRow + index < order.sourceRow) order.sourceRow = firstRow + index;
    entry.itemTotal += Math.round(unit * quantityValue * 100);
    if (subtotalColumn >= 0 && present(row[subtotalColumn])) {
      const subtotal = parseMoneyValue(row[subtotalColumn]);
      if (subtotal !== null && subtotal >= 0) entry.subtotal = Math.max(entry.subtotal, Math.round(subtotal * 100));
    }
    if (discountColumn >= 0 && present(row[discountColumn])) {
      const discount = parseMoneyValue(row[discountColumn]);
      if (discount !== null && discount >= 0) entry.discount = Math.max(entry.discount, Math.round(discount * 100));
    }
    if (totalColumn >= 0 && present(row[totalColumn])) {
      const total = parseMoneyValue(row[totalColumn]);
      if (total !== null && total >= 0) entry.total = Math.max(entry.total || 0, Math.round(total * 100));
    }
    const orderStatus = normalize(row[orderStatusColumn]);
    if (isCancelledText(orderStatus) || (cancellationDateColumn >= 0 && present(row[cancellationDateColumn]))) entry.cancelled = true;
    const statusText = [orderStatus, normalize(row[paymentStatusColumn]), normalize(row[shippingStatusColumn])].join(" ");
    if (isReturnedText(statusText)) entry.returned = true;
    if (!order.statusText) order.statusText = String(row[orderStatusColumn] ?? "").trim().slice(0, 80);
    const refund = refundColumn >= 0 && present(row[refundColumn]) ? Math.abs(parseMoneyValue(row[refundColumn]) ?? 0) : null;
    if (refund !== null && (entry.refund === null || refund > entry.refund)) entry.refund = refund;
    if (refundDateColumn >= 0 && present(row[refundDateColumn])) entry.returned = true;
    const sku = skuColumn >= 0 ? String(row[skuColumn] ?? "").trim() : "";
    const title = titleColumn >= 0 ? String(row[titleColumn] ?? "").trim() : "";
    addItem(order, title || sku || "Item do pedido", sku, quantityValue);
    const takeMax = (columnIndex, field) => {
      if (columnIndex < 0 || !present(row[columnIndex])) return;
      const value = parseMoneyValue(row[columnIndex]);
      if (value !== null) {
        const cents = toCents(Math.abs(value));
        if (order[field] === null || cents > order[field]) order[field] = cents;
      }
    };
    takeMax(feeColumn, "saleFeeCents");
    takeMax(taxColumn, "taxCents");
  });
  if (!aggregated.size) throw new Error("Nenhum pedido da Nuvemshop foi encontrado na planilha.");
  const orders = [];
  for (const entry of aggregated.values()) {
    const order = entry.order;
    const productTotal = Math.max(entry.subtotal, entry.itemTotal);
    order.grossCents = Math.max(0, productTotal - entry.discount);
    // O Total da exportação inclui o frete: o resíduo sobre os produtos é o
    // frete do pedido (na consolidação diária ele é excluído das vendas).
    if (entry.total !== null) order.shippingCents = Math.max(0, entry.total - order.grossCents);
    order.refundedCents = Math.round((entry.refund ?? 0) * 100);
    order.refundsKnown = refundColumn >= 0;
    if (entry.cancelled) order.status = "cancelled";
    orders.push(order);
  }
  return { orders, warnings: costWarnings(orders), skippedRows, sheet };
}

/* ─── Magalu (relatório de pacotes) ─── */
function parseMagaluOrders(found) {
  const { headers, rows, firstRow, sheet } = found;
  const names = headers.map(normalize);
  const column = name => names.indexOf(name);
  const dateColumn = column("data do pacote");
  const orderColumn = column("numero do pedido");
  const packageColumn = column("numero do pacote");
  const statusColumn = names.findIndex(name => name.startsWith("status pacote"));
  const productsColumn = column("valor total dos produtos do pacote");
  const discountColumn = column("desconto totais do pacote");
  const shippingColumn = column("frete total do pacote");
  const totalColumn = column("valor total do pacote");
  const quantityColumn = optionalColumn(names, [/quantidade de itens/]);
  const feeColumn = optionalColumn(names, FEE_PATTERNS);
  const taxColumn = optionalColumn(names, TAX_PATTERNS);
  if ([dateColumn, orderColumn, packageColumn, statusColumn, productsColumn].some(index => index < 0)) {
    throw new Error("O relatório de pacotes da Magalu não contém todas as colunas de data, pedido, pacote, status e valor dos produtos.");
  }
  const orders = new Map();
  const seenPackages = new Set();
  const returnedAmounts = new Map();
  let duplicatePackages = 0;
  let skippedRows = 0;
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const orderId = String(row[orderColumn] ?? "").trim();
    if (!orderId) { skippedRows++; return; }
    const packageId = String(row[packageColumn] ?? "").trim();
    if (packageId) {
      const key = `${orderId}|${packageId}`;
      if (seenPackages.has(key)) { duplicatePackages++; return; }
      seenPackages.add(key);
    }
    const date = parseMagaluDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pacote da Magalu com data inválida.`);
    const products = parseMoneyValue(row[productsColumn]);
    let discount = discountColumn >= 0 && present(row[discountColumn]) ? parseMoneyValue(row[discountColumn]) : 0;
    if (discount === null && shippingColumn >= 0 && present(row[shippingColumn]) && totalColumn >= 0 && present(row[totalColumn])) {
      const shipping = parseMoneyValue(row[shippingColumn]) ?? 0;
      const total = parseMoneyValue(row[totalColumn]);
      discount = total === null ? null : Math.max(0, (products ?? 0) + shipping - total);
    }
    if (products === null || products < 0 || discount === null || discount < 0) {
      throw new Error(`Linha ${firstRow + index}: pacote da Magalu com valor ou desconto inválidos.`);
    }
    const valueCents = Math.max(0, Math.round((products - discount) * 100));
    if (!orders.has(orderId)) orders.set(orderId, newOrder(orderId, date));
    const order = orders.get(orderId);
    if (dayKey(date) < order.day) { order.day = dayKey(date); order.dateCreated = `${order.day}T12:00:00-03:00`; }
    if (!order.sourceRow || firstRow + index < order.sourceRow) order.sourceRow = firstRow + index;
    order.grossCents += valueCents;
    const status = normalize(row[statusColumn]);
    if (!order.statusText) order.statusText = String(row[statusColumn] ?? "").trim().slice(0, 80);
    if (isCancelledText(status)) {
      order.status = "cancelled";
      returnedAmounts.set(orderId, (returnedAmounts.get(orderId) || 0) + valueCents);
    } else if (isReturnedText(status)) {
      returnedAmounts.set(orderId, (returnedAmounts.get(orderId) || 0) + valueCents);
    }
    if (shippingColumn >= 0 && present(row[shippingColumn])) {
      const shipping = parseMoneyValue(row[shippingColumn]);
      if (shipping !== null && shipping >= 0) order.shippingCents = (order.shippingCents || 0) + toCents(shipping);
    }
    const addCost = (columnIndex, field) => {
      if (columnIndex < 0 || !present(row[columnIndex])) return;
      const value = parseMoneyValue(row[columnIndex]);
      if (value !== null) order[field] = (order[field] || 0) + toCents(Math.abs(value));
    };
    addCost(feeColumn, "saleFeeCents");
    addCost(taxColumn, "taxCents");
    const quantityValue = quantityColumn >= 0 ? parseMoneyValue(row[quantityColumn]) : 1;
    addItem(order, "Pacote Magalu", "", Number.isInteger(quantityValue) && quantityValue > 0 ? quantityValue : 1);
  });
  if (!orders.size) throw new Error("Nenhum pedido da Magalu foi encontrado na planilha.");
  for (const order of orders.values()) order.refundedCents = returnedAmounts.get(order.id) || 0;
  const result = [...orders.values()];
  const warnings = [...costWarnings(result)];
  if (duplicatePackages) warnings.push(`${duplicatePackages} pacote(s) repetido(s) foram ignorados.`);
  return { orders: result, warnings, skippedRows, sheet };
}

/* ─── Shopee (exportações por pedido do Seller Centre: pedidos e renda) ─── */
function parseDateAny(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear() };
  }
  const named = parseSheinDate(value);
  if (named) return named;
  const text = String(value ?? "").trim();
  let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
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

const SHOPEE_ID = [/^id do pedido$/, /^numero do pedido$/, /^order id$/, /pedido id$/];
const SHOPEE_DATE = [/^data do pedido$/, /^horario do pedido$/, /^data da compra$/, /^data de pagamento$/, /^data do pagamento$/, /^created time$/, /^data$/];
const SHOPEE_VALUE = [/subtotal do produto/, /^preco de venda/, /^valor total do pedido$/, /^total do pedido$/, /^order amount$/, /^preco original/, /^total de receita/];
const SHOPEE_UNIT = [/preco unitario/, /^unit price/];

export function isShopeeOrderExport(headers) {
  const names = headers.map(normalize);
  return names.some(name => SHOPEE_ID.some(pattern => pattern.test(name))) &&
    names.some(name => SHOPEE_DATE.some(pattern => pattern.test(name))) &&
    names.some(name => /nome do produto/.test(name) || name === "produto" || /^titulo/.test(name)) &&
    names.some(name => SHOPEE_VALUE.some(pattern => pattern.test(name)) || SHOPEE_UNIT.some(pattern => pattern.test(name)));
}

// Relatório de estatísticas da loja (abas "Pedido Feito"/"Produto Pago" e
// contribuições agregadas): totais por dia/produto, sem grão de pedido.
export function isShopeeStatsExport(headers) {
  const names = headers.map(normalize);
  return (names.some(name => name.includes("shopee")) && names.includes("vendas (brl)")) ||
    (names.includes("vendas (brl)") && names.includes("vendas canceladas") &&
      names.some(name => name.includes("devolvidas") && name.includes("reembolsadas")));
}

function shopeeColumn(names, patterns) {
  for (const pattern of patterns) {
    const index = names.findIndex(name => pattern.test(name) && !name.includes("subsidiada") && !name.includes("comprador"));
    if (index >= 0) return index;
  }
  return -1;
}

function parseShopeeOrders(found) {
  const { headers, rows, firstRow, sheet } = found;
  const names = headers.map(normalize);
  const column = patterns => shopeeColumn(names, patterns);
  const idColumn = column(SHOPEE_ID);
  const dateColumn = column(SHOPEE_DATE);
  const statusColumn = column([/^status do pedido$/, /^status$/]);
  const valueColumn = column(SHOPEE_VALUE);
  const unitColumn = column(SHOPEE_UNIT);
  const quantityColumn = column([/^quantidade$/, /^quantidade comprada$/, /quantidade do item/, /^qty$/, /^quantity$/]);
  const skuColumn = column([/sku de referencia/, /seller sku/, /^sku$/, /codigo sku/, /^modelo$/]);
  const titleColumn = column([/nome do produto/, /^produto$/, /^titulo/, /nome do item/]);
  const discountColumn = column([/desconto do vendedor/, /seller discount/]);
  const refundColumn = column([/valor do reembolso/, /^reembolso$/, /refund amount/, /valor reembolsado/]);
  const feeColumns = [/taxa de comissao/, /^comissao/, /commission fee/, /taxa de servico/, /service fee/, /taxa de transacao/, /taxa de pagamento/, /transaction fee/, /payment fee/]
    .map(pattern => names.findIndex(name => pattern.test(name))).filter(index => index >= 0);
  const shippingColumns = [/^custo de envio/, /frete estimado/, /^taxa de envio$/, /shipping fee(?! after| subsidi)/, /^frete( \(brl\))?$/]
    .map(pattern => names.findIndex(name => pattern.test(name) && !name.includes("subsidiada") && !name.includes("comprador") && !name.includes("pago pelo comprador")))
    .filter(index => index >= 0);
  const subsidyColumn = names.findIndex(name => /taxa de envio subsidiada|subsidiada pela shopee|shipping subsidy/.test(name));
  const taxColumns = [/^impostos?$/, /^tax$/, /valor do imposto/]
    .map(pattern => names.findIndex(name => pattern.test(name))).filter(index => index >= 0);
  if ([idColumn, dateColumn].some(index => index < 0) || (valueColumn < 0 && unitColumn < 0)) {
    throw new Error("A exportação da Shopee não contém as colunas de pedido, data e valor da venda.");
  }
  // Taxas do pedido podem vir repetidas em cada linha de item (relatório de
  // pedidos) ou por item (renda do pedido). Agrupamos pelo item: mesmo item
  // repetido vale o maior valor; itens diferentes somam.
  const orders = new Map();
  let skippedRows = 0;
  const chargeOf = (entry, field, key, cents) => {
    if (!entry[field].has(key) || cents > entry[field].get(key)) entry[field].set(key, cents);
  };
  const sumCharges = map => [...map.values()].reduce((sum, cents) => sum + cents, 0);
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const id = String(row[idColumn] ?? "").trim();
    const date = parseDateAny(row[dateColumn]);
    if (!id || !date) { skippedRows++; return; }
    const quantityValue = quantityColumn >= 0 && present(row[quantityColumn]) ? parseMoneyValue(row[quantityColumn]) : 1;
    let amount = valueColumn >= 0 && present(row[valueColumn]) ? parseMoneyValue(row[valueColumn]) : null;
    const isUnitColumn = valueColumn < 0;
    if (amount === null && unitColumn >= 0 && present(row[unitColumn])) amount = parseMoneyValue(row[unitColumn]);
    if (amount === null || amount < 0 || quantityValue === null || !Number.isInteger(quantityValue) || quantityValue <= 0) {
      throw new Error(`Linha ${firstRow + index}: pedido da Shopee com data, valor ou quantidade inválidos.`);
    }
    const sku = skuColumn >= 0 ? String(row[skuColumn] ?? "").trim() : "";
    const title = titleColumn >= 0 ? String(row[titleColumn] ?? "").trim() : "";
    const itemKey = `${sku}|${title}`;
    if (!orders.has(id)) {
      orders.set(id, {
        order: newOrder(id, date), fee: new Map(), shipping: new Map(), tax: new Map(), discount: new Map(),
        subsidy: new Map(), refund: 0
      });
    }
    const entry = orders.get(id);
    const order = entry.order;
    if (!order.sourceRow || firstRow + index < order.sourceRow) order.sourceRow = firstRow + index;
    // Desconto do vendedor: a receita bruta do motor é o valor cheio e o
    // desconto é abatido uma única vez na receita líquida. Quando a coluna
    // de valor já é o total pós-desconto do pedido, o desconto já está
    // refletido e não é abatido de novo.
    const valueName = valueColumn >= 0 ? names[valueColumn] : "";
    const discountApplies = discountColumn >= 0 && !/total do pedido|order amount|valor total/.test(valueName);
    let rowDiscountCents = 0;
    if (discountColumn >= 0 && present(row[discountColumn])) {
      const discountValue = parseMoneyValue(row[discountColumn]);
      if (discountValue !== null && discountValue >= 0) rowDiscountCents = toCents(discountValue);
    }
    if (discountApplies && rowDiscountCents) chargeOf(entry, "discount", itemKey, rowDiscountCents);
    const grossAmountCents = Math.round(amount * (isUnitColumn ? quantityValue : 1) * 100) + (discountApplies ? rowDiscountCents : 0);
    order.grossCents += grossAmountCents;
    const statusRaw = statusColumn >= 0 ? String(row[statusColumn] ?? "").trim() : "";
    const status = normalize(statusRaw);
    if (!order.statusText && statusRaw) order.statusText = statusRaw.slice(0, 80);
    if (isCancelledText(status)) order.status = "cancelled";
    const state = returnStateOf(status);
    const rank = { none: 0, finalized: 1, in_progress: 2 };
    if (rank[state] > rank[order.returnState]) order.returnState = state;
    addItem(order, title || sku || "Item do pedido", sku, quantityValue);
    const addCharge = (columnsToSum, field) => {
      for (const columnIndex of columnsToSum) {
        if (!present(row[columnIndex])) continue;
        const value = parseMoneyValue(row[columnIndex]);
        if (value !== null && value >= 0) chargeOf(entry, field, `${columnIndex}|${itemKey}`, toCents(value));
      }
    };
    addCharge(feeColumns, "fee");
    addCharge(shippingColumns, "shipping");
    addCharge(taxColumns, "tax");
    if (subsidyColumn >= 0 && present(row[subsidyColumn])) {
      const value = parseMoneyValue(row[subsidyColumn]);
      if (value !== null && value >= 0) chargeOf(entry, "subsidy", itemKey, toCents(value));
    }
    if (refundColumn >= 0 && present(row[refundColumn])) {
      const value = parseMoneyValue(row[refundColumn]);
      if (value !== null && value >= 0) entry.refund = Math.max(entry.refund, toCents(value));
      order.refundsKnown = true;
    }
  });
  if (!orders.size) throw new Error("Nenhum pedido da Shopee foi encontrado na planilha.");
  const result = [...orders.values()].map(entry => {
    const order = entry.order;
    if (entry.fee.size) order.saleFeeCents = sumCharges(entry.fee);
    if (entry.shipping.size) order.shippingCents = sumCharges(entry.shipping);
    if (entry.tax.size) order.taxCents = sumCharges(entry.tax);
    if (entry.discount.size) order.sellerDiscountCents = sumCharges(entry.discount);
    if (entry.subsidy.size) order.marketplaceCreditCents = sumCharges(entry.subsidy);
    order.refundedCents = entry.refund;
    return order;
  });
  return { orders: result, warnings: costWarnings(result), skippedRows, sheet };
}

const ADAPTERS = {
  shopee: { detector: isShopeeOrderExport, parse: parseShopeeOrders, label: "Shopee (pedidos/renda do pedido)" },
  shein: { detector: isSheinExport, parse: parseSheinOrders, label: "Shein" },
  tiktok: { detector: isTikTokExport, parse: parseTikTokOrders, label: "TikTok" },
  "nuvemshop": { detector: isNuvemshopExport, parse: parseNuvemshopOrders, label: "Nuvemshop" },
  magalu: { detector: isMagaluPackagesExport, parse: parseMagaluOrders, label: "Magalu (relatório de pacotes)" }
};

export function parseMarketplaceOrderSheet(marketplace, sheets) {
  if (marketplace === "mercado livre") return parseOrderMarginSheet(sheets);
  const adapter = ADAPTERS[marketplace];
  if (!adapter) {
    throw new Error("Esta planilha não traz os pedidos linha a linha. Use a exportação de vendas do marketplace para analisar pedido a pedido.");
  }
  if (marketplace === "shopee" && !findHeader(sheets, adapter.detector) && findHeader(sheets, isShopeeStatsExport)) {
    throw new Error("Este arquivo é o relatório de estatísticas da loja da Shopee (totais agregados por dia e por produto). Ele não traz número do pedido, tarifa nem frete por pedido, por isso não gera margem por pedido. Exporte o relatório de pedidos ou a renda do pedido no Seller Centre e importe esse arquivo.");
  }
  const found = findHeader(sheets, adapter.detector);
  if (!found) throw new Error(`Esta planilha não parece ser a exportação de vendas da ${adapter.label}.`);
  return adapter.parse(found);
}

// Detecta (sem lançar) se alguma aba é uma exportação por pedido conhecida;
// usado pela tela de Pedidos e margens para sugerir a plataforma de destino.
export function detectOrderSheetMarketplace(sheets) {
  if (findHeader(sheets, isMercadoLivreOrdersExport)) return "mercado livre";
  for (const [marketplace, adapter] of Object.entries(ADAPTERS)) {
    if (findHeader(sheets, adapter.detector)) return marketplace;
  }
  if (findHeader(sheets, isShopeeStatsExport)) return "shopee";
  return null;
}
