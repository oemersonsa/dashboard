import { describe, expect, it } from "vitest";
import { isMercadoLivreOrdersExport, parseOrderMarginOrders, parseOrderMarginSheet } from "../../public/scripts/features/orders/order-margins.import.calc.js";

const headers = ["N.º de venda", "Data de venda", "Estado", "Unidades", "Receita por produtos (BRL)",
  "Preço unitário de venda do anúncio (BRL)", "Cancelamentos e reembolsos (BRL)", "Título do anúncio", "SKU", "Tarifa (BRL)", "Frete (BRL)"];
const date = "30 de setembro de 2026 22:55 hs.";

describe("importação de pedidos e margens", () => {
  it("reconhece a exportação de vendas do Mercado Livre", () => {
    expect(isMercadoLivreOrdersExport(headers)).toBe(true);
    expect(isMercadoLivreOrdersExport(["Data", "Total"])).toBe(false);
  });

  it("agrupa itens por pedido e traz venda, tarifa e frete da planilha", () => {
    const result = parseOrderMarginOrders(headers, [
      ["111", date, "Entregue", 2, 100, 50, "", "Vestido", "SKU-A", 10, 5],
      ["111", date, "Entregue", 1, 50, 50, "", "Blusa", "SKU-B", 5, 0],
      ["222", date, "Cancelada pelo comprador", 1, 80, 80, -80, "Calça", "SKU-C", "", ""]
    ], 2);
    expect(result.orders).toHaveLength(2);
    const first = result.orders.find(order => order.id === "111");
    expect(first).toMatchObject({ status: "paid", grossCents: 15000, saleFeeCents: 1500, shippingCents: 500, refundedCents: 0, day: "2026-09-30", sourceRow: 2 });
    expect(first.items).toEqual([{ title: "Vestido", sku: "SKU-A", quantity: 2 }, { title: "Blusa", sku: "SKU-B", quantity: 1 }]);
    const cancelled = result.orders.find(order => order.id === "222");
    expect(cancelled).toMatchObject({ status: "cancelled", grossCents: 8000, refundedCents: 8000, refundsKnown: true });
  });

  it("calcula a receita por preço × unidades quando a receita não vem preenchida", () => {
    const result = parseOrderMarginOrders(headers, [["333", date, "Entregue", 3, "", 25.5, "", "Peça", "SKU-D", "", ""]], 2);
    expect(result.orders[0].grossCents).toBe(7650);
    expect(result.estimatedSales).toBe(1);
  });

  it("não soma o resumo do pacote em dobro e rateia o reembolso entre os itens", () => {
    const result = parseOrderMarginOrders(headers, [
      ["pkg", date, "Pacote de 2 produtos", "", 200, "", -150, "", "", "", ""],
      ["111", date, "Devolução finalizada", 1, 100, 100, "", "Vestido", "SKU-A", "", ""],
      ["222", date, "Devolução finalizada", 1, 100, 100, "", "Blusa", "SKU-B", "", ""]
    ], 2);
    const gross = result.orders.reduce((sum, order) => sum + order.grossCents, 0);
    const refund = result.orders.reduce((sum, order) => sum + order.refundedCents, 0);
    expect(gross).toBe(20000);
    expect(refund).toBe(15000);
    expect(result.packageRows).toBe(1);
  });

  it("rejeita um arquivo sem as colunas necessárias", () => {
    expect(() => parseOrderMarginSheet([{ name: "Planilha1", rows: [["Data", "Total"], ["30/09/2026", 10]] }]))
      .toThrow("exportação de vendas do Mercado Livre");
  });
});
