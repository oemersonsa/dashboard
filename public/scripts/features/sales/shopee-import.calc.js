const normalize = value => String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// O painel de vendas da Shopee exporta as abas "Pedido Feito" e/ou
// "Produto Pago" com totais diários de vendas, pedidos, cancelamentos e
// devoluções/reembolsos. A linha de resumo mensal repete os mesmos cabeçalhos.
export function isShopeeSalesExport(headers, sheetName = "") {
  const names = headers.map(normalize);
  const panel = /pedido feito|produto pago/i.test(normalize(sheetName));
  const mentionsShopee = names.some(name => name.includes("shopee"));
  return (panel || mentionsShopee) &&
    names.includes("data") &&
    names.some(name => /^vendas\s*\(brl\)$/.test(name)) &&
    names.includes("pedidos") &&
    names.some(name => /^vendas canceladas$/.test(name)) &&
    names.some(name => /^vendas devolvidas\s*\/?\s*reembolsadas$/.test(name));
}
