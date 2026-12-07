import { describe, expect, it } from "vitest";
import { findTable } from "../../public/scripts/features/sales/sales-sheet.calc.js";
import { groupMagaluPackages, isMagaluOrdersExport, isMagaluPackagesExport, parseMagaluDate } from "../../public/scripts/features/sales/magalu-import.calc.js";

const headers = [
  "Data do Pacote", "Número do pedido", "Número do pacote",
  "Status pacote no momento que o relatório foi solicitado", "Quantidade de itens do pacote",
  "Valor total dos Produtos do pacote", "Desconto totais do pacote", "Frete total do pacote", "Valor total do Pacote"
];

const realRows = [
  ["10/11/2026 19:50:50", "LU-1585670111322411", "LU-1585670111322411-1", "Pedido entregue", "1", "R$ 435.18", "R$ 0.00", "R$ 0.00", "R$ 435.18"],
  ["21/11/2026 18:09:22", "LU-1588670112963122", "LU-1588670112963122-1", "Pedido despachado", "1", "R$ 419.90", "R$ 29.39", "R$ 0.00", "R$ 390.51"],
  ["24/11/2026 13:23:42", "LU-1589470113317121", "LU-1589470113317121-5", "Pedido cancelado", "1", "R$ 329.99", "R$ 23.10", "R$ 16.90", "R$ 323.79"],
  ["24/11/2026 13:33:38", "LU-1589470113318903", "LU-1589470113318903-2", "Pedido cancelado", "1", "R$ 329.99", "R$ 23.10", "R$ 16.90", "R$ 323.79"],
  ["24/11/2026 17:41:07", "LU-1589470113358632", "LU-1589470113358632-1", "Pedido entregue", "1", "R$ 329.99", "R$ 0.00", "R$ 0.00", "R$ 329.99"]
];

describe("importação do relatório de pacotes da Magalu", () => {
  it("reconhece o relatório de pacotes e rejeita o de pedidos", () => {
    expect(isMagaluPackagesExport(headers)).toBe(true);
    expect(isMagaluPackagesExport(["Data do Pedido", "Número do pedido", "Valor bruto do pedido"])).toBe(false);
    expect(isMagaluOrdersExport(["Data do Pedido", "Número do pedido", "Valor bruto do pedido", "Valor Total do Item", "Quantidade de itens"])).toBe(true);
    expect(parseMagaluDate("10/11/2026 19:50:50")).toEqual({ day: 10, month: 11, year: 2026 });
    expect(parseMagaluDate("2026-11-10T19:50:50")).toEqual({ day: 10, month: 11, year: 2026 });
    expect(parseMagaluDate("31/11/2026")).toBeNull();
  });

  it("usa produtos menos desconto, sem frete, e captura pacotes cancelados", () => {
    const result = groupMagaluPackages(headers, realRows);
    expect(result.rows).toEqual([
      ["2026-11-10", 435.18, 1, 0, 0],
      ["2026-11-21", 390.51, 1, 0, 0],
      ["2026-11-24", 943.77, 3, 0, 613.78]
    ]);
    expect(result.cancelledPackages).toBe(2);
    expect(result.returnedPackages).toBe(0);
    expect(result.multiPackageOrders).toBe(0);
  });

  it("consolida vários pacotes por pedido e ignora pacote repetido", () => {
    const rows = [
      ["10/11/2026 10:00:00", "A1", "A1-1", "Pedido entregue", "1", "100.00", "0.00", "0.00", "100.00"],
      ["12/11/2026 10:00:00", "A1", "A1-2", "Pedido devolvido", "1", "50.00", "0.00", "0.00", "50.00"],
      ["15/11/2026 10:00:00", "B1", "B1-1", "Pedido cancelado", "1", "200.00", "20.00", "10.00", "190.00"],
      ["15/11/2026 10:00:00", "B1", "B1-1", "Pedido cancelado", "1", "200.00", "20.00", "10.00", "190.00"]
    ];
    const result = groupMagaluPackages(headers, rows);
    expect(result.rows).toEqual([
      ["2026-11-10", 150, 1, 50, 0],
      ["2026-11-15", 180, 1, 0, 180]
    ]);
    expect(result.multiPackageOrders).toBe(1);
    expect(result.returnedPackages).toBe(1);
    expect(result.cancelledPackages).toBe(1);
    expect(result.duplicatePackages).toBe(1);
  });

  it("reconhece o relatório no fluxo de planilhas com o nome Magazine Luiza", () => {
    const result = findTable({ Pacotes: [headers, ...realRows] }, [{ key: "mg", name: "Magazine Luiza" }]);
    expect(result.marketplace).toBe("magalu");
    expect(result.platformKey).toBe("mg");
    expect(result.headers).toEqual(["Data", "Magazine Luiza vendas brutas", "Magazine Luiza pedidos", "Magazine Luiza devoluções", "Magazine Luiza cancelamentos"]);
    expect(result.details.rows).toEqual([
      ["2026-11-10", 435.18, 1, 0, 0],
      ["2026-11-21", 390.51, 1, 0, 0],
      ["2026-11-24", 943.77, 3, 0, 613.78]
    ]);
  });
});
