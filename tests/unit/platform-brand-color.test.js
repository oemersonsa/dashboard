import { describe, it, expect } from "vitest";
import { getPlatformBrandColor } from "../../public/scripts/core/constants.js";
import { normalizePlatform } from "../../public/scripts/core/state.js";

describe("cores de plataforma", () => {
  it("usa a cor do ícone para marketplaces reconhecidos", () => {
    expect(getPlatformBrandColor({ key: "mercado-livre", name: "Mercado Livre" })).toBe("#FFD100");
    expect(getPlatformBrandColor({ key: "ml", name: "Mercado Livre" })).toBe("#FFD100");
    expect(getPlatformBrandColor({ name: "Shopee (Paraíso)" })).toBe("#EE4D2D");
    expect(getPlatformBrandColor({ key: "loja-propria", name: "Loja própria" })).toBe("");
  });

  it("normaliza a cor para acompanhar o ícone", () => {
    expect(normalizePlatform({ key: "ml", name: "Mercado Livre", color: "#378ADD" }).color).toBe("#FFD100");
    expect(normalizePlatform({ key: "custom", name: "Loja própria", color: "#123456" }).color).toBe("#123456");
  });
});
