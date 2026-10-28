import { describe, it, expect } from "vitest";
import { mlId, mlDate, mlOrder, mlClaim, mlReturn, mlShipment, mlReviews, mlCases, mlReceipt, normalizeMlApi } from "../../public/scripts/features/returns-analysis/returns-analysis-ml.calc.mjs";
import { normalizeData, analyzeReturns, classifyCase } from "../../public/scripts/features/returns-analysis/returns-analysis.calc.mjs";
import { mlFixture, mlData } from "../fixtures/returns-analysis-ml.js";

describe("devoluções Mercado Livre — evidências operacionais", () => {
  it("classifica por retorno, dinheiro, encerramento, recebimento e contestação", () => {
    const { data } = mlData(); const result = analyzeReturns(normalizeData(data), { from: "2026-10-01", to: "2026-10-31" });
    expect(result.groups.completed).toMatchObject({ cases: 2, units: 2, orders: 2, refundCents: null, missingAmounts: 2 });
    expect(result.groups.refundOnly.cases).toBe(1); expect(result.groups.returnedPending.cases).toBe(1);
    expect(result.groups.review.cases).toBe(1); expect(result.groups.cancelled.cases).toBe(1);
    expect(result.reconciliation.api).toMatchObject({ orders: 5, salesCents: 100000, refundedCents: 50000 });
    expect(result.records.find(row => row.orderId === "1001").soldAt).toContain("2026-09-30");
    expect(result.records[0].date).toBe("2026-10-10T10:00:00");
  });
  it("não transforma refund_at=shipped nem last_updated em prova de recebimento", () => {
    const row = mlData().data.cases[0];
    for (const change of [api => { api.closedAt = ""; }, api => { api.moneyStatus = "retained"; }, api => { api.shipments[0].deliveredAt = ""; }, api => { api.returnStatus = "shipped"; }, api => { api.claims[0].status = "opened"; }, api => { api.claims[0].reviewPending = true; }]) {
      const candidate = structuredClone(row); change(candidate.api); expect(classifyCase(candidate)).not.toBe("completed");
    }
    expect(row.refundAt).toBe(""); expect(row.refundCents).toBeNull(); expect(row.api.orderRefundCents).toBe(10000);
  });
  it("separa entrega no depósito, segunda perna e restock final confirmado", () => {
    const row = mlData().data.cases.find(row => row.orderId === "1004");
    expect(mlReceipt(row.api).received).toBe(false); expect(classifyCase(row)).toBe("returnedPending");
    row.api.shipments.pop(); row.api.reviewRequired = true;
    expect(classifyCase(row)).not.toBe("completed");
    row.api.reviews = [{ stage: "closed", status: "success", sellerStatus: "", condition: "saleable", destination: "meli", missingQuantity: 0 }];
    expect(classifyCase(row)).toBe("completed");
    for (const status of ["claimed", "failed", "pending"]) {
      row.api.reviews[0].sellerStatus = status; expect(classifyCase(row)).not.toBe("completed");
    }
    row.api.reviews[0].sellerStatus = ""; row.api.reviews[0].missingQuantity = 1; expect(classifyCase(row)).toBe("review");
  });
  it("mantém quantidade parcial exata e não atribui todos os itens do pedido", () => {
    const fixture = mlFixture(); fixture.orders["1001"].order_items.push({ quantity: 3, unit_price: 50, item: { id: "MLB999", variation_id: 99, title: "Outro produto", seller_sku: "OUTRO" } });
    const row = mlData(fixture).data.cases[0]; expect(row.items).toHaveLength(1); expect(row.items[0].quantity).toBe(1);
    fixture.returns["101"].orders[0].return_quantity = "5.0";
    expect(classifyCase(mlData(fixture).data.cases[0])).toBe("review");
    fixture.returns["101"].orders[0].return_quantity = "0.5";
    expect(classifyCase(mlData(fixture).data.cases[0])).toBe("review");
    fixture.returns["101"].orders[0].return_quantity = "1.0"; fixture.returns["101"].orders[0].variation_id = 99;
    expect(classifyCase(mlData(fixture).data.cases[0])).toBe("review");
  });
  it("deduplica uma devolução/pedido com várias reclamações e preserva reabertura", () => {
    const { data, bundles } = mlData(); const alias = structuredClone(bundles[0]); alias.claim.id = "999";
    let cases = mlCases([...bundles, alias], data.orders, "123"); expect(cases).toHaveLength(6); expect(cases[0].api.claims).toHaveLength(2);
    alias.claim.status = "opened"; alias.claim.stage = "dispute";
    cases = mlCases([...bundles, alias], data.orders, "123"); expect(classifyCase(cases[0])).toBe("review");
    alias.claim.status = "closed"; alias.returned.moneyStatus = "retained";
    expect(classifyCase(mlCases([...bundles, alias], data.orders, "123")[0])).toBe("review");
  });
  it("não presume apenas reembolso porque a reclamação fechou ou não tem retorno", () => {
    const fixture = mlFixture(); fixture.claims["101"].hasReturn = false; fixture.claims["101"].type = "mediations"; fixture.claims["101"].related_entities = []; fixture.claims["101"].resolution.reason = "payment_refunded"; delete fixture.returns["101"];
    expect(classifyCase(mlData(fixture).data.cases[0])).toBe("review");
    const row = mlData().data.cases[0]; row.api.issues.push("reviews:ml_permission_denied"); expect(classifyCase(row)).toBe("review");
    row.api.issues = []; row.api.claims[0].status = "unexpected"; expect(classifyCase(row)).toBe("review");
  });
  it("normaliza somente campos permitidos e preserva evidências no backup", () => {
    const fixture = mlFixture(), { data } = mlData(fixture); data.cases[0].api.buyer = "PRIVATE_BUYER";
    const normalized = normalizeData(data); expect(JSON.stringify(normalized)).not.toContain("PRIVATE_");
    expect(normalizeData(normalized)).toEqual(normalized); expect(normalized.cases[0].source.kind).toBe("api");
    expect(normalized.orders[0].items[0].variationId).toBe("1");
    expect(mlOrder({ ...fixture.orders["1001"], currency_id: "USD" }, "123").api.refundedCents).toBeNull();
    expect(() => normalizeMlApi({ provider: "unknown" })).toThrow();
    expect(() => normalizeMlApi({ ...data.cases[0].api, issues: Array(201).fill("a") })).toThrow();
    expect(() => normalizeMlApi({ ...data.orders[0].api, refundedCents: -1 }, true)).toThrow();
  });
  it("valida IDs sem perda de dígitos, propriedade dos recursos e datas com fuso", () => {
    const fixture = mlFixture(); expect(mlId("2000009229357366")).toBe("2000009229357366");
    expect(() => mlId(999999999999999999)).toThrow(); expect(() => mlId("../1")).toThrow();
    expect(mlDate("2026-10-01T01:00:00.000Z")).toBe("2026-09-30T22:00:00"); expect(mlDate(null)).toBe(""); expect(() => mlDate("2026-10-01")).toThrow();
    expect(() => mlOrder(fixture.orders["1001"], "456")).toThrow(); expect(() => mlClaim(fixture.claims["101"], "456")).toThrow();
    expect(() => mlReturn(fixture.returns["101"], "999")).toThrow(); expect(() => mlShipment(fixture.shipments["301"], { id: "999" })).toThrow();
    expect(() => mlReviews({})).toThrow();
    expect(mlReviews({ reviews: [{ resource: "order", resource_id: "1001", resource_reviews: [{ stage: "closed", seller_status: "success", missing_quantity: 0 }] }] })[0]).toMatchObject({ stage: "closed", sellerStatus: "success" });
  });
});
