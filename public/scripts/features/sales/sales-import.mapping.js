import { isShopeeSalesExport } from "./shopee-import.calc.js";

const normalize = value => String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Descobre qual coluna da planilha alimenta cada campo. Exportações do Mercado
// Livre, da Shein, da TikTok e da Nuvemshop já chegam consolidadas com o nome da
// plataforma no cabeçalho; o painel de vendas da Shopee usa os nomes de coluna da
// própria exportação.
export function guessImportColumn({ headers, platform, kind, sourceMarketplace = "", sourcePlatformKey = "", sourceSheet = "" }) {
  const platformMatch = normalize(platform.name);
  return headers.findIndex((header) => {
    const h = normalize(header);
    if (sourceMarketplace && platform.key !== sourcePlatformKey) return false;
    if (isShopeeSalesExport(headers, sourceSheet) && platformMatch.includes("shopee")) {
      return kind === "sales" ? /^vendas\s*\(brl\)$/.test(h)
        : kind === "orders" ? h === "pedidos"
          : kind === "cancelled" ? /^vendas canceladas$/.test(h)
            : /^vendas devolvidas\s*\/?\s*reembolsadas$/.test(h);
    }
    return h.includes(platformMatch) && (kind === "cancelled" ? /cancel/.test(h) && !/pedido|order|quantidade/.test(h) : kind === "returns" ? /devol|reembols|refund/.test(h) && !/pedido|order|quantidade/.test(h) : kind === "sales" ? /venda|valor|faturamento|total|sales|amount/.test(h) && !/devol|reembols|cancel|refund/.test(h) : /pedido|order|quantidade/.test(h) && !/devol|reembols|cancel|refund/.test(h));
  });
}
