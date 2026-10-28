import { mlOrder, mlClaim, mlReturn, mlShipment, mlReviews, mlCases } from "../../public/scripts/features/returns-analysis/returns-analysis-ml.calc.mjs";
export function mlFixture(seller = "123") {
  const orders = {}, claims = {}, returns = {}, shipments = {}, reviews = {};
  for (let i = 1; i <= 6; i++) {
    const orderId = String(1000 + i), claimId = String(100 + i), returnId = String(200 + i), shipmentId = String(300 + i);
    orders[orderId] = { id: orderId, seller: { id: seller }, status: "paid", currency_id: "BRL", date_created: i === 1 ? "2026-09-30T23:30:00.000-03:00" : "2026-10-02T10:00:00.000-03:00",
      date_closed: "2026-10-02T10:01:00.000-03:00", order_items: [{ quantity: 2, unit_price: 100, item: { id: "MLB100", variation_id: i, seller_sku: `SKU-${i}`, title: "Vestido de teste <img src=x onerror=alert(1)>" } }],
      payments: [{ transaction_amount_refunded: 100 }], buyer: { first_name: "PRIVATE_BUYER", id: 987 }, shipping: { receiver_address: "PRIVATE_ADDRESS" } };
    claims[claimId] = { id: claimId, resource: "order", resource_id: orderId, status: "closed", stage: "claim", type: "returns", date_created: "2026-10-03T10:00:00.000-03:00",
      last_updated: "2026-10-10T10:00:00.000-03:00", reason_id: "PDD1", players: [{ role: "respondent", type: "seller", user_id: seller, available_actions: [] }, { role: "complainant", user_id: 987, name: "PRIVATE_BUYER" }],
      related_entities: ["return"], resolution: { reason: "item_returned", date_created: "2026-10-10T10:00:00.000-03:00" }, message: "PRIVATE_MESSAGE" };
    returns[claimId] = { id: returnId, claim_id: claimId, status: "delivered", status_money: "refunded", refund_at: "shipped", date_created: "2026-10-03T10:00:00.000-03:00",
      date_closed: "2026-10-10T10:00:00.000-03:00", subtype: "return_partial", orders: [{ order_id: orderId, item_id: "MLB100", variation_id: i, return_quantity: "1.0", context_type: "partial" }],
      shipments: [{ shipment_id: shipmentId, status: "delivered", type: "return", destination: { name: "seller_address", shipping_address: { address_line: "PRIVATE_ADDRESS" } } }], related_entities: [], resources: [] };
    shipments[shipmentId] = { id: shipmentId, status: "delivered", status_history: { date_delivered: "2026-10-09T11:00:00.000-03:00" }, receiver_address: { address_line: "PRIVATE_ADDRESS" } };
  }
  returns["103"].subtype = "low_cost"; returns["103"].refund_at = "n/a"; returns["103"].shipments = [];
  returns["104"].shipments[0].destination.name = "warehouse";
  returns["104"].shipments.push({ shipment_id: "404", status: "pending", type: "return_from_triage", destination: { name: "seller_address" } });
  shipments["404"] = { id: "404", status: "pending", status_history: { date_delivered: null } };
  claims["105"].stage = "recontact";
  returns["106"].status = "cancelled"; returns["106"].status_money = "available"; returns["106"].shipments = [];
  claims["106"].resolution.reason = "return_canceled";
  return { orders, claims, returns, shipments, reviews };
}
export function mlData(fixture = mlFixture(), seller = "123") {
  const orders = Object.values(fixture.orders).map(row => mlOrder(row, seller));
  const bundles = Object.values(fixture.claims).map(raw => {
    const claim = mlClaim(raw, seller), returned = fixture.returns[claim.id] ? mlReturn(fixture.returns[claim.id], claim.id) : null;
    return { claim, returned, reason: "PDD1 — Tamanho não serviu", issues: [], reviews: fixture.reviews[returned?.id] ? mlReviews(fixture.reviews[returned.id]) : [],
      shipments: (returned?.shipments || []).map(ref => mlShipment(fixture.shipments[ref.id], ref)) };
  });
  return { data: { orders, cases: mlCases(bundles, orders, seller), stats: [] }, bundles };
}
