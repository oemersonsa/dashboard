import { describe, expect, it } from "vitest";
import { findTable } from "../../public/scripts/features/sales/sales-sheet.calc.js";
import { isShopeeSalesExport } from "../../public/scripts/features/sales/shopee-import.calc.js";
import { guessImportColumn } from "../../public/scripts/features/sales/sales-import.mapping.js";

const headers = [
  "Data", "Vendas (BRL)", "Vendas Sem os Descontos da Shopee", "Pedidos", "Vendas por Pedido",
  "Pedidos Cancelados", "Vendas Canceladas", "Pedidos Devolvidos / Reembolsados", "Vendas Devolvidas / Reembolsadas"
];
const shopee = { key: "sh", name: "Shopee" };

function guess(kind, platform = shopee, sheet = "Pedido Feito") {
  return guessImportColumn({ headers, platform, kind, sourceSheet: sheet });
}

describe("importação do painel de vendas da Shopee", () => {
  it("reconhece as colunas diárias das abas Pedido Feito e Produto Pago", () => {
    expect(isShopeeSalesExport(headers, "Pedido Feito")).toBe(true);
    expect(isShopeeSalesExport(headers, "Produto Pago")).toBe(true);
    expect(isShopeeSalesExport(headers, "Resumo")).toBe(true);
    const semShopee = headers.filter(header => !/shopee/i.test(header));
    expect(isShopeeSalesExport(semShopee, "Resumo")).toBe(false);
    expect(isShopeeSalesExport(["Data", "Vendas", "Pedidos"], "Pedido Feito")).toBe(false);
  });

  it("mapeia vendas, pedidos, devoluções e cancelamentos do painel", () => {
    expect(guess("sales")).toBe(1);
    expect(guess("orders")).toBe(3);
    expect(guess("returns")).toBe(8);
    expect(guess("cancelled")).toBe(6);
  });

  it("não mapeia o painel da Shopee para outra plataforma", () => {
    const other = { key: "ml", name: "Mercado Livre" };
    expect(guess("sales", other)).toBe(-1);
    expect(guess("returns", other)).toBe(-1);
  });

  it("funciona com mais de uma loja Shopee cadastrada", () => {
    const second = { key: "sh2", name: "Shopee 2" };
    expect(guess("sales", second, "Produto Pago")).toBe(1);
    expect(guess("orders", second, "Produto Pago")).toBe(3);
    expect(guess("returns", second, "Produto Pago")).toBe(8);
    expect(guess("cancelled", second, "Produto Pago")).toBe(6);
  });

  it("reconhece o painel no fluxo de planilhas, ignora o resumo e prefere Produto Pago", () => {
    const summary = ["01/11/2026-30/11/2026", "68.016,25", "65.599,96", "213", "319,33", "77", "26.781,39", "28", "9.456,35"];
    const daily = ["01/11/2026", "2.056,21", "2.022,50", "7", "293,74", "1", "391,02", "0", "0,00"];
    const sheet = [headers, summary, [], headers, daily];
    const result = findTable({ "Pedido Feito": sheet, "Produto Pago": sheet }, [{ key: "sh", name: "Shopee" }]);
    expect(result.name).toBe("Produto Pago");
    expect(result.marketplace).toBe("shopee");
    expect(result.platformKey).toBe("sh");
    expect(result.headerIndex).toBe(3);
    expect(result.headers).toEqual(headers);
    expect(result.matrix[result.headerIndex + 1]).toEqual(daily);
  });

  it("usa Pedido Feito quando é a única aba do arquivo", () => {
    const daily = ["01/11/2026", "2.056,21", "2.022,50", "7", "293,74", "1", "391,02", "0", "0,00"];
    const result = findTable({ "Pedido Feito": [headers, daily] }, [{ key: "sh", name: "Shopee" }]);
    expect(result.name).toBe("Pedido Feito");
    expect(result.marketplace).toBe("shopee");
  });
});
