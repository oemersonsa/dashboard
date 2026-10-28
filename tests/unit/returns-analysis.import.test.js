import { describe, it, expect } from "vitest";
import { parseAnalysisFiles, sheetMoney, sheetDate } from "../../public/scripts/features/returns-analysis/returns-analysis.import.calc.mjs";
import { fixtureFiles, sheet } from "../fixtures/returns-analysis.js";

describe("importação de relatórios de devoluções", () => {
  it("cruza vários arquivos, agrupa itens e exclui o resumo da estatística", () => {
    const result = parseAnalysisFiles(fixtureFiles());
    expect(result.data.orders).toHaveLength(8);
    expect(result.data.cases).toHaveLength(8);
    expect(result.data.stats).toHaveLength(4);
    expect(result.data.stats.reduce((sum, row) => sum + row.orders, 0)).toBe(15);
    expect(result.data.orders.find(row => row.id === "O-CANCEL").status).toBe("Cancelado");
    const multi = result.data.cases.find(row => row.id === "R-NEW");
    expect(multi.items).toHaveLength(2); expect(multi.refundCents).toBe(20000);
    expect(result.data.orders.find(row => row.id === "O-NEW").returnedQuantity).toBe(3);
    expect(result.suggestedShop).toBe("loja_teste");
    expect(result.manifest).toHaveLength(6);
    expect(JSON.stringify(result)).not.toContain("PESSOA_NAO_IMPORTAR");
    expect(JSON.stringify(result)).not.toContain("NAO_IMPORTAR@example.test");
    expect(JSON.stringify(result)).not.toContain("123.456.789-00");
    expect(result.warnings).toContainEqual(expect.stringMatching(/repetidos/));
  });
  it("atualiza IDs repetidos pelo arquivo mais recente, mas prioriza cancelamentos", () => {
    const files = fixtureFiles();
    const newer = structuredClone(files[3]); newer.name = "devolucoes-novas.xlsx"; newer.modifiedAt = 3;
    const status = newer.sheets[0].rows[0].indexOf("Status da Devolução / Reembolso");
    newer.sheets[0].rows[1][status] = "Solicitação cancelada";
    const orders = structuredClone(files[1]); orders.name = "orders-new.xlsx"; orders.modifiedAt = 4;
    const result = parseAnalysisFiles([...files, newer, orders]);
    expect(result.data.cases[0].status).toBe("Solicitação cancelada");
    expect(result.data.orders.find(row => row.id === "O-CANCEL").status).toBe("Cancelado");
    expect(result.data.cases).toHaveLength(8);
  });
  it("deixa valores entre itens ambíguos pendentes, sem somar ou ratear", () => {
    const file = fixtureFiles()[3];
    const column = file.sheets[0].rows[0].indexOf("Quantia total de reembolsos");
    file.sheets[0].rows[3][column] = 123;
    const result = parseAnalysisFiles([file]);
    expect(result.data.cases.find(row => row.id === "R-NEW")).toMatchObject({ amountAmbiguous: true, refundCents: null });
    expect(result.warnings).toContainEqual(expect.stringMatching(/valores diferentes/));
  });
  it("aceita o modelo padrão e não confunde pedidos com prova de devolução", () => {
    const standard = sheet("Planilha1", [{ "ID da Devolução": "R-1", "ID do pedido": "P-1", "Produto": "Produto teste", "SKU": "00123", "Quantidade devolvida": 2,
      "Data da venda": "30/09/2026", "Data do reembolso": "02/10/2026", "Data de entrega da devolução": "01/10/2026", "Valor reembolsado (R$)": "1.200,34",
      "Status da Devolução / Reembolso": "Aprovada", "Solução para Retorno e Reembolso": "Retorno e Reembolso", "Status de rastreamento de devolução": "Devolução concluída" }]);
    const result = parseAnalysisFiles([{ name: "modelo.csv", sheets: [standard] }]);
    expect(result.data.cases[0]).toMatchObject({ soldAt: "2026-09-30", refundCents: 120034, items: [{ sku: "00123", quantity: 2 }] });
    const onlyOrders = parseAnalysisFiles([fixtureFiles()[0]]);
    expect(onlyOrders.data.cases).toEqual([]);
    expect(onlyOrders.warnings).toContainEqual(expect.stringMatching(/não comprovam/));
  });
  it("aceita datas de texto, Date e serial sem deslocar o dia e valida horários", () => {
    expect(sheetMoney(1234.56)).toBe(123456); expect(sheetMoney("R$ 1.234,56")).toBe(123456);
    expect(sheetMoney("0,10")).toBe(10); expect(sheetMoney("-")).toBeNull();
    expect(sheetDate("01/10/2026 12:30:00")).toBe("2026-10-01T12:30:00");
    expect(sheetDate(new Date(2026, 9, 1, 13))).toBe("2026-10-01T13:00:00");
    const serial = (Date.UTC(2026, 9, 1) - Date.UTC(1899, 11, 30)) / 86400000;
    expect(sheetDate(serial)).toBe("2026-10-01T00:00:00"); expect(sheetDate("")).toBe("");
    for (const value of [-1, "abc", NaN]) expect(() => sheetMoney(value)).toThrow();
    for (const value of [-1, Infinity, NaN, new Date(NaN), "31/02/2026", "01/10", "2026-10-01 29:00"]) expect(() => sheetDate(value)).toThrow();
    const file = fixtureFiles()[4], headers = file.sheets[0].rows[0];
    file.sheets[0].rows[2][headers.indexOf("Data")] = new Date(2026, 9, 1);
    expect(parseAnalysisFiles([file]).data.stats[0].date).toBe("2026-10-01");
  });
  it("recusa formatos desconhecidos, resumos incoerentes e lojas diferentes", () => {
    expect(() => parseAnalysisFiles([{ name: "outro.csv", sheets: [{ name: "Aba", rows: [["XYZ"], [1]] }] }])).toThrow(/formato não reconhecido/);
    expect(() => parseAnalysisFiles([])).toThrow(/não contêm registros/);
    const file = fixtureFiles()[4], changed = structuredClone(file); changed.name = "outra_loja.shopee-shop-stats.20261001-20261002.xlsx";
    expect(() => parseAnalysisFiles([file, changed])).toThrow(/lojas diferentes/);
    const broken = structuredClone(file); broken.sheets[0].rows[1][1] += 1;
    expect(() => parseAnalysisFiles([broken])).toThrow(/soma diária/);
    const summary = structuredClone(file); summary.sheets[0].rows.splice(2); summary.sheets.splice(1);
    expect(() => parseAnalysisFiles([summary])).toThrow(/não há datas diárias/);
    const unknown = structuredClone(file); unknown.sheets[0].name = "Sem visão";
    expect(() => parseAnalysisFiles([unknown])).toThrow(/distinguir/);
    const missing = structuredClone(file); missing.sheets[0].rows[0][2] = "Coluna removida";
    expect(() => parseAnalysisFiles([missing])).toThrow(/faltam colunas/);
    const duplicate = structuredClone(file); duplicate.sheets[0].rows[3][0] = duplicate.sheets[0].rows[2][0];
    expect(() => parseAnalysisFiles([duplicate])).toThrow(/duplicados/);
  });
  it("recusa IDs inseguros, quantidades inválidas, itens duplicados e conflitos", () => {
    const set = (file, name, value, row = 1) => { const data = structuredClone(file); data.sheets[0].rows[row][data.sheets[0].rows[0].indexOf(name)] = value; return data; };
    const file = fixtureFiles()[3];
    expect(() => parseAnalysisFiles([set(file, "ID da Devolução", 12345678901234567)])).toThrow(/como texto/);
    expect(() => parseAnalysisFiles([set(file, "ID do pedido", "")])).toThrow(/sem ID/);
    expect(() => parseAnalysisFiles([set(file, "Quantidade de Devoluções", -2)])).toThrow(/Quantidade/);
    expect(() => parseAnalysisFiles([set(file, "ID do pedido", "OUTRO", 3)])).toThrow(/diferentes/);
    const duplicate = structuredClone(file); duplicate.sheets[0].rows.push(duplicate.sheets[0].rows[1]);
    expect(() => parseAnalysisFiles([duplicate])).toThrow(/mais de uma vez/);
    const missingQty = structuredClone(file); missingQty.sheets[0].rows[0] = missingQty.sheets[0].rows[0].map(key => key === "Quantidade de Devoluções" ? "Quantidade inexistente" : key);
    expect(() => parseAnalysisFiles([missingQty])).toThrow(/não informa a quantidade/);
    expect(() => parseAnalysisFiles([set(fixtureFiles()[0], "ID do pedido", "")])).toThrow(/sem ID/);
  });
});
