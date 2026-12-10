const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const isCancelled = status => /cancel/.test(status);
const isReturned = status => /devolv|devolu|reembols|estorn|return/.test(status);
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "")) ? String(value) : "";
const validId = value => /^[A-Za-z0-9_-]{1,64}$/.test(String(value ?? ""));

function source(fileName, sheet, row) {
  return { file: String(fileName || "Planilha de vendas").slice(0, 220), sheet: String(sheet || "").slice(0, 80), row: Number.isSafeInteger(row) && row > 0 ? row : 1 };
}

function itemsOf(order) {
  return (Array.isArray(order?.items) ? order.items : []).map((item, index) => ({
    sku: String(item?.sku || "").slice(0, 120),
    product: String(item?.title || "Produto não identificado").slice(0, 300),
    quantity: Number.isSafeInteger(item?.quantity) && item.quantity > 0 ? item.quantity : null,
    row: index + 1
  }));
}

// A exportação de vendas do Mercado Livre informa reembolsos/cancelamentos,
// mas não traz rastreamento, motivo nem data do reembolso. Criamos as
// ocorrências para conferência, sem presumir devolução física finalizada.
export function returnsDataFromOrders(orders, options = {}) {
  const from = validDay(options.from), to = validDay(options.to);
  const fileName = options.fileName, sheet = options.sheet;
  const data = { orders: [], cases: [], stats: [] };
  (Array.isArray(orders) ? orders : []).forEach((order, index) => {
    const soldAt = validDay(order?.day);
    if (!soldAt || (from && soldAt < from) || (to && soldAt > to)) return;
    const id = String(order?.id ?? "").trim();
    const items = itemsOf(order);
    // O identificador precisa ser aceito também pelo cadastro de pedidos.
    if (!validId(id) || !items.length) return;
    const status = String(order.statusText || (order.status === "cancelled" ? "Cancelado" : "Pago")).slice(0, 160);
    const refunded = Number.isSafeInteger(order.refundedCents) && order.refundedCents > 0 ? order.refundedCents : 0;
    const cancelled = order.status === "cancelled" || isCancelled(normalize(status));
    const row = Number.isSafeInteger(order.sourceRow) && order.sourceRow > 0 ? order.sourceRow : index + 2;
    data.orders.push({ id, soldAt, paidAt: cancelled ? "" : soldAt, status, returnedQuantity: null, items, source: source(fileName, sheet, row) });
    if (!cancelled && !refunded && !isReturned(normalize(status))) return;
    data.cases.push({
      id: `vendas-${id}`.slice(0, 120), orderId: id, soldAt, refundAt: "", deliveredAt: "", startedAt: "",
      status, solution: "", tracking: "", reason: "",
      note: "Registro criado a partir da planilha de vendas. A planilha não informa rastreamento, motivo nem data do reembolso; confira no painel do marketplace.",
      dispute: "", sellerNote: "",
      refundCents: refunded > 0 ? refunded : null, amountAmbiguous: false,
      items, source: source(fileName, sheet, row)
    });
  });
  return data;
}
