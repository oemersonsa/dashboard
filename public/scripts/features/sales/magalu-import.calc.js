const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";

function validDate(year, month, day) {
  return year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(year, month, 0).getDate();
}

// O relatório de pacotes da Magalu usa datas no formato 10/11/2026 19:50:50.
export function parseMagaluDate(value) {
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

// O relatório de pacotes traz uma linha por pacote. Para o dashboard, o
// relatório de pedidos não é necessário: ele mistura frete no valor bruto e não
// separa o desconto. O relatório de pacotes permite usar apenas o valor dos
// produtos, sem frete, e identificar cancelamentos/devoluções por pacote.
export function isMagaluPackagesExport(headers) {
  const names = headers.map(normalize);
  return names.includes("data do pacote") &&
    names.includes("numero do pedido") &&
    names.includes("numero do pacote") &&
    names.some(name => name.startsWith("status pacote")) &&
    names.includes("valor total dos produtos do pacote") &&
    names.includes("desconto totais do pacote") &&
    names.includes("valor total do pacote");
}

export function isMagaluOrdersExport(headers) {
  const names = headers.map(normalize);
  return names.includes("data do pedido") &&
    names.includes("numero do pedido") &&
    names.includes("valor bruto do pedido") &&
    names.includes("valor total do item") &&
    names.includes("quantidade de itens");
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

const dayKey = date => `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;

export function groupMagaluPackages(headers, rows, firstRow = 2) {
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
  if ([dateColumn, orderColumn, packageColumn, statusColumn, productsColumn].some(index => index < 0)) {
    throw new Error("O relatório de pacotes da Magalu não contém todas as colunas de data, pedido, pacote, status e valor dos produtos.");
  }

  const orders = new Map();
  const seenPackages = new Set();
  let duplicatePackages = 0;
  let cancelledPackages = 0;
  let returnedPackages = 0;

  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const orderId = String(row[orderColumn] ?? "").trim();
    if (!orderId) return;
    const packageId = String(row[packageColumn] ?? "").trim();
    if (packageId) {
      const key = `${orderId}|${packageId}`;
      if (seenPackages.has(key)) { duplicatePackages++; return; }
      seenPackages.add(key);
    }
    const date = parseMagaluDate(row[dateColumn]);
    if (!date) throw new Error(`Linha ${firstRow + index}: pacote da Magalu com data inválida.`);
    const products = parseMoney(row[productsColumn]);
    let discount = discountColumn >= 0 && present(row[discountColumn]) ? parseMoney(row[discountColumn]) : 0;
    if (discount === null && shippingColumn >= 0 && present(row[shippingColumn]) && totalColumn >= 0 && present(row[totalColumn])) {
      // Sem a coluna de desconto, reconstrói pelo total menos o frete.
      const shipping = parseMoney(row[shippingColumn]) ?? 0;
      const total = parseMoney(row[totalColumn]);
      discount = total === null ? null : Math.max(0, (products ?? 0) + shipping - total);
    }
    if (products === null || products < 0 || discount === null || discount < 0) {
      throw new Error(`Linha ${firstRow + index}: pacote da Magalu com valor ou desconto inválidos.`);
    }
    // Vendas do dashboard excluem frete. O valor do pacote é o produto menos
    // o desconto; o total do pacote (com frete) não é usado.
    const value = Math.max(0, Math.round((products - discount) * 100));

    if (!orders.has(orderId)) orders.set(orderId, { date, gross: 0, cancelled: 0, returns: 0, packages: 0 });
    const order = orders.get(orderId);
    if (dayKey(date) < dayKey(order.date)) order.date = date;
    order.packages++;
    order.gross += value;
    const status = normalize(row[statusColumn]);
    if (/cancel/.test(status)) {
      order.cancelled += value;
      cancelledPackages++;
    } else if (/devolu|devolv|reembols|estorn|return|refund/.test(status)) {
      order.returns += value;
      returnedPackages++;
    }
  });

  const days = new Map();
  let multiPackageOrders = 0;
  for (const [id, order] of orders) {
    if (order.packages > 1) multiPackageOrders++;
    const key = dayKey(order.date);
    if (!days.has(key)) days.set(key, { gross: 0, orders: new Set(), returns: 0, cancelled: 0 });
    const day = days.get(key);
    day.orders.add(id);
    day.gross += order.gross;
    day.returns += order.returns;
    day.cancelled += order.cancelled;
  }

  return {
    rows: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => [date, day.gross / 100, day.orders.size, day.returns / 100, day.cancelled / 100]),
    multiPackageOrders, cancelledPackages, returnedPackages, duplicatePackages
  };
}
