import { describe, expect, it } from "vitest";
import { findTable } from "../../public/scripts/features/sales/sales-sheet.calc.js";
import { groupNuvemshopOrders, isNuvemshopExport, parseNuvemshopDate } from "../../public/scripts/features/sales/nuvemshop-import.calc.js";

const headers = [
  "Número do Pedido", "Data", "Status do Pedido", "Status do Pagamento", "Status do Envio",
  "Valor do Produto", "Quantidade Comprada", "Subtotal", "Desconto", "Total", "Estorno",
  "Data de estorno", "Data e hora do cancelamento"
];

const realRows = [
  ["216", "19/11/2026 16:44:51", "Arquivado", "Confirmado", "Enviado", "399.9", "1", "399.9", "0.00", "416.46", "", "", ""],
  ["215", "19/11/2026 01:03:43", "Arquivado", "Confirmado", "Enviado", "359.99", "1", "359.99", "0.00", "395.95", "", "", ""],
  ["214", "12/11/2026 12:46:17", "Arquivado", "Confirmado", "Enviado", "599.99", "1", "599.99", "0.00", "614.89", "", "", ""],
  ["213", "08/11/2026 18:07:16", "Arquivado", "Confirmado", "Entregue", "398.9", "1", "398.9", "19.95", "393.2", "", "", ""],
  ["212", "07/11/2026 21:56:30", "Cancelado", "Vencido", "Não está embalado", "339.9", "1", "339.9", "17.00", "333.85", "", "", "07/11/2026 23:01:58"],
  ["211", "05/11/2026 08:31:30", "Arquivado", "Confirmado", "Entregue", "52.62", "1", "52.62", "0.00", "74.47", "", "", ""]
];

describe("importação da Nuvemshop", () => {
  it("reconhece a exportação CSV e interpreta as datas com hora", () => {
    expect(isNuvemshopExport(headers)).toBe(true);
    expect(isNuvemshopExport(["Shein-SKU", "Número do pedido", "Preço do produto"])).toBe(false);
    expect(isNuvemshopExport(["Data", "Vendas", "Pedidos"])).toBe(false);
    expect(parseNuvemshopDate("19/11/2026 16:44:51")).toEqual({ day: 19, month: 11, year: 2026 });
    expect(parseNuvemshopDate("2026-11-19T16:44:51")).toEqual({ day: 19, month: 11, year: 2026 });
    expect(parseNuvemshopDate("30/02/2026")).toBeNull();
  });

  it("soma os itens sem frete, desconta o pedido e não estima reembolso ausente", () => {
    const result = groupNuvemshopOrders(headers, realRows);
    expect(result.rows).toEqual([
      ["2026-11-05", 52.62, 1, 0, 0],
      ["2026-11-07", 322.9, 1, 0, 0],
      ["2026-11-08", 378.95, 1, 0, 0],
      ["2026-11-12", 599.99, 1, 0, 0],
      ["2026-11-19", 759.89, 2, 0, 0]
    ]);
    expect(result.cancelledOrders).toBe(1);
    expect(result.returnedOrders).toBe(0);
    expect(result.missingRefunds).toBe(1);
  });

  it("usa o estorno para cancelamentos e devoluções sem duplicar pedidos com vários itens", () => {
    const rows = [
      ["A1", "07/11/2026 10:00:00", "Cancelado", "Confirmado", "Não está embalado", "100", "1", "100", "0.00", "100", "80", "08/11/2026", "07/11/2026 11:00:00"],
      ["B1", "10/11/2026 10:00:00", "Arquivado", "Confirmado", "Devolvido", "200", "1", "200", "0.00", "200", "150", "20/11/2026", ""],
      ["C1", "12/11/2026 10:00:00", "Arquivado", "Confirmado", "Devolvido", "10", "1", "30", "5.00", "25", "50", "13/11/2026", ""],
      ["C1", "12/11/2026 10:00:00", "Arquivado", "Confirmado", "Devolvido", "20", "1", "30", "5.00", "25", "50", "13/11/2026", ""],
      ["D1", "15/11/2026 10:00:00", "Cancelado", "Vencido", "Não está embalado", "90", "1", "90", "0.00", "90", "", "", "15/11/2026 12:00:00"]
    ];
    const result = groupNuvemshopOrders(headers, rows);
    expect(result.rows).toEqual([
      ["2026-11-07", 100, 1, 0, 80],
      ["2026-11-10", 200, 1, 150, 0],
      ["2026-11-12", 25, 1, 50, 0],
      ["2026-11-15", 90, 1, 0, 0]
    ]);
    expect(result.multiItemOrders).toBe(1);
    expect(result.cancelledOrders).toBe(2);
    expect(result.returnedOrders).toBe(2);
    expect(result.missingRefunds).toBe(1);
  });

  it("reconhece a exportação no fluxo de planilhas e prepara as colunas", () => {
    const result = findTable({ Nuvemshop: [headers, ...realRows] }, [{ key: "nv", name: "Nuvem Shop" }]);
    expect(result.marketplace).toBe("nuvemshop");
    expect(result.platformKey).toBe("nv");
    expect(result.headers).toEqual(["Data", "Nuvem Shop vendas brutas", "Nuvem Shop pedidos", "Nuvem Shop devoluções", "Nuvem Shop cancelamentos"]);
    expect(result.details.rows).toHaveLength(5);
    expect(result.details.cancelledOrders).toBe(1);
  });
});
