import { describe, expect, it } from "vitest";
import { parseMarketplaceOrderSheet, detectOrderSheetMarketplace } from "../../public/scripts/features/orders/order-margins.adapters.calc.js";

const sheet = rows => [{ name: "Planilha1", rows }];

describe("adaptadores de pedidos por marketplace", () => {
  it("Shein: agrupa itens por pedido com SKU, tarifa e frete da planilha", () => {
    const headers = ["Numero do Pedido", "Data e Hora de Criacao do Pedido", "Preco do Produto",
      "Numero de Artigos Vendidos", "Status do Pedido", "Status do Produto", "SHEIN-SKU", "Tarifa (BRL)", "Frete (BRL)"];
    const date = "03 de outubro de 2026 10:15";
    const result = parseMarketplaceOrderSheet("shein", sheet([
      headers,
      ["1001", date, 50, 2, "Entregue", "Entregue", "SK1", 8, 4],
      ["1001", date, 20, 1, "Entregue", "Entregue", "SK2", 2, 1],
      ["1002", date, 30, 1, "Cancelado", "Cancelado", "SK3", "", ""]
    ]));
    expect(result.orders).toHaveLength(2);
    expect(result.orders.find(order => order.id === "1001")).toMatchObject({
      status: "paid", grossCents: 12000, saleFeeCents: 1000, shippingCents: 500, day: "2026-10-03", taxCents: null
    });
    expect(result.orders.find(order => order.id === "1001").items).toEqual([
      { title: "SK1", sku: "SK1", quantity: 2 },
      { title: "SK2", sku: "SK2", quantity: 1 }
    ]);
    expect(result.orders.find(order => order.id === "1002")).toMatchObject({ status: "cancelled", grossCents: 3000, refundedCents: 0 });
  });

  it("TikTok: soma SKUs do pedido e captura frete e impostos por pedido", () => {
    const headers = ["Order ID", "Order Status", "Quantity", "Seller SKU", "Product Name",
      "SKU Subtotal After Discount", "Order Amount", "Order Refund Amount", "Shipping Fee After Discount", "Taxes", "Created Time"];
    const result = parseMarketplaceOrderSheet("tiktok", sheet([
      headers,
      ["123456", "Completed", 2, "TT1", "Camiseta", "BRL 100,00", "BRL 159,90", "BRL 0,00", "BRL 9,90", "BRL 5,00", "10/03/2026 2:09:26 PM"],
      ["123456", "Completed", 1, "TT2", "Bone", "BRL 50,00", "BRL 159,90", "BRL 0,00", "BRL 9,90", "BRL 5,00", "10/03/2026 2:09:26 PM"],
      ["999999", "Cancelled", 1, "TT3", "Meia", "BRL 20,00", "BRL 20,00", "BRL 20,00", "", "", "10/04/2026 2:09:26 PM"]
    ]));
    expect(result.orders).toHaveLength(2);
    const first = result.orders.find(order => order.id === "123456");
    expect(first).toMatchObject({
      status: "paid", grossCents: 15000, shippingCents: 990, taxCents: 500, refundedCents: 0, day: "2026-10-03"
    });
    expect(first.items).toEqual([
      { title: "Camiseta", sku: "TT1", quantity: 2 },
      { title: "Bone", sku: "TT2", quantity: 1 }
    ]);
    expect(result.orders.find(order => order.id === "999999")).toMatchObject({ status: "cancelled", refundedCents: 2000 });
  });

  it("Nuvemshop: usa produto menos desconto e deriva o frete do Total", () => {
    const headers = ["Numero do Pedido", "Data", "Status do Pedido", "Status do Pagamento", "Status do Envio",
      "Valor do Produto", "Quantidade Comprada", "Subtotal", "Desconto", "Total", "Estorno", "Produto", "SKU"];
    const result = parseMarketplaceOrderSheet("nuvemshop", sheet([
      headers,
      ["77", "03/10/2026 10:00:00", "Pago", "Pago", "Enviado", 100, 2, 200, 10, 210, 0, "Vestido", "NV1"],
      ["78", "03/10/2026 11:00:00", "Cancelado", "Cancelado", "Não enviado", 50, 1, 50, 0, 50, 50, "Blusa", "NV2"]
    ]));
    expect(result.orders).toHaveLength(2);
    const first = result.orders.find(order => order.id === "77");
    expect(first).toMatchObject({ status: "paid", grossCents: 19000, shippingCents: 2000, refundedCents: 0 });
    expect(first.items).toEqual([{ title: "Vestido", sku: "NV1", quantity: 2 }]);
    expect(result.orders.find(order => order.id === "78")).toMatchObject({ status: "cancelled", refundsKnown: true, refundedCents: 5000 });
  });

  it("Magalu: pedido a partir dos pacotes, com frete somado", () => {
    const headers = ["Data do Pacote", "Numero do Pedido", "Numero do Pacote", "Status Pacote",
      "Valor Total dos Produtos do Pacote", "Desconto Totais do Pacote", "Frete Total do Pacote",
      "Valor Total do Pacote", "Quantidade de Itens do Pacote"];
    const result = parseMarketplaceOrderSheet("magalu", sheet([
      headers,
      ["03/10/2026 10:00:00", "900", "1", "Entregue", 330, 30, 16.90, 316.90, 3],
      ["04/10/2026 10:00:00", "900", "2", "Entregue", 100, 0, 10, 110, 1],
      ["05/10/2026 10:00:00", "901", "1", "Cancelado", 80, 0, 5, 85, 1]
    ]));
    expect(result.orders).toHaveLength(2);
    const first = result.orders.find(order => order.id === "900");
    expect(first).toMatchObject({ status: "paid", grossCents: 40000, shippingCents: 2690, day: "2026-10-03" });
    expect(first.items).toEqual([{ title: "Pacote Magalu", sku: "", quantity: 4 }]);
    expect(result.orders.find(order => order.id === "901")).toMatchObject({ status: "cancelled", refundedCents: 8000 });
  });

  it("Shopee: relatório de pedidos/renda agrupa itens com comissão, frete e desconto do vendedor", () => {
    const headers = ["ID do pedido", "Status do pedido", "Data do pedido", "Nome do produto", "Variação do produto",
      "SKU de referência", "Quantidade", "Subtotal do produto", "Desconto do vendedor", "Taxa de comissão",
      "Taxa de serviço", "Custo de envio", "Taxa de envio subsidiada pela Shopee", "Valor do reembolso"];
    const result = parseMarketplaceOrderSheet("shopee", sheet([
      headers,
      ["24001", "Concluído", "03/11/2026 10:00", "Vestido A", "Azul M", "SKU-AZ-M", 1, 300, 20, 60, 10, 15, 5, 0],
      ["24001", "Concluído", "03/11/2026 10:00", "Vestido B", "Preto P", "SKU-PT-P", 1, 100, 0, 20, 10, 0, 0, 0],
      ["24002", "Cancelado", "03/11/2026 11:00", "Vestido C", "", "SKU-C", 1, 50, 0, "", "", "", "", 50]
    ]));
    expect(result.orders).toHaveLength(2);
    const first = result.orders.find(order => order.id === "24001");
    // Bruto cheio (subtotal + desconto do vendedor); o motor abate o
    // desconto uma única vez na receita líquida.
    expect(first).toMatchObject({ status: "paid", grossCents: 42000, sellerDiscountCents: 2000,
      saleFeeCents: 10000, shippingCents: 1500, marketplaceCreditCents: 500, day: "2026-11-03" });
    expect(first.items).toEqual([
      { title: "Vestido A", sku: "SKU-AZ-M", quantity: 1 },
      { title: "Vestido B", sku: "SKU-PT-P", quantity: 1 }
    ]);
    expect(result.orders.find(order => order.id === "24002")).toMatchObject({ status: "cancelled", refundedCents: 5000, refundsKnown: true });
    expect(detectOrderSheetMarketplace(sheet([headers, ["1", "Concluído", "03/11/2026", "X", "", "S", 1, 10, 0, 0, 0, 0, 0, 0]]))).toBe("shopee");
  });

  it("Shopee: estatísticas agregadas da loja são reconhecidas e recusadas com explicação", () => {
    expect(() => parseMarketplaceOrderSheet("shopee", sheet([["Data", "Vendas (BRL)"], ["01/10/2026", 100]])))
      .toThrow(/Shopee/);
    const stats = sheet([
      ["Data", "Vendas (BRL)", "Pedidos", "Vendas Canceladas", "Vendas Devolvidas / Reembolsadas"],
      ["01/11/2026-30/11/2026", "68.016,25", "213", "26.781,39", "11.719,83"]
    ]);
    expect(detectOrderSheetMarketplace(stats)).toBe("shopee");
    expect(() => parseMarketplaceOrderSheet("shopee", stats)).toThrow(/estatísticas da loja/);
  });

  it("detecta o marketplace da exportação por pedido", () => {
    const tiktok = sheet([
      ["Order ID", "Order Status", "SKU Subtotal After Discount", "Order Refund Amount", "Created Time"],
      ["1", "Completed", "BRL 10,00", "BRL 0,00", "10/03/2026 2:09:26 PM"]
    ]);
    expect(detectOrderSheetMarketplace(tiktok)).toBe("tiktok");
    expect(detectOrderSheetMarketplace(sheet([["Data", "Total"], ["01/10/2026", 1]]))).toBeNull();
  });
});
