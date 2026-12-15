// Normalização/classificação de casos vindos da API do Mercado Livre já importados.
// A coleta via API foi removida; isto permanece para os casos já presentes na base.

const text = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const bad = () => { throw Object.assign(new Error("ml_invalid_response"), { code: "ml_invalid_response", statusCode: 502 }); };
export function mlId(value) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) bad();
  const id = String(value ?? ""); if (!/^\d{1,24}$/.test(id)) bad(); return id;
}
const quantity = value => value !== null && value !== "" && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1000000 ? Number(value) : null;
const localDate = value => { const result = text(value, 40); if (result && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(result) || !Number.isFinite(Date.parse(result + "Z")) || new Date(result + "Z").toISOString().slice(0, 19) !== result)) bad(); return result; };
export function normalizeMlApi(value, order = false) {
  if (!value || value.provider !== "mercadoLivre") bad();
  const common = { provider: "mercadoLivre", sellerId: mlId(value.sellerId) };
  const amount = value => { if (value == null) return null; if (!Number.isSafeInteger(value) || value < 0 || value > 1e12) bad(); return value; };
  if (order) return { ...common, currency: text(value.currency, 10), refundsKnown: value.refundsKnown === true, refundedCents: amount(value.refundedCents), split: value.split === true };
  if (!["claims", "reviews", "shipments", "issues"].every(key => Array.isArray(value[key]) && value[key].length <= 200)) bad();
  return { ...common, returnId: value.returnId ? mlId(value.returnId) : "", returnStatus: text(value.returnStatus, 40), moneyStatus: text(value.moneyStatus, 40),
    subtype: text(value.subtype, 40), refundAt: text(value.refundAt, 40), closedAt: localDate(value.closedAt), reviewRequired: value.reviewRequired === true,
    claims: value.claims.map(claim => ({ id: mlId(claim.id), status: text(claim.status, 40), stage: text(claim.stage, 40), type: text(claim.type, 40),
      resolution: text(claim.resolution, 80), resolvedAt: localDate(claim.resolvedAt), reviewPending: claim.reviewPending === true })),
    reviews: value.reviews.map(row => ({ orderId: row.orderId ? mlId(row.orderId) : "", stage: text(row.stage, 40), status: text(row.status, 40), sellerStatus: text(row.sellerStatus, 40),
      sellerReason: text(row.sellerReason, 40), condition: text(row.condition, 40), destination: text(row.destination, 40), missingQuantity: quantity(row.missingQuantity) })),
    shipments: value.shipments.map(row => ({ id: mlId(row.id), status: text(row.status, 40), type: text(row.type, 40), destination: text(row.destination, 40), deliveredAt: localDate(row.deliveredAt) })),
    issues: [...new Set(value.issues.map(code => text(code, 100)))], orderRefundCents: amount(value.orderRefundCents) };
}
export function mlReceipt(api) {
  const seller = api.shipments.filter(row => row.destination === "seller_address");
  const warehouse = api.shipments.filter(row => row.destination === "warehouse" && row.type === "return");
  // Uma primeira perna entregue no warehouse não comprova a chegada ao vendedor.
  const legs = seller.length ? seller : warehouse;
  const received = legs.length > 0 && legs.every(row => row.status === "delivered" && row.deliveredAt);
  const warehouseFinal = !seller.length && api.reviews.length > 0 && api.reviews.every(row => ["closed", "timeout"].includes(row.stage) && row.destination === "meli" && !["missing", ""].includes(row.condition));
  const recognized = api.shipments.every(row => ["seller_address", "warehouse"].includes(row.destination) && ["return", "return_from_triage"].includes(row.type));
  return { received, final: received && recognized && (seller.length > 0 || warehouseFinal), date: received ? legs.map(row => row.deliveredAt).sort().at(-1) : "", destination: seller.length ? "seller" : "warehouse" };
}
export function classifyMlCase(row) {
  const api = row.api;
  if (["cancelled", "expired"].includes(api.returnStatus) || api.claims.length && api.claims.every(claim => ["return_canceled", "return_expired"].includes(claim.resolution))) return "cancelled";
  if (api.issues.length || !api.claims.length || api.claims.some(claim => !["opened", "closed"].includes(claim.status))) return "review";
  if (api.claims.some(claim => claim.stage === "recontact" || claim.status !== "closed" && claim.stage === "dispute") || api.reviews.some(review =>
    ["claimed", "failed"].includes(review.sellerStatus) || review.condition === "missing" || (review.missingQuantity ?? 0) > 0 || review.sellerReason)) return "review";
  const receipt = mlReceipt(api), closed = api.claims.every(claim => claim.status === "closed") && Boolean(api.closedAt);
  const reviewPending = api.claims.some(claim => claim.reviewPending) || api.reviewRequired && (!api.reviews.length || api.reviews.some(review =>
    !["closed", "timeout"].includes(review.stage) || review.sellerStatus === "pending"));
  if (closed && api.moneyStatus === "refunded" && api.subtype === "low_cost" && api.refundAt === "n/a" && !api.shipments.length) return "refundOnly";
  if (closed && api.returnStatus === "delivered" && api.moneyStatus === "refunded" && receipt.final && !reviewPending && row.items.length && row.items.every(item => item.quantity > 0)) return "completed";
  if (receipt.received || api.returnStatus === "delivered") return "returnedPending";
  if (["pending", "pending_cancel", "shipped", "pending_delivered", "scheduled", "label_generated", "pending_expiration"].includes(api.returnStatus) || !api.returnId && api.claims.some(claim => claim.status === "opened")) return "pending";
  return "review";
}
