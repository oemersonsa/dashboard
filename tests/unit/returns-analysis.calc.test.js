import { describe, it, expect } from "vitest";
import { CATEGORIES, analyzeReturns, classifyCase, normalizeData, mergeData, reasonSuggestion, sanitizeNote, dateValue, validDay, validateFilters } from "../../public/scripts/features/returns-analysis/returns-analysis.calc.mjs";
import { fixtureData, scoped, range } from "../fixtures/returns-analysis.js";

describe("análise de devoluções — regras conservadoras", () => {
  it("separa finalizadas, só reembolso, pendências, canceladas e contestação", () => {
    const result = analyzeReturns(scoped(), range);
    expect(Object.fromEntries(Object.entries(result.groups).map(([key, value]) => [key, value.cases]))).toEqual({ completed: 2, refundOnly: 1, returnedPending: 1, pending: 2, cancelled: 1, review: 1 });
    expect(result.groups.completed).toMatchObject({ cases: 2, orders: 2, units: 5, refundCents: 30000, missingAmounts: 0 });
    expect(result.groups.refundOnly.refundCents).toBe(5000);
    expect(result.products).toMatchObject([{ cases: 2, units: 5 }]);
    expect(result.skus).toHaveLength(3);
    expect(result.missingOrders).toBe(0);
    expect(result.missingItems).toBe(0);
  });
  it("aprovação de solicitação e presença de valor nunca bastam", () => {
    const row = fixtureData().cases.find(row => row.id === "R-NEW");
    expect(classifyCase({ ...row, status: "Solicitação aprovada" })).not.toBe("completed");
    for (const key of ["refundAt", "deliveredAt", "tracking", "solution", "status"]) expect(classifyCase({ ...row, [key]: "" })).not.toBe("completed");
    expect(classifyCase({ ...row, dispute: "Em disputa" })).toBe("review");
    expect(classifyCase({ ...row, sellerNote: "Não recebi o produto" })).toBe("review");
    expect(classifyCase({ ...row, solution: "Apenas reembolso" })).toBe("review");
    expect(classifyCase({ ...row, status: "Desconhecido", tracking: "" })).toBe("review");
    expect(classifyCase({ ...row, status: "Rejeitada" })).toBe("cancelled");
  });
  it("data de conclusão é a última entre entrega e reembolso; venda é outro recorte", () => {
    const data = scoped();
    expect(analyzeReturns(data, { ...range, basis: "sale" }).groups.completed).toMatchObject({ cases: 1, units: 3, refundCents: 20000 });
    data.cases[0].deliveredAt = "2026-11-01";
    expect(analyzeReturns(data, range).groups.completed.cases).toBe(1);
    expect(analyzeReturns(data, { from: "2026-11-01", to: "2026-11-01" }).groups.completed.cases).toBe(1);
  });
  it("herda a data de venda e SKU principal do pedido sem exigir o arquivo no mesmo lote", () => {
    const data = scoped();
    const row = data.cases.find(row => row.id === "R-NEW"); row.soldAt = ""; row.items.forEach(item => { item.parentSku = ""; });
    const result = analyzeReturns(data, { ...range, basis: "sale", q: "sku-a" });
    expect(result.groups.completed.cases).toBe(1);
    expect(result.records[0].soldAt).toBe("2026-10-02T10:00:00");
    expect(result.products[0].label).toBe("VESTIDO");
    row.items[0].sku = "SEM-MATCH";
    expect(analyzeReturns(data, range).missingItems).toBe(1);
  });
  it("não combina IDs ou SKUs de lojas/plataformas diferentes", () => {
    const first = scoped(), second = scoped(fixtureData(), "outra", "loja-2"), third = scoped(fixtureData(), "shopee", "loja-3");
    const combined = Object.fromEntries(Object.keys(first).map(key => [key, [...first[key], ...second[key], ...third[key]]]));
    const result = analyzeReturns(combined, range);
    expect(result.products).toHaveLength(3);
    expect(result.skus).toHaveLength(9);
    expect(result.groups.completed.orders).toBe(6);
    expect(result.platforms).toHaveLength(2);
    expect(result.missingItems).toBe(0);
  });
  it("preserva a discrepância comercial e o pedido pago de mês anterior", () => {
    const data = scoped();
    const placed = analyzeReturns(data, range).reconciliation;
    expect(placed.reported).toMatchObject({ orders: 7, returnedOrders: 3, returnedCents: 31000 });
    expect(placed.detailed).toMatchObject({ orders: 7, returnedOrders: 3, cancelledOrders: 1, refundDatedCents: 28000 });
    expect(placed.differenceCents).toBe(3000);
    expect(placed.coverage[0].complete).toBe(false);
    expect(analyzeReturns(data, { ...range, view: "paid" }).reconciliation.detailed.orders).toBe(8);
    expect(analyzeReturns(data, { ...range, view: "paid" }).reconciliation.reported.orders).toBe(8);
    const filtered = analyzeReturns(data, { ...range, q: "R-OLD", category: "pending" });
    expect(filtered.groups.completed.cases).toBe(1);
    expect(filtered.records).toEqual([]);
    expect(filtered.reconciliation).toEqual(placed);
    expect(analyzeReturns(data, { ...range, to: "2026-10-02" }).reconciliation.coverage[0].complete).toBe(true);
  });
  it("não presume zero em valores ausentes, nem inventa data ou quantidade", () => {
    const data = scoped(); data.orders = []; data.stats = [];
    data.cases = [data.cases[0]]; data.cases[0].refundCents = null; data.cases[0].items[0].quantity = null;
    let result = analyzeReturns(data, range);
    expect(result.groups.completed).toMatchObject({ missingAmounts: 1, refundCents: null, missingQuantities: 1 });
    expect(result.products[0].missingQuantity).toBe(true);
    expect(result.reconciliation.reported.orders).toBeNull();
    expect(result.reconciliation.differenceCents).toBeNull();
    expect(result.missingOrders).toBe(1);
    data.cases[0] = { ...data.cases[0], status: "", soldAt: "", refundAt: "", deliveredAt: "", startedAt: "", items: [] };
    result = analyzeReturns(data, range);
    expect(result.unknownDates).toBe(1);
    expect(result.records).toEqual([]);
  });
  it("sugere motivos sem sobrescrever os oficiais ou presumir defeito no fecho", () => {
    const examples = [["Não serviu", "Tamanho/caimento"], ["Ficou apertado e chegou atrasado", "Tamanho/caimento + Atraso"], ["Cor diferente", "Cor/tonalidade"], ["Modelo errado", "Modelo diferente"], ["Recebi um ombro só mas pedi tomara que caia", "Modelo diferente"], ["Manchas e costura feia", "Qualidade/acabamento"], ["Zíper não fechou", "Fechamento: causa a confirmar"], ["Não ficou bom", "Insatisfação sem detalhe"], ["", "Não informado"]];
    for (const [note, expected] of examples) expect(reasonSuggestion({ note })).toBe(expected);
    expect(reasonSuggestion({ reason: "Mudei de ideia" })).toBe("Arrependimento/outros");
    expect(reasonSuggestion({ reason: "Não recebeu" })).toBe("Não recebimento");
    expect(reasonSuggestion({ reason: "Produto errado" })).toBe("Produto diferente (motivo oficial)");
    expect(reasonSuggestion({ note: "O fechamento não fechou; não é possível afirmar defeito ou tamanho" })).toBe("Fechamento: causa a confirmar");
    expect(reasonSuggestion({ note: "Ficou grande e a entrega ocorreu depois do prazo estimado" })).toBe("Tamanho/caimento + Atraso");
    expect(analyzeReturns(scoped(), { ...range, reasonMode: "official" }).reasons[0].label).toBe("Não informado no campo oficial");
  });
  it("remove campos pessoais e detalhes detectados antes da persistência", () => {
    const input = fixtureData(); input.cases[0].cpf = "12345678900";
    input.cases[0].note = "Ficou largo. Minha sogra foi ao hospital. Contato: x@example.test";
    const safe = normalizeData(input);
    expect(safe.cases[0].cpf).toBeUndefined();
    expect(safe.cases[0].note).toBe("Ficou largo [Detalhes pessoais omitidos]");
    const note = sanitizeNote("Contato a@b.test https://teste.test 11987654321; CPF: 123.456.789-00; Nome: Pessoa Teste");
    expect(note).not.toContain("Pessoa Teste"); expect(note).not.toContain("11987654321"); expect(note).not.toContain("a@b.test");
    expect(normalizeData(safe)).toEqual(safe);
  });
  it("mescla por ID, mantém registros ausentes e indica transições de situação", () => {
    const data = fixtureData();
    expect(mergeData(data, data).changes.cases).toEqual({ added: 0, updated: 0, unchanged: 8 });
    const next = structuredClone(data.cases[0]); next.status = "Solicitação cancelada";
    const result = mergeData(data, { orders: [], cases: [next], stats: [] });
    expect(result.data.cases).toHaveLength(8);
    expect(result.transitions).toEqual([{ id: next.id, before: "completed", after: "cancelled" }]);
    expect(mergeData({ orders: [], cases: [], stats: [] }, data).changes.orders.added).toBe(8);
  });
  it("valida limites, duplicatas, datas completas e quantidades", () => {
    expect(validDay("2026-02-29")).toBe(false); expect(validDay("2024-02-29")).toBe(true);
    expect(validDay("2100-12-31")).toBe(true); expect(validDay("2101-01-01")).toBe(false);
    expect(dateValue("-")).toBe(""); expect(dateValue("2026-10-01 12:30:00")).toBe("2026-10-01T12:30:00");
    for (const value of ["2026-10-01T25:00", "2026-10-01T12:00:00Z", "01/10/2026"]) expect(() => dateValue(value)).toThrow();
    expect(() => validateFilters({ from: "2026-10-02", to: "2026-10-01" })).toThrow();
    expect(() => validateFilters({ from: "2024-01-01", to: "2026-01-01" })).toThrow();
    expect(() => normalizeData({ orders: [], cases: [], stats: Array(15001).fill({}) })).toThrow(/limite/);
    expect(() => normalizeData({ orders: [], cases: [], stats: [{}] })).toThrow();
    expect(() => normalizeData(null)).toThrow();
    for (const change of [data => data.cases.push(data.cases[0]), data => { data.cases[0].id = ""; }, data => { data.cases[0].refundCents = -1; }, data => { data.cases[0].items[0].quantity = 1.5; }, data => { data.cases[0].items = Array(201).fill({}); }]) {
      const data = fixtureData(); change(data); expect(() => normalizeData(data)).toThrow();
    }
    expect(Object.keys(CATEGORIES)).toHaveLength(6);
  });
});
