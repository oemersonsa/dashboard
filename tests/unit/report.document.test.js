import { describe, it, expect } from "vitest";
import { buildReportDocument, reportPlatformColor } from "../../public/scripts/features/reports/report.document.js";

const platforms = [
  { key: "mercado-livre", name: "Mercado Livre", icon: "ML", color: "#FFD100" },
  { key: "shopee", name: "Shopee", icon: "SH", color: "#EE4D2D" },
  { key: "shein", name: "Shein", icon: "SE", color: "#111111" },
  { key: "magalu", name: "Magalu", icon: "MG", color: "#2E82CD" },
  { key: "nuvem-shop", name: "Nuvem Shop", icon: "NS", color: "#0050C3" },
  { key: "tiktok", name: "TikTok", icon: "TK", color: "#FE2C55" },
  { key: "mercado-livre-paraiso", name: "Mercado Livre (Paraíso)", icon: "ML", color: "#FFD100" },
  { key: "shopee-paraiso", name: "Shopee (Paraíso)", icon: "SH", color: "#EE4D2D" }
];

const current = {
  sales: {
    "mercado-livre": 121815.42, "shopee": 42150.47, "shein": 32552.18, "magalu": 1803.26,
    "nuvem-shop": 1499.02, "tiktok": 881.34, "mercado-livre-paraiso": 11520.28, "shopee-paraiso": 51.93
  },
  ret: {
    "mercado-livre": 27292, "shopee": 10371.96, "shein": 3390.88, "magalu": 647.58,
    "nuvem-shop": 0, "tiktok": 358.18, "mercado-livre-paraiso": 3501, "shopee-paraiso": 0
  },
  gross: 212273.9, totalRet: 45561.6, net: 166712.3, orders: 658
};

const previous = {
  sales: {
    "mercado-livre": 62173.17, "shopee": 37889.55, "shein": 24147, "magalu": 559.9,
    "nuvem-shop": 3382.7, "tiktok": 0, "mercado-livre-paraiso": 6209.91, "shopee-paraiso": 0
  },
  ret: {
    "mercado-livre": 20000, "shopee": 9000, "shein": 5000, "magalu": 300,
    "nuvem-shop": 500, "tiktok": 0, "mercado-livre-paraiso": 3486.81, "shopee-paraiso": 0
  },
  gross: 134362.23, totalRet: 38286.81, net: 96075.42, orders: 310
};

const comparison = {
  previousName: "2026-Outubro",
  cutoffDay: 30,
  currentTotals: current,
  previousTotals: previous,
  currentComparisonTotals: current
};

describe("report.document.js", () => {
  it("monta o documento com os mesmos totais e todas as operações", () => {
    const html = buildReportDocument({
      monthLabel: "Novembro 2026",
      comparison,
      platforms,
      brandName: "Glamoor Festa"
    });

    expect(html).toContain("R$ 212.273,90");
    expect(html).toContain("R$ 45.561,60");
    expect(html).toContain("R$ 166.712,30");
    expect(html).toContain("658");
    expect(html).toContain("Glamoor Festa");
    expect(html).toContain("Outubro 2026 até dia 30");
    expect(html).toContain("124,1%");
    expect(html).toContain("48,0%");
    expect(html).toContain("+73,5%");
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("NaN");

    expect((html.match(/class="rkpi rd-kpi/g) || []).length).toBe(4);
    expect((html.match(/class="rd-platform-card"/g) || []).length).toBe(8);
    expect((html.match(/class="rd-share-row"/g) || []).length).toBe(8);
    expect((html.match(/class="rd-return-row"/g) || []).length).toBe(8);
  });

  it("não agrupa Paraíso e ordena o ranking de devoluções pelo índice", () => {
    const html = buildReportDocument({
      monthLabel: "Novembro 2026",
      comparison,
      platforms,
      brandName: ""
    });

    expect(html).toContain("Mercado Livre (Paraíso)");
    expect(html).toContain("Shopee (Paraíso)");
    expect(html).toContain("Mercado Livre</span>");
    const firstReturn = html.slice(html.indexOf('class="rd-return-list"'));
    expect(firstReturn.indexOf("TikTok")).toBeLessThan(firstReturn.indexOf("Magalu"));
    expect(html).toContain("Maior índice de devolução");
    expect(html).toContain("TikTok · 40,6%");
    // Sem marca informada, usa a identidade padrão.
    expect(html).toContain("Glamoor Festa");
  });

  it("mantém percentuais de participação e devolução coerentes", () => {
    const html = buildReportDocument({ monthLabel: "Novembro 2026", comparison, platforms });
    expect(html).toContain("56,7%");
    expect(html).toContain("19,1%");
    expect(html).toContain("17,5%");
    expect(html).toContain("21,5%");
    expect(html).toContain("40,6%");
  });

  it("clareia cores escuras para permanecerem visíveis no fundo do documento", () => {
    const shein = reportPlatformColor(platforms[2]);
    expect(shein).not.toBe("#111111");
    expect(reportPlatformColor(platforms[0])).toBe("#FFD100");
    expect(reportPlatformColor(platforms[1])).toBe("#EE4D2D");
  });
});
