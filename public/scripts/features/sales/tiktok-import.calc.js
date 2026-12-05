const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function isTikTokExport(headers) {
  const names = headers.map(normalize);
  return names.includes("order id") &&
    names.includes("order status") &&
    names.includes("sku subtotal after discount") &&
    names.includes("order refund amount") &&
    (names.includes("created time") || names.includes("paid time"));
}

// A exportação da TikTok usa datas no formato 11/28/2026 2:09:26 PM.
export function parseTikTokDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear() };
  }
  const text = String(value ?? "").trim();
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
  if (us) {
    const month = Number(us[1]);
    const day = Number(us[2]);
    const year = Number(us[3]);
    return validDate(year, month, day) ? { day, month, year } : null;
  }
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[\sT]|$)/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    return validDate(year, month, day) ? { day, month, year } : null;
  }
  const written = normalize(text).match(/^(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})(?:\s|$)/);
  if (written) {
    const month = MONTHS.indexOf(written[2]) + 1;
    const day = Number(written[1]);
    const year = Number(written[3]);
    return validDate(year, month, day) ? { day, month, year } : null;
  }
  return null;
}

function validDate(year, month, day) {
  return year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(year, month, 0).getDate();
}

function parseMoney(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim().replace(/BRL|R\$/gi, "").replace(/\s/g, "");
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

export function groupTikTokOrders(headers, rows, firstRow = 3) {
  const names = headers.map(normalize);
  const column = name => names.indexOf(name);
  const idColumn = column("order id");
  const statusColumn = column("order status");
  const typeColumn = names.findIndex(name => name.includes("cancel") && name.includes("return type"));
  const returnQtyColumn = column("sku quantity of return");
  const quantityColumn = column("quantity");
  const unitPriceColumn = column("sku unit original price");
  const beforeColumn = column("sku subtotal before discount");
  const platformDiscountColumn = column("sku platform discount");
  const sellerDiscountColumn = column("sku seller discount");
  const afterColumn = column("sku subtotal after discount");
  const orderAmountColumn = column("order amount");
  const refundColumn = column("order refund amount");
  const dateColumn = column("created time") >= 0 ? column("created time") : column("paid time");
  if ([idColumn, statusColumn, refundColumn, dateColumn].some(index => index < 0) || (afterColumn < 0 && orderAmountColumn < 0)) {
    throw new Error("A exportação da TikTok não contém todas as colunas de pedido, status, data, valor e reembolso.");
  }

  const orders = new Map();
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const id = String(row[idColumn] ?? "").trim();
    // A primeira linha após o cabeçalho é a descrição das colunas.
    if (!/^\d+$/.test(id)) return;
    const date = parseTikTokDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pedido da TikTok com data inválida.`);

    let amount = null;
    if (afterColumn >= 0 && present(row[afterColumn])) amount = parseMoney(row[afterColumn]);
    else if (beforeColumn >= 0 && present(row[beforeColumn])) {
      const before = parseMoney(row[beforeColumn]) ?? 0;
      const platformDiscount = platformDiscountColumn >= 0 ? parseMoney(row[platformDiscountColumn]) ?? 0 : 0;
      const sellerDiscount = sellerDiscountColumn >= 0 ? parseMoney(row[sellerDiscountColumn]) ?? 0 : 0;
      amount = Math.max(0, before - platformDiscount - sellerDiscount);
    } else if (unitPriceColumn >= 0 && quantityColumn >= 0 && present(row[unitPriceColumn])) {
      amount = (parseMoney(row[unitPriceColumn]) ?? 0) * (parseMoney(row[quantityColumn]) ?? 0);
    }
    const orderAmount = orderAmountColumn >= 0 ? parseMoney(row[orderAmountColumn]) : null;
    const refund = refundColumn >= 0 ? parseMoney(row[refundColumn]) : null;
    if ((amount !== null && amount < 0) || (refund !== null && refund < 0) || (orderAmount !== null && orderAmount < 0)) {
      throw new Error(`Linha ${firstRow + index}: pedido da TikTok com valor ou reembolso inválido.`);
    }

    if (!orders.has(id)) {
      orders.set(id, { date, gross: 0, hasAmount: false, orderAmount: null, refund: null, statuses: [], types: [], returnQty: 0, rows: 0 });
    }
    const order = orders.get(id);
    order.rows++;
    if (amount !== null) { order.gross += amount; order.hasAmount = true; }
    if (orderAmount !== null && (order.orderAmount === null || orderAmount > order.orderAmount)) order.orderAmount = orderAmount;
    if (refund !== null && (order.refund === null || refund > order.refund)) order.refund = refund;
    order.statuses.push(normalize(row[statusColumn]));
    if (typeColumn >= 0) order.types.push(normalize(row[typeColumn]));
    if (returnQtyColumn >= 0) order.returnQty += parseMoney(row[returnQtyColumn]) ?? 0;
  });

  const days = new Map();
  let missingRefunds = 0;
  let multiSkuOrders = 0;
  let returnedOrders = 0;
  let cancelledOrders = 0;
  for (const [id, order] of orders) {
    if (order.rows > 1) multiSkuOrders++;
    const key = `${order.date.year}-${String(order.date.month).padStart(2, "0")}-${String(order.date.day).padStart(2, "0")}`;
    if (!days.has(key)) days.set(key, { gross: 0, orders: new Set(), returns: 0, cancelled: 0 });
    const day = days.get(key);
    day.orders.add(id);
    day.gross += Math.round((order.hasAmount ? order.gross : (order.orderAmount ?? 0)) * 100);

    const statuses = order.statuses.join(" ");
    const types = order.types.join(" ");
    const cancelled = /cancel/.test(statuses) || /cancel/.test(types);
    const returned = /devolu|devolv|reembols|return|refund/.test(statuses) ||
      /devolu|reembols|return|refund/.test(types) || order.returnQty > 0;
    const refundCents = Math.round((order.refund ?? 0) * 100);
    if (cancelled) {
      cancelledOrders++;
      day.cancelled += refundCents;
      if (order.refund === null) missingRefunds++;
    } else if (returned || refundCents > 0) {
      returnedOrders++;
      day.returns += refundCents;
      if (returned && order.refund === null) missingRefunds++;
    }
  }

  return {
    rows: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => [date, day.gross / 100, day.orders.size, day.returns / 100, day.cancelled / 100]),
    missingRefunds, multiSkuOrders, returnedOrders, cancelledOrders
  };
}
