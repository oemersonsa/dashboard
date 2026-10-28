// Contratos de leitura: claims v1, returns v2, return reviews v1 e shipments.
// Não persiste respostas brutas, mensagens, contatos, endereços ou pagamentos.
const text = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const bad = () => { throw Object.assign(new Error("ml_invalid_response"), { code: "ml_invalid_response", statusCode: 502 }); };
export function mlId(value) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) bad();
  const id = String(value ?? ""); if (!/^\d{1,24}$/.test(id)) bad(); return id;
}
export function mlDate(value) {
  if (!value) return "";
  const input = String(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(input) || !Number.isFinite(Date.parse(input)) || new Date(input.slice(0, 19) + "Z").toISOString().slice(0, 19) !== input.slice(0, 19)) bad();
  return new Date(Date.parse(input) - 3 * 3600000).toISOString().slice(0, 19);
}
const cents = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e9 ? Math.round(value * 100) : null;
const quantity = value => value !== null && value !== "" && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1000000 ? Number(value) : null;
const source = endpoint => ({ kind: "api", provider: "mercadoLivre", file: "API Mercado Livre", sheet: endpoint, row: 1 });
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
export function mlOrder(raw, sellerId) {
  const id = mlId(raw?.id);
  if (mlId(raw.seller?.id) !== sellerId || !Array.isArray(raw.order_items) || !raw.order_items.length || raw.order_items.length > 200 || !raw.date_created) bad();
  const items = raw.order_items.map((row, index) => {
    if (!(quantity(row.quantity) > 0) || cents(row.unit_price) === null || !row.item?.id || row.item.variation_attributes && !Array.isArray(row.item.variation_attributes)) bad();
    return { itemId: text(row.item.id, 40), variationId: row.item.variation_id == null ? "" : mlId(row.item.variation_id),
      sku: text(row.item.seller_sku || row.item.seller_custom_field, 120), product: text(row.item.title, 300), variant: (row.item.variation_attributes || []).map(v => text(v.value_name, 60)).join(" / ").slice(0, 160),
      quantity: quantity(row.quantity), subtotalCents: raw.currency_id === "BRL" ? cents(row.unit_price) * row.quantity : null, row: index + 1 };
  });
  const payments = raw.payments || [];
  const known = payments.length > 0 && payments.every(row => cents(row.transaction_amount_refunded) !== null);
  return { id, soldAt: mlDate(raw.date_created), paidAt: mlDate(raw.date_closed), status: text(raw.status), returnedQuantity: null, items, source: source(`/orders/${id}`),
    api: { provider: "mercadoLivre", sellerId, currency: text(raw.currency_id, 10), refundsKnown: known && raw.currency_id === "BRL",
      refundedCents: known && raw.currency_id === "BRL" ? payments.reduce((sum, row) => sum + cents(row.transaction_amount_refunded), 0) : null,
      split: raw.cancel_detail?.code === "pack_splitted" } };
}
export function mlClaim(raw, sellerId) {
  const id = mlId(raw?.id);
  if (!Array.isArray(raw.players) || !raw.players.some(row => String(row.user_id ?? row.id) === sellerId && row.role === "respondent") || !raw.date_created) bad();
  return { id, resource: text(raw.resource, 30), resourceId: raw.resource_id == null ? "" : mlId(raw.resource_id), status: text(raw.status, 40), stage: text(raw.stage, 40),
    type: text(raw.type, 40), reasonId: text(raw.reason_id, 80), createdAt: mlDate(raw.date_created), updatedAt: mlDate(raw.last_updated),
    resolution: text(raw.resolution?.reason, 80), resolvedAt: mlDate(raw.resolution?.date_created),
    hasReturn: ["return", "returns"].includes(raw.type) || (raw.related_entities || []).includes("return"),
    reviewPending: (raw.players || []).filter(row => String(row.user_id ?? row.id) === sellerId).some(row => (row.available_actions || []).some(action => /^return_review/.test(action.action || ""))) };
}
export function mlReturn(raw, claimId) {
  const id = mlId(raw?.id);
  if (raw.claim_id != null && mlId(raw.claim_id) !== claimId && !(raw.resources || []).some(row => row.resource === "claim" && String(row.resource_id) === claimId)) bad();
  if (!Array.isArray(raw.orders) || !Array.isArray(raw.shipments) || raw.orders.length > 100 || raw.shipments.length > 8 || (raw.resources || []).length > 20) bad();
  if (new Set(raw.orders.map(row => `${row.order_id}:${row.item_id}:${row.variation_id ?? ""}`)).size !== raw.orders.length) bad();
  return { id, status: text(raw.status, 40), moneyStatus: text(raw.status_money, 40), subtype: text(raw.subtype, 40), refundAt: text(raw.refund_at, 40),
    createdAt: mlDate(raw.date_created), closedAt: mlDate(raw.date_closed), reviewRequired: (raw.related_entities || []).includes("reviews"),
    claimIds: [...new Set((raw.resources || []).filter(row => row.resource === "claim").map(row => mlId(row.resource_id)))].slice(0, 20),
    orders: raw.orders.map(row => ({ orderId: mlId(row.order_id), itemId: text(row.item_id, 40), variationId: row.variation_id == null ? "" : mlId(row.variation_id), quantity: quantity(row.return_quantity), context: text(row.context_type, 30) })),
    shipments: raw.shipments.map(row => ({ id: mlId(row.shipment_id), status: text(row.status, 40), type: text(row.type, 40), destination: text(row.destination?.name, 40), deliveredAt: "" })) };
}
export function mlShipment(raw, reference) {
  if (mlId(raw?.id) !== reference.id) bad();
  return { ...reference, status: text(raw.status, 40), deliveredAt: mlDate(raw.status_history?.date_delivered) };
}
export function mlReviews(raw) {
  if (!Array.isArray(raw?.reviews) || raw.reviews.length > 100) bad();
  return raw.reviews.flatMap(row => (row.resource_reviews || []).map(review => ({ orderId: row.resource === "order" ? mlId(row.resource_id) : "", stage: text(review.stage, 40),
    status: text(review.status, 40), sellerStatus: text(review.seller_status, 40), sellerReason: text(review.seller_reason, 40),
    condition: text(review.product_condition, 40), destination: text(review.product_destination, 40), missingQuantity: quantity(review.missing_quantity) })));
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
export function mlCases(bundles, orders, sellerId) {
  const result = new Map(), byOrder = new Map(orders.map(row => [row.id, row]));
  for (const bundle of bundles) {
    const { claim, returned, reviews, shipments, issues } = bundle;
    const references = returned?.orders.length ? returned.orders : [{ orderId: claim.resource === "order" ? claim.resourceId : `ml-resource-${claim.id}`, itemId: "", variationId: "", quantity: null, context: "" }];
    for (const orderId of new Set(references.map(row => row.orderId))) {
      const order = byOrder.get(orderId), entries = references.filter(row => row.orderId === orderId);
      const problems = [...issues]; if (!order) problems.push("order_unavailable");
      if (order && (order.api.currency !== "BRL" || order.api.split)) problems.push("unsupported_order");
      const items = returned?.subtype === "low_cost" ? (order?.items || []).map(item => ({ ...item, quantity: null, subtotalCents: null })) : entries.flatMap(ref => {
        const matches = (order?.items || []).filter(item => item.itemId === ref.itemId && item.variationId === ref.variationId);
        if (matches.length !== 1 || ref.context === "incomplete" || !(ref.quantity > 0) || ref.quantity > matches[0].quantity) { problems.push("item_or_quantity_unconfirmed"); return []; }
        return [{ ...matches[0], quantity: ref.quantity, subtotalCents: null }];
      });
      const id = returned ? `ml-return-${returned.id}-${orderId}` : `ml-claim-${claim.id}-${orderId}`;
      const api = { provider: "mercadoLivre", sellerId, returnId: returned?.id || "", claims: [claim], returnStatus: returned?.status || "", moneyStatus: returned?.moneyStatus || "",
        subtype: returned?.subtype || "", refundAt: returned?.refundAt || "", closedAt: returned ? returned.closedAt : claim.resolvedAt, reviewRequired: returned?.reviewRequired || false,
        reviews: reviews.filter(row => !row.orderId || row.orderId === orderId), shipments, issues: [...new Set(problems)],
        orderRefundCents: order?.api.refundedCents ?? null };
      if (!returned && !issues.length) api.issues.push("return_not_confirmed");
      const row = { id, orderId, soldAt: order?.soldAt || "", refundAt: "", deliveredAt: "", startedAt: returned?.createdAt || claim.createdAt,
        status: returned?.status || claim.status, solution: returned?.subtype === "low_cost" ? "Apenas reembolso" : returned ? "Retorno e Reembolso" : "Não comprovada",
        tracking: shipments.map(row => `${row.type}: ${row.status}`).join("; "), reason: bundle.reason || claim.reasonId, note: "", dispute: "", sellerNote: "",
        refundCents: null, amountAmbiguous: false, items, source: source(returned ? `/post-purchase/v2/claims/${claim.id}/returns` : `/post-purchase/v1/claims/${claim.id}`), api };
      const old = result.get(id);
      if (old) {
        if (["returnStatus", "moneyStatus", "closedAt"].some(key => old.api[key] !== row.api[key])) row.api.issues.push("return_changed_during_query");
        row.api.claims = [...new Map([...old.api.claims, ...row.api.claims].map(claim => [claim.id, claim])).values()];
        row.api.issues = [...new Set([...old.api.issues, ...row.api.issues])];
        row.reason = [...new Set([old.reason, row.reason])].filter(Boolean).join("; ");
      }
      row.deliveredAt = mlReceipt(row.api).date;
      result.set(id, row);
    }
  }
  return [...result.values()];
}
