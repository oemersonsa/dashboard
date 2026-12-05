import { describe, expect, it } from "vitest";
import { guessImportColumn } from "../../public/scripts/features/sales/sales-import.mapping.js";

const headers = ["Data", "Mercado Livre vendas brutas", "Mercado Livre pedidos", "Mercado Livre devoluções", "Mercado Livre cancelamentos"];
const platform = { key: "ml", name: "Mercado Livre" };

function guess(kind, overrides = {}) {
  return guessImportColumn({ headers, platform, kind, sourceMarketplace: "mercado livre", sourcePlatformKey: "ml", ...overrides });
}

describe("mapeamento automático da importação", () => {
  it("seleciona vendas, pedidos, devoluções e cancelamentos do Mercado Livre", () => {
    expect(guess("sales")).toBe(1);
    expect(guess("orders")).toBe(2);
    expect(guess("returns")).toBe(3);
    expect(guess("cancelled")).toBe(4);
  });

  it("não mapeia as colunas de outra plataforma na mesma exportação", () => {
    const other = { key: "outra", name: "Outra Loja" };
    expect(guessImportColumn({ headers, platform: other, kind: "returns", sourceMarketplace: "mercado livre", sourcePlatformKey: "ml" })).toBe(-1);
  });

  it("reconhece as colunas da exportação da Shopee", () => {
    const shopee = { key: "shopee", name: "Shopee" };
    const shopeeHeaders = ["Data", "Vendas (BRL)", "Pedidos", "Vendas Canceladas", "Vendas Devolvidas / Reembolsadas"];
    const shopeeGuess = kind => guessImportColumn({ headers: shopeeHeaders, platform: shopee, kind, sourceSheet: "Pedido feito" });
    expect(shopeeGuess("sales")).toBe(1);
    expect(shopeeGuess("orders")).toBe(2);
    expect(shopeeGuess("cancelled")).toBe(3);
    expect(shopeeGuess("returns")).toBe(4);
  });
});
