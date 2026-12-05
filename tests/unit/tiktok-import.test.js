import { describe, expect, it } from "vitest";
import { findTable } from "../../public/scripts/features/sales/sales-sheet.calc.js";
import { groupTikTokOrders, isTikTokExport, parseTikTokDate } from "../../public/scripts/features/sales/tiktok-import.calc.js";

const headers = [
  "Order ID", "Package ID", "Order Status", "Order Substatus", "Cancelation/Return Type",
  "Quantity", "Sku Quantity of return", "SKU Unit Original Price", "SKU Subtotal Before Discount",
  "SKU Platform Discount", "SKU Seller Discount", "SKU Subtotal After Discount", "Order Amount",
  "Order Refund Amount", "Created Time", "Paid Time", "Cancelled Time"
];

function row(overrides = {}) {
  const values = {
    "Order ID": "1", "Order Status": "Enviado", "Quantity": "1", "Sku Quantity of return": "0",
    "SKU Unit Original Price": "BRL 100,00", "SKU Subtotal Before Discount": "BRL 100,00",
    "SKU Subtotal After Discount": "BRL 100,00", "Order Amount": "BRL 100,00",
    "Created Time": "11/28/2026 2:09:26 PM", ...overrides
  };
  return headers.map(header => values[header] ?? "");
}

describe("importação TikTok", () => {
  it("reconhece as colunas da exportação OrderSKUList", () => {
    expect(isTikTokExport(headers)).toBe(true);
    expect(isTikTokExport(["Data", "Vendas", "Pedidos"])).toBe(false);
  });

  it("interpreta as datas no formato americano usado pela TikTok", () => {
    expect(parseTikTokDate("11/28/2026 2:09:26 PM")).toEqual({ day: 28, month: 11, year: 2026 });
    expect(parseTikTokDate("2026-11-28 14:09:26")).toEqual({ day: 28, month: 11, year: 2026 });
    expect(parseTikTokDate("31/02/2026 10:00:00")).toBeNull();
  });

  it("consolida vendas e cancelamentos por dia, contando cada pedido uma vez", () => {
    const result = groupTikTokOrders(headers, [
      row({ "Order ID": "101", "Created Time": "11/28/2026 2:09:26 PM" }),
      row({ "Order ID": "102", "Order Status": "Cancelado", "Cancelation/Return Type": "Cancel", "Sku Quantity of return": "1", "SKU Subtotal After Discount": "BRL 50,00", "Order Amount": "BRL 50,00", "Order Refund Amount": "BRL 50,00" }),
      row({ "Order ID": "103", "Created Time": "11/27/2026 9:00:00 AM", "SKU Subtotal After Discount": "BRL 30,00", "Order Amount": "BRL 30,00" })
    ]);
    expect(result.rows).toEqual([
      ["2026-11-27", 30, 1, 0, 0],
      ["2026-11-28", 150, 2, 0, 50]
    ]);
    expect(result.cancelledOrders).toBe(1);
    expect(result.missingRefunds).toBe(0);
  });

  it("soma os itens de um pedido com vários SKUs sem duplicar o reembolso", () => {
    const result = groupTikTokOrders(headers, [
      row({ "Order Status": "Devolvido", "Cancelation/Return Type": "Return", "Sku Quantity of return": "1", "SKU Subtotal After Discount": "BRL 100,00", "Order Amount": "BRL 150,00", "Order Refund Amount": "BRL 80,00" }),
      row({ "Order Status": "Devolvido", "Cancelation/Return Type": "Return", "Sku Quantity of return": "1", "SKU Subtotal After Discount": "BRL 50,00", "Order Amount": "BRL 150,00", "Order Refund Amount": "BRL 80,00" })
    ]);
    expect(result.rows).toEqual([["2026-11-28", 150, 1, 80, 0]]);
    expect(result.multiSkuOrders).toBe(1);
    expect(result.returnedOrders).toBe(1);
    expect(result.missingRefunds).toBe(0);
  });

  it("não estima reembolsos ausentes e sinaliza a pendência", () => {
    const result = groupTikTokOrders(headers, [
      row({ "Order Status": "Cancelado", "Cancelation/Return Type": "Cancel", "Sku Quantity of return": "1", "Order Refund Amount": "" })
    ]);
    expect(result.rows).toEqual([["2026-11-28", 100, 1, 0, 0]]);
    expect(result.missingRefunds).toBe(1);
  });

  it("ignora a linha de descrição e rejeita datas inválidas com a linha original", () => {
    const description = headers.map(header => `Descrição de ${header}`);
    expect(groupTikTokOrders(headers, [description, row()]).rows).toEqual([["2026-11-28", 100, 1, 0, 0]]);
    expect(() => groupTikTokOrders(headers, [row({ "Created Time": "31/02/2026 10:00:00" })])).toThrow("Linha 3");
  });

  it("reconhece a TikTok no fluxo de planilhas e agrupa os lançamentos", () => {
    const matrix = [headers, headers.map(header => `Descrição de ${header}`), row()];
    const result = findTable({ OrderSKUList: matrix }, [{ key: "tk", name: "TikTok" }]);
    expect(result.marketplace).toBe("tiktok");
    expect(result.platformKey).toBe("tk");
    expect(result.matrix).toEqual([
      ["Data", "TikTok vendas brutas", "TikTok pedidos", "TikTok devoluções", "TikTok cancelamentos"],
      ["2026-11-28", 100, 1, 0, 0]
    ]);
    expect(() => findTable({ OrderSKUList: matrix }, [])).toThrow("Cadastre uma plataforma TikTok");
  });
});
