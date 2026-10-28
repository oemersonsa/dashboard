// Exclusivamente dados sintéticos. Não copiar planilhas de compradores para testes.
import { parseAnalysisFiles } from "../../public/scripts/features/returns-analysis/returns-analysis.import.calc.mjs";

export function sheet(name, records, headers = [...new Set(records.flatMap(row => Object.keys(row)))]) {
  return { name, rows: [headers, ...records.map(row => headers.map(key => row[key] ?? ""))] };
}
export function fixtureFiles() {
  const order = (id, sku, overrides = {}) => ({
    "ID do pedido": id, "Data de criação do pedido": "2026-10-02 10:00:00", "Hora do pagamento do pedido": "2026-10-02 10:01:00",
    "Status do pedido": "Concluído", "Returned quantity": 0, "Nome do Produto": "Vestido de teste", "Número de referência SKU": sku,
    "Nº de referência do SKU principal": "VESTIDO", "Nome da variação": sku, "Quantidade": 1, "Subtotal do produto": 100,
    "Nome de Usuário (Comprador)": "PESSOA_NAO_IMPORTAR", "CPF do comprador": "123.456.789-00", "Endereço": "ENDERECO_NAO_IMPORTAR", ...overrides
  });
  const old = order("O-OLD", "SKU-OLD", { "Data de criação do pedido": "2026-09-30 23:00:00", "Hora do pagamento do pedido": "2026-10-01 01:00:00", "Returned quantity": 2, "Quantidade": 2 });
  const orders = [
    order("O-NEW", "SKU-A", { "Returned quantity": 1 }), order("O-NEW", "SKU-B", { "Returned quantity": 2, "Quantidade": 2 }),
    order("O-REF", "SKU-REF", { "Returned quantity": 1 }), order("O-REVIEW", "SKU-REVIEW", { "Returned quantity": 1 }),
    order("O-PENDING", "SKU-PENDING"), order("O-CANCEL", "SKU-CANCEL", { "Status do pedido": "Não pago" }),
    order("O-TRANSIT", "SKU-TRANSIT"), order("O-APPROVED", "SKU-APPROVED")
  ];
  const caseRow = (id, orderId, sku, overrides = {}) => ({
    "ID da Devolução": id, "ID do pedido": orderId, "Data de criação do pedido": "2026-10-02 10:00:00",
    "Tempo decorrido de reemboslo": "2026-10-06 12:00:00", "Tempo de entrega de devolução concluída": "2026-10-05 12:00:00",
    "Tempo de envio de devolução": "2026-10-03 09:00:00", "Status da Devolução / Reembolso": "Aprovada",
    "Solução para Retorno e Reembolso": "Retorno e Reembolso", "Status de rastreamento de devolução": "Devolução concluída",
    "Nome do Produto": "Vestido de teste", "SKU da Variação": sku, "SKU principal": "VESTIDO", "Nome da variação": sku,
    "Quantidade de Devoluções": 1, "Quantia total de reembolsos": 200, "Motivo da Devolução": "",
    "Observações da Devolução": "Ficou grande", "Observação do vendedor": "", "Motivo da disputa": "",
    "CPF": "123.456.789-00", "Email do comprador": "NAO_IMPORTAR@example.test", ...overrides
  });
  const cases = [
    caseRow("R-OLD", "O-OLD", "SKU-OLD", { "Data de criação do pedido": "2026-09-30 23:00:00", "Quantidade de Devoluções": 2, "Quantia total de reembolsos": 100 }),
    caseRow("R-NEW", "O-NEW", "SKU-A"), caseRow("R-NEW", "O-NEW", "SKU-B", { "Quantidade de Devoluções": 2, "Observações da Devolução": "Ficou grande e chegou com atraso" }),
    caseRow("R-REF", "O-REF", "SKU-REF", { "Solução para Retorno e Reembolso": "Apenas reembolso", "Tempo de entrega de devolução concluída": "", "Status de rastreamento de devolução": "", "Quantia total de reembolsos": 50, "Motivo da Devolução": "Não recebeu" }),
    caseRow("R-REVIEW", "O-REVIEW", "SKU-REVIEW", { "Status da Devolução / Reembolso": "", "Observação do vendedor": "Não recebi a mercadoria; contesto o reembolso", "Quantia total de reembolsos": 30 }),
    caseRow("R-PENDING", "O-PENDING", "SKU-PENDING", { "Status da Devolução / Reembolso": "Retornado - Pendente validação do vendedor", "Tempo decorrido de reemboslo": "", "Quantia total de reembolsos": 40 }),
    caseRow("R-CANCEL", "O-CANCEL", "SKU-CANCEL", { "Status da Devolução / Reembolso": "Solicitação cancelada", "Tempo decorrido de reemboslo": "", "Tempo de entrega de devolução concluída": "", "Status de rastreamento de devolução": "", "Quantia total de reembolsos": 20 }),
    caseRow("R-TRANSIT", "O-TRANSIT", "SKU-TRANSIT", { "Status da Devolução / Reembolso": "Em devolução", "Tempo decorrido de reemboslo": "", "Tempo de entrega de devolução concluída": "", "Status de rastreamento de devolução": "Em trânsito", "Quantia total de reembolsos": 10 }),
    caseRow("R-APPROVED", "O-APPROVED", "SKU-APPROVED", { "Status da Devolução / Reembolso": "Solicitação aprovada", "Tempo decorrido de reemboslo": "", "Tempo de entrega de devolução concluída": "", "Status de rastreamento de devolução": "", "Quantia total de reembolsos": 60 })
  ];
  const stat = (date, orders, sales, cancelled = 0, returned = 0, refund = 0) => ({ "Data": date, "Vendas (BRL)": sales, "Vendas Sem os Descontos da Shopee": sales + 10,
    "Pedidos": orders, "Pedidos Cancelados": cancelled, "Vendas Canceladas": cancelled * 100, "Pedidos Devolvidos / Reembolsados": returned, "Vendas Devolvidas / Reembolsadas": refund });
  const statsSheet = (name, paid) => sheet(name, [
    stat("01/10/2026-02/10/2026", paid ? 8 : 7, paid ? 800 : 700, 1, 3, 310),
    stat("01/10/2026", paid ? 1 : 0, paid ? 100 : 0), stat("02/10/2026", 7, 700, 1, 3, 310)
  ]);
  // Ajuste do campo extra para a soma diária conferir com o resumo.
  const statistics = [statsSheet("Pedido Feito", false), statsSheet("Produto Pago", true)];
  for (const item of statistics) item.rows[1][2] += 10;
  return [
    { name: "Order.all.previous.xlsx", modifiedAt: 1, sheets: [sheet("Pedidos", [old])] },
    { name: "Order.all.current.xlsx", modifiedAt: 1, sheets: [sheet("Pedidos", orders)] },
    { name: "Order.cancelled.current.xlsx", modifiedAt: 2, sheets: [sheet("Cancelados", [order("O-CANCEL", "SKU-CANCEL", { "Status do pedido": "Cancelado" })])] },
    { name: "Order.return_refund.current.xls", modifiedAt: 2, sheets: [sheet("Devoluções", cases)] },
    { name: "loja_teste.shopee-shop-stats.20261001-20261002.xlsx", modifiedAt: 2, sheets: statistics }
  ];
}
export function fixtureData() { return parseAnalysisFiles(fixtureFiles()).data; }
export const range = { from: "2026-10-01", to: "2026-10-27" };
export function scoped(data = fixtureData(), platformKey = "shopee", shopKey = "loja-teste") {
  return Object.fromEntries(Object.entries(data).map(([kind, rows]) => [kind, rows.map(row => ({ ...row, platformKey, shopKey, shopName: shopKey }))]));
}
