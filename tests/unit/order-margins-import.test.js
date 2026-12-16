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

  it("lê o formato real do ML: tarifa/frete negativos, tarifa com impostos, bônus e pacote rateado", () => {
    // Cabeçalhos e sinais do relatório "Vendas BR" real (16/12/2026).
    const realHeaders = ["N.º de venda", "Data de venda", "Estado", "Unidades", "Receita por produtos (BRL)",
      "Receita por acréscimo no preço (pago pelo comprador)", "Taxa de parcelamento equivalente ao acréscimo",
      "Tarifa de venda e impostos (BRL)", "Receita por envio (BRL)", "Tarifas de envio (BRL)",
      "Custo de envio com base nas medidas e peso declarados", "Custo por diferenças nas medidas e no peso do pacote",
      "Descontos e bônus", "Cancelamentos e reembolsos (BRL)", "Total (BRL)", "Pacote de diversos produtos",
      "Venda por publicidade", "SKU", "# de anúncio", "Título do anúncio", "Variação",
      "Preço unitário de venda do anúncio (BRL)"];
    const row = (overrides) => {
      const base = realHeaders.map(() => "");
      const set = (name, value) => { base[realHeaders.indexOf(name)] = value; };
      for (const [name, value] of Object.entries(overrides)) set(name, value);
      return base;
    };
    const result = parseOrderMarginOrders(realHeaders, [
      // Venda entregue comum + bônus de R$ 0,45 (coluna assinada positiva).
      row({ "N.º de venda": "2001", "Data de venda": date, "Estado": "Entregue", "Unidades": 1,
        "Receita por produtos (BRL)": 290.03, "Tarifa de venda e impostos (BRL)": -34.8,
        "Tarifas de envio (BRL)": -24.45, "Descontos e bônus": 0.45, "Total (BRL)": 231.23,
        "Pacote de diversos produtos": "Sim", "SKU": "VC-AZM-M", "# de anúncio": "MLB1",
        "Título do anúncio": "Vestido Longo", "Preço unitário de venda do anúncio (BRL)": 290.03 }),
      // Acrescimo do comprador e taxa de parcelamento se anulam; ambos entram
      // (receita e tarifa), sem efeito líquido.
      row({ "N.º de venda": "2002", "Data de venda": "29 de setembro de 2026 21:00 hs.", "Estado": "Entregue", "Unidades": 1,
        "Receita por produtos (BRL)": 100, "Receita por acréscimo no preço (pago pelo comprador)": 10,
        "Taxa de parcelamento equivalente ao acréscimo": -10, "Tarifa de venda e impostos (BRL)": -15,
        "Tarifas de envio (BRL)": -5, "Total (BRL)": 90,
        "Pacote de diversos produtos": "Não", "SKU": "VC-ROY-P", "Título do anúncio": "Vestido Royal",
        "Preço unitário de venda do anúncio (BRL)": 100 }),
      // Resumo de pacote no mesmo horário dos itens, sem receita/tarifa/frete.
      row({ "N.º de venda": "PKG", "Data de venda": "28 de setembro de 2026 10:00 hs.", "Estado": "Pacote de 2 produtos",
        "Receita por produtos (BRL)": 340.94, "Tarifa de venda e impostos (BRL)": -44.47,
        "Tarifas de envio (BRL)": -32.6, "Total (BRL)": 264.32 }),
      row({ "N.º de venda": "2003", "Data de venda": "28 de setembro de 2026 10:00 hs.", "Estado": "Entregue", "Unidades": 1,
        "Pacote de diversos produtos": "Sim", "SKU": "A-1", "Título do anúncio": "Item A",
        "Preço unitário de venda do anúncio (BRL)": 170.47 }),
      row({ "N.º de venda": "2004", "Data de venda": "28 de setembro de 2026 10:00 hs.", "Estado": "Entregue", "Unidades": 1,
        "Pacote de diversos produtos": "Sim", "SKU": "B-1", "Título do anúncio": "Item B",
        "Preço unitário de venda do anúncio (BRL)": 170.47 }),
      // Devolução em andamento: estado financeiro aguardando apuração.
      row({ "N.º de venda": "2005", "Data de venda": "27 de setembro de 2026 09:00 hs.", "Estado": "Devolução a caminho", "Unidades": 1,
        "Receita por produtos (BRL)": 50, "Tarifa de venda e impostos (BRL)": -7.5,
        "Tarifas de envio (BRL)": -5, "Pacote de diversos produtos": "Não", "SKU": "C-1",
        "Título do anúncio": "Item C", "Preço unitário de venda do anúncio (BRL)": 50 })
    ], 7);
    const byId = id => result.orders.find(order => order.id === id);
    expect(byId("2001")).toMatchObject({ grossCents: 29003, saleFeeCents: 3480, shippingCents: 2445,
      taxIncludedInFee: true, taxCents: null, marketplaceCreditCents: 45, marketplaceTotalCents: 23123, returnState: "none" });
    expect(byId("2001").items[0]).toMatchObject({ sku: "VC-AZM-M", listingId: "MLB1" });
    expect(byId("2002")).toMatchObject({ grossCents: 11000, saleFeeCents: 2500, shippingCents: 500, taxIncludedInFee: true });
    expect(byId("PKG")).toBeUndefined();
    expect(byId("2003").grossCents + byId("2004").grossCents).toBe(34094);
    expect(byId("2003").saleFeeCents + byId("2004").saleFeeCents).toBe(4447);
    expect(byId("2003").shippingCents + byId("2004").shippingCents).toBe(3260);
    expect(byId("2003").taxIncludedInFee).toBe(true);
    expect(byId("2005").returnState).toBe("in_progress");
    expect(result.packageRows).toBe(1);
  });

  it("rejeita um arquivo sem as colunas necessárias", () => {
    expect(() => parseOrderMarginSheet([{ name: "Planilha1", rows: [["Data", "Total"], ["30/09/2026", 10]] }]))
      .toThrow("exportação de vendas do Mercado Livre");
  });
});
