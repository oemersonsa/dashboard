const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";

function validDate(year, month, day) {
  return year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(year, month, 0).getDate();
}

// A exportação da Nuvemshop usa datas no formato 19/11/2026 16:44:51.
export function parseNuvemshopDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { day: value.getDate(), month: value.getMonth() + 1, year: value.getFullYear() };
  }
  const text = String(value ?? "").trim();
  const br = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
  if (br) {
    const day = Number(br[1]);
    const month = Number(br[2]);
    const year = Number(br[3]);
    return validDate(year, month, day) ? { day, month, year } : null;
  }
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[\sT]|$)/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    return validDate(year, month, day) ? { day, month, year } : null;
  }
  return null;
}

export function isNuvemshopExport(headers) {
  const names = headers.map(normalize);
  return names.includes("numero do pedido") &&
    names.includes("data") &&
    names.includes("status do pedido") &&
    names.includes("valor do produto") &&
    names.includes("quantidade comprada");
}

function parseMoney(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim().replace(/R\$|\s/g, "");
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

// A exportação traz uma linha por item. Vendas brutas usam o Subtotal do pedido
// menos o Desconto informado (sem frete), com o valor dos itens como fallback;
// pedidos são contados uma vez por "Número do Pedido". Reembolsos usam
// "Estorno", sem estimar valores ausentes.
export function groupNuvemshopOrders(headers, rows, firstRow = 2) {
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
  if ([idColumn, dateColumn, orderStatusColumn].some(index => index < 0) || [priceColumn, subtotalColumn, totalColumn].every(index => index < 0)) {
    throw new Error("A exportação da Nuvemshop não contém todas as colunas de pedido, data, status e valor.");
  }

  const orders = new Map();
  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const id = String(row[idColumn] ?? "").trim();
    if (!id) return;
    const date = parseNuvemshopDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pedido da Nuvemshop com data inválida.`);

    const quantity = quantityColumn >= 0 && present(row[quantityColumn]) ? parseMoney(row[quantityColumn]) : 1;
    let unit = priceColumn >= 0 && present(row[priceColumn]) ? parseMoney(row[priceColumn]) : null;
    if (unit === null && subtotalColumn >= 0 && present(row[subtotalColumn])) unit = parseMoney(row[subtotalColumn]);
    if (unit === null && totalColumn >= 0 && present(row[totalColumn])) unit = parseMoney(row[totalColumn]);
    if (unit === null || unit < 0 || !Number.isFinite(quantity) || quantity <= 0) {
      throw new Error(`Linha ${firstRow + index}: pedido da Nuvemshop com valor ou quantidade inválidos.`);
    }

    if (!orders.has(id)) {
      orders.set(id, { date, itemTotal: 0, subtotal: 0, discount: 0, rows: 0, refund: null, cancelled: false, returned: false });
    }
    const order = orders.get(id);
    order.rows++;
    order.itemTotal += Math.round(unit * quantity * 100);
    if (subtotalColumn >= 0 && present(row[subtotalColumn])) {
      const subtotal = parseMoney(row[subtotalColumn]);
      if (subtotal !== null && subtotal >= 0) order.subtotal = Math.max(order.subtotal, Math.round(subtotal * 100));
    }
    if (discountColumn >= 0 && present(row[discountColumn])) {
      const discount = parseMoney(row[discountColumn]);
      if (discount !== null && discount >= 0) order.discount = Math.max(order.discount, Math.round(discount * 100));
    }
    const orderStatus = normalize(row[orderStatusColumn]);
    if (/cancel/.test(orderStatus) || (cancellationDateColumn >= 0 && present(row[cancellationDateColumn]))) order.cancelled = true;
    const statusText = [orderStatus, normalize(row[paymentStatusColumn]), normalize(row[shippingStatusColumn])].join(" ");
    if (/devolu|devolv|reembols|estorn|return|refund/.test(statusText)) order.returned = true;

    const refund = refundColumn >= 0 && present(row[refundColumn]) ? Math.abs(parseMoney(row[refundColumn])) : null;
    if (refund !== null && (order.refund === null || refund > order.refund)) order.refund = refund;
    if (refundDateColumn >= 0 && present(row[refundDateColumn])) order.returned = true;
  });

  const days = new Map();
  let missingRefunds = 0;
  let multiItemOrders = 0;
  let returnedOrders = 0;
  let cancelledOrders = 0;
  for (const [id, order] of orders) {
    if (order.rows > 1) multiItemOrders++;
    const key = `${order.date.year}-${String(order.date.month).padStart(2, "0")}-${String(order.date.day).padStart(2, "0")}`;
    if (!days.has(key)) days.set(key, { gross: 0, orders: new Set(), returns: 0, cancelled: 0 });
    const day = days.get(key);
    day.orders.add(id);
    // Subtotal e Desconto são valores do pedido e podem se repetir em cada
    // item; usamos o maior valor para não somar o mesmo pedido em dobro. Se o
    // subtotal vier por item, a soma dos itens prevalece.
    const productTotal = order.subtotal >= order.itemTotal ? order.subtotal : order.itemTotal;
    day.gross += Math.max(0, productTotal - order.discount);

    const refundCents = Math.round((order.refund ?? 0) * 100);
    if (order.cancelled) {
      cancelledOrders++;
      day.cancelled += refundCents;
      if (order.refund === null) missingRefunds++;
    } else if (order.returned || refundCents > 0) {
      returnedOrders++;
      day.returns += refundCents;
      if (order.refund === null) missingRefunds++;
    }
  }

  return {
    rows: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => [date, day.gross / 100, day.orders.size, day.returns / 100, day.cancelled / 100]),
    missingRefunds, multiItemOrders, returnedOrders, cancelledOrders
  };
}
