import { parseSheinDate } from "./shein-import.calc.js";

const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const present = value => String(value ?? "").trim() !== "";
const isRefundStatus = status => /cancel|reembols|devolu|devolvido/.test(status);

export function isMercadoLivreExport(headers) {
  const names = headers.map(normalize);
  return names.includes("data de venda") && names.includes("receita por produtos (brl)") && names.includes("preco unitario de venda do anuncio (brl)");
}

export function groupMercadoLivreOrders(headers, rows, firstRow = 8) {
  const names = headers.map(normalize);
  const idColumn = names.findIndex(name => /^(n\.?[º°]?|numero).*venda$/.test(name));
  const dateColumn = names.indexOf("data de venda");
  const unitsColumn = names.indexOf("unidades");
  const priceColumn = names.indexOf("preco unitario de venda do anuncio (brl)");
  const revenueColumn = names.indexOf("receita por produtos (brl)");
  const refundColumn = names.indexOf("cancelamentos e reembolsos (brl)");
  const statusColumn = names.indexOf("estado");
  const packageItemColumn = names.indexOf("pacote de diversos produtos");
  if ([idColumn, dateColumn, unitsColumn, priceColumn, revenueColumn, refundColumn, statusColumn].some(index => index < 0)) {
    throw new Error("A exportação do Mercado Livre não contém todas as colunas de venda, data, unidades, preço e reembolso.");
  }
  const number = value => {
    if (typeof value === "number") return value;
    const text = String(value ?? "").trim().replace(/R\$|\s/g, "");
    return Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
  };

  // O relatório traz um resumo "Pacote de N produtos" e, logo abaixo, os itens
  // vendidos no mesmo horário. O resumo concentra o valor do reembolso, então
  // as linhas precisam ser conciliadas pelo horário para não perder devoluções
  // nem somar a venda duas vezes.
  const groups = new Map();
  let estimatedSales = 0;
  let skippedRows = 0;
  let packageRows = 0;
  let emptyRows = 0;

  rows.forEach((row, index) => {
    if (!row.some(present)) return;
    const status = normalize(row[statusColumn]);
    const isPackage = /^pacote de \d+ produtos?/.test(status);
    if (!present(row[unitsColumn]) && !present(row[priceColumn]) && !present(row[revenueColumn]) && !present(row[refundColumn])) {
      skippedRows++;
      if (isPackage) packageRows++; else emptyRows++;
      return;
    }
    if (isPackage) { packageRows++; skippedRows++; }
    const date = parseSheinDate(row[dateColumn]);
    const id = String(row[idColumn] ?? "").trim();
    const units = number(row[unitsColumn]);
    const price = number(row[priceColumn]);
    const hasRevenue = present(row[revenueColumn]);
    const gross = hasRevenue ? number(row[revenueColumn]) : price * units;
    const hasRefund = present(row[refundColumn]);
    const refund = hasRefund ? Math.abs(number(row[refundColumn])) : 0;
    if (!date || !id || !Number.isFinite(gross) || gross < 0 || !Number.isFinite(refund) ||
        (!hasRevenue && (!present(row[priceColumn]) || !Number.isInteger(units) || units <= 0))) {
      throw new Error(`Linha ${firstRow + index}: venda do Mercado Livre com data, preço, unidades ou reembolso inválidos.`);
    }
    if (!hasRevenue) estimatedSales++;
    const key = `${date.year}-${date.month}-${date.day}|${String(row[dateColumn] ?? "").trim()}`;
    if (!groups.has(key)) groups.set(key, { date, packages: [], products: [] });
    const packaged = packageItemColumn < 0 ? null : normalize(row[packageItemColumn]) === "sim";
    const item = { status, id, gross, refund, hasRefund, packaged, needsRefund: !hasRefund && isRefundStatus(status) };
    if (isPackage) groups.get(key).packages.push(item); else groups.get(key).products.push(item);
  });

  const days = new Map();
  const dayFor = date => {
    const key = `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
    if (!days.has(key)) days.set(key, { gross: 0, orders: new Set(), returns: 0, cancelled: 0 });
    return days.get(key);
  };
  const addRefund = (day, refund, statuses) => {
    if (!refund) return;
    const cents = Math.round(refund * 100);
    if (statuses.some(status => /cancel/.test(status))) day.cancelled += cents;
    else day.returns += cents;
  };
  const countMissing = items => items.filter(item => item.needsRefund).length;
  let missingRefunds = 0;

  for (const group of groups.values()) {
    const day = dayFor(group.date);
    // Vendas e pedidos vêm dos itens. O resumo do pacote só é usado quando o
    // relatório não trouxe as linhas de item correspondentes.
    const saleRows = group.products.length ? group.products : group.packages;
    saleRows.forEach(item => {
      day.gross += Math.round(item.gross * 100);
      day.orders.add(item.id);
    });
    if (!group.products.length) {
      group.packages.forEach(item => addRefund(day, item.refund, [item.status]));
      missingRefunds += countMissing(group.packages);
      continue;
    }
    const packageHasRefund = group.packages.some(item => item.hasRefund);
    // O resumo do pacote já representa o reembolso dos itens marcados com
    // "Pacote de diversos produtos = Sim" no mesmo horário.
    const packagedItems = group.products.filter(item => item.packaged !== false);
    const standaloneItems = group.products.filter(item => item.packaged === false);
    if (packageHasRefund) {
      const coveredItems = packagedItems.length ? packagedItems : group.products;
      addRefund(day, group.packages.reduce((sum, item) => sum + item.refund, 0), coveredItems.map(item => item.status));
      if (packagedItems.length) {
        standaloneItems.forEach(item => addRefund(day, item.refund, [item.status]));
        missingRefunds += countMissing(standaloneItems);
      }
    } else {
      group.products.forEach(item => addRefund(day, item.refund, [item.status]));
      missingRefunds += countMissing(group.products);
    }
  }

  return {
    rows: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => [date, day.gross / 100, day.orders.size, day.returns / 100, day.cancelled / 100]),
    missingRefunds, estimatedSales, skippedRows, packageRows, emptyRows
  };
}
