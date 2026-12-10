import { describe, expect, it } from "vitest";
import { returnsDataFromOrders } from "../../public/scripts/features/orders/order-margins.returns.calc.js";

const order = (id, extra = {}) => ({
  id, day: "2026-10-03", status: "paid", statusText: "Entregue",
  refundedCents: 0, refundsKnown: true, items: [{ title: "Vestido", sku: "SKU-A", quantity: 2 }], ...extra
});

describe("devoluções criadas a partir da planilha de vendas", () => {
  it("cria pedidos e ocorrências para reembolsos e cancelamentos", () => {
    const data = returnsDataFromOrders([
      order("111"),
      order("222", { statusText: "Devolvido", refundedCents: 8000 }),
      order("333", { status: "cancelled", statusText: "Cancelada pelo comprador", refundedCents: 5000 })
    ], { fileName: "vendas.xlsx", sheet: "Vendas" });
    expect(data.orders).toHaveLength(3);
    expect(data.cases.map(row => row.orderId)).toEqual(["222", "333"]);
    expect(data.cases[0]).toMatchObject({
      id: "vendas-222", refundCents: 8000, refundAt: "", deliveredAt: "", amountAmbiguous: false,
      source: { file: "vendas.xlsx", sheet: "Vendas" }
    });
    expect(data.cases[0].note).toContain("não informa rastreamento");
    expect(data.cases[1]).toMatchObject({ id: "vendas-333", refundCents: 5000 });
    expect(data.orders[0]).toMatchObject({
      id: "111", soldAt: "2026-10-03", paidAt: "2026-10-03", status: "Entregue", returnedQuantity: null
    });
    expect(data.orders[0].items[0]).toMatchObject({ sku: "SKU-A", product: "Vestido", quantity: 2, row: 1 });
  });

  it("preserva a linha da planilha na origem", () => {
    const data = returnsDataFromOrders([order("777", { sourceRow: 12 })]);
    expect(data.orders[0].source.row).toBe(12);
    expect(data.cases).toEqual([]);
  });

  it("não presume reembolso quando a planilha não informa a coluna", () => {
    const data = returnsDataFromOrders([order("444", { statusText: "Devolvido", refundsKnown: false, refundedCents: 0 })]);
    expect(data.cases).toHaveLength(1);
    expect(data.cases[0].refundCents).toBeNull();
  });

  it("não trata célula de reembolso vazia como valor zero", () => {
    const data = returnsDataFromOrders([order("445", { statusText: "Devolvido", refundsKnown: true, refundedCents: 0 })]);
    expect(data.cases).toHaveLength(1);
    expect(data.cases[0].refundCents).toBeNull();
  });

  it("filtra pelo intervalo do mês importado", () => {
    const data = returnsDataFromOrders([order("555", { day: "2026-09-30" }), order("556")], { from: "2026-10-01", to: "2026-10-31" });
    expect(data.orders.map(row => row.id)).toEqual(["556"]);
  });

  it("ignora identificadores que o cadastro de pedidos não aceita", () => {
    const data = returnsDataFromOrders([order("pedido com espaço"), order("ok_123")]);
    expect(data.orders.map(row => row.id)).toEqual(["ok_123"]);
    expect(data.cases).toEqual([]);
  });
});
