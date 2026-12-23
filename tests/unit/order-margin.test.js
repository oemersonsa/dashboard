import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
const { calculate } = createRequire(import.meta.url)("../../src/services/order-margin.calc");
const order = { grossCents: 10000, status: "paid", currency: "BRL", saleFeeCents: 1500, refundsKnown: true, refundedCents: 0,
  items: [{ sku: "SKU-A", quantity: 2 }] };
const financial = { shipping: { costCents: 1000 }, billing: { status: "available", saleFeeCents: 1500, charges: [] } };
const settings = { productCostCents: 4000, packagingCents: 200, taxCents: 600, otherCents: 100, reviewed: true };

describe("Margem por pedido", () => {
  it("calcula resultado e margem sobre a venda, em centavos", () => {
    expect(calculate(order, financial, settings)).toMatchObject({ ready: true, profitCents: 2600, marginPercent: 26, estimated: false });
  });
  it("usa a tarifa líquida do faturamento em vez de somá-la à tarifa operacional", () => {
    expect(calculate(order, { ...financial, billing: { ...financial.billing, saleFeeCents: 1200 } }, settings).profitCents).toBe(2900);
    expect(calculate(order, financial, { ...settings, feeOverrideCents: 500 }).profitCents).toBe(3600);
  });
  it("não transforma custos desconhecidos em zero; conferência não bloqueia o lucro", () => {
    const result = calculate(order, {}, {});
    expect(result.ready).toBe(false);
    expect(result.profitCents).toBeNull();
    expect(result.missing).toEqual(expect.arrayContaining(["shippingCents", "productCostCents", "taxCents"]));
    expect(result.missing).not.toContain("review");
    expect(result.costs.otherCents).toBe(0);
    expect(calculate(order, financial, { ...settings, reviewed: false }).ready).toBe(true);
  });
  it("multiplica custo e embalagem do SKU por unidades e rejeita SKU ambíguo", () => {
    const products = [{ sku: " sku-a ", productCost: 20, packagingCost: 1 }];
    const result = calculate(order, financial, { taxCents: 600, otherCents: 100, reviewed: true }, products);
    expect(result.costs).toMatchObject({ productCostCents: 4000, packagingCents: 200 });
    expect(result.sources.product).toBe("sku");
    expect(calculate(order, financial, {}, [...products, ...products]).costs.productCostCents).toBeNull();
  });
  it("exige confirmar a parte de produtos em reembolsos que podem incluir frete", () => {
    const refunded = { ...order, refundedCents: 1500 };
    expect(calculate(refunded, financial, settings).profitCents).toBeNull();
    expect(calculate(refunded, financial, { ...settings, productRefundCents: 1000 }).profitCents).toBe(1600);
  });
  it("desconta extras selecionados e soma créditos sem repetir linhas cobertas", () => {
    const f = { ...financial, billing: { ...financial.billing, charges: [
      { id: "charge", selectable: true, signedCents: 300 }, { id: "credit", selectable: true, signedCents: -100 }, { id: "fee", selectable: false, signedCents: 1500 }
    ] } };
    expect(calculate(order, f, { ...settings, includedChargeIds: ["charge", "credit"] }).profitCents).toBe(2400);
    expect(calculate(order, f, { ...settings, includedChargeIds: ["fee"] }).ready).toBe(false);
  });
  it("marca rateios e faturamento indisponível como estimativas", () => {
    expect(calculate(order, { ...financial, shipping: { costCents: 1000, allocated: true } }, settings).estimated).toBe(true);
    expect(calculate(order, { shipping: { costCents: 1000 } }, settings).estimated).toBe(true);
  });
  it("mantém resultado negativo e exclui cancelados ou outras moedas", () => {
    expect(calculate(order, financial, { ...settings, productCostCents: 10000 }).profitCents).toBe(-3400);
    expect(calculate({ ...order, status: "cancelled" }, financial, settings).ready).toBe(false);
    expect(calculate({ ...order, currency: "USD" }, financial, settings).ready).toBe(false);
  });

  it("usa os custos padrão da plataforma quando a planilha não traz os valores", () => {
    const bare = { ...order, saleFeeCents: null, shippingCents: null, taxCents: null };
    const profile = { commissionRate: 12, transactionRate: 0, fixedFee: 6.5, extraShippingCost: 4,
      taxRate: 5, adsRate: 8, adsFixedFee: 2, affiliateRate: 10, affiliateFixedFee: 0,
      packagingDefaultCost: 3, sourceType: "custom" };
    const result = calculate(bare, {}, { productCostCents: 4000, otherCents: 0, reviewed: true }, [], profile);
    expect(result.costs).toMatchObject({ feeCents: 1850, shippingCents: 400, packagingCents: 600,
      taxCents: 500, adsCents: 1000, affiliateCents: 1000 });
    expect(result.sources).toMatchObject({ fee: "platform", shipping: "platform", packaging: "platform",
      tax: "platform", ads: "platform", affiliate: "platform" });
    expect(result.ready).toBe(true);
    expect(result.profitCents).toBe(10000 - 1850 - 400 - 4000 - 600 - 500 - 1000 - 1000);
  });

  it("planilha e ajuste manual têm prioridade sobre o perfil da plataforma", () => {
    const profile = { commissionRate: 50, fixedFee: 10, taxRate: 50, adsRate: 50, sourceType: "custom" };
    const withSheet = { ...order, taxCents: 250 };
    const result = calculate(withSheet, financial, { productCostCents: 4000, packagingCents: 200,
      otherCents: 100, reviewed: true, adsCents: 0 }, [], profile);
    // fee/frete vêm da planilha (financial), imposto da planilha, ads manual 0
    expect(result.costs).toMatchObject({ feeCents: 1500, shippingCents: 1000, taxCents: 250, adsCents: 0 });
    expect(result.sources.fee).toBe("billing");
    expect(result.sources.ads).toBe("manual");
  });

  it("perfil sem ads/afiliados configurados não pendura o cálculo", () => {
    const bare = { ...order, saleFeeCents: null };
    const result = calculate(bare, financial, settings, [], {});
    expect(result.costs).toMatchObject({ adsCents: 0, affiliateCents: 0, feeCents: 1500 });
    expect(result.sources.ads).toBe("none");
    expect(result.ready).toBe(true);
  });

  it("aplica faixas de tarifa do perfil conforme o valor da venda", () => {
    const bare = { ...order, saleFeeCents: null };
    const profile = { transactionRate: 0, feeTiers: [
      { min: 0, max: 79.99, commissionRate: 20, fixedFee: 4 },
      { min: 80, max: null, commissionRate: 14, fixedFee: 16 }
    ], sourceType: "custom" };
    // venda de R$ 100,00 cai na segunda faixa: 14% (1400) + R$ 16,00 (1600)
    expect(calculate(bare, { shipping: { costCents: 1000 } }, settings, [], profile).costs.feeCents).toBe(3000);
  });

  it("rotula custo sem nenhuma origem como none (não como planilha)", () => {
    const bare = { ...order, saleFeeCents: null, shippingCents: null, taxCents: null };
    const result = calculate(bare, {}, {});
    expect(result.costs).toMatchObject({ feeCents: null, shippingCents: null, taxCents: null, productCostCents: null });
    expect(result.sources).toMatchObject({ fee: "none", shipping: "none", product: "none", packaging: "none", tax: "none" });
  });

  it("casa o produto só pelo modelo (parte do SKU antes do primeiro hífen)", () => {
    const orderByModel = { ...order, items: [{ title: "Vestido", sku: "VST-OLV-M", quantity: 2 }] };
    const byModel = calculate(orderByModel, financial, { taxCents: 600, otherCents: 100, reviewed: true },
      [{ name: "Vestido", sku: "VST", productCost: 20, packagingCost: 1 }]);
    expect(byModel.costs).toMatchObject({ productCostCents: 4000, packagingCents: 200 });
    expect(byModel.catalog.matched).toBe(1);

    // SKU completo cadastrado tem prioridade sobre o modelo genérico
    const exact = calculate(orderByModel, financial, { taxCents: 600, otherCents: 100, reviewed: true }, [
      { name: "Vestido genérico", sku: "VST", productCost: 10, packagingCost: 1 },
      { name: "Vestido oliva", sku: "VST-OLV-M", productCost: 25, packagingCost: 2 }
    ]);
    expect(exact.costs).toMatchObject({ productCostCents: 5000, packagingCents: 400 });

    // Dois produtos do mesmo modelo sem SKU completo do item ficam ambíguos
    const ambiguous = calculate(orderByModel, financial, { taxCents: 600, otherCents: 100, reviewed: true }, [
      { name: "Vestido azul", sku: "VST-AZL-M", productCost: 10, packagingCost: 1 },
      { name: "Vestido preto", sku: "VST-PTO-G", productCost: 30, packagingCost: 1 }
    ]);
    expect(ambiguous.costs.productCostCents).toBeNull();
    expect(ambiguous.catalog.matched).toBe(0);
  });

  it("tarifa com impostos embutidos não soma imposto estimado de novo", () => {
    const mlOrder = { ...order, saleFeeCents: 3480, taxCents: null, taxIncludedInFee: true };
    const profile = { commissionRate: 12, fixedFee: 6.5, taxRate: 5, sourceType: "custom" };
    const result = calculate(mlOrder, { shipping: { costCents: 2445 } },
      { productCostCents: 4000, packagingCents: 200, otherCents: 0, reviewed: true }, [], profile);
    expect(result.costs).toMatchObject({ feeCents: 3480, taxCents: 0 });
    expect(result.sources.tax).toBe("included-in-fee");
    expect(result.ready).toBe(true);
    expect(result.profitCents).toBe(10000 - 3480 - 2445 - 4000 - 200);
  });

  it("margem usa a receita líquida (desconto do vendedor fora; créditos só no lucro)", () => {
    const discounted = { ...order, sellerDiscountCents: 2000, marketplaceCreditCents: 500, shippingRevenueCents: 300 };
    const result = calculate(discounted, financial, settings);
    // Receita liquida = 10000 - 2000 = 8000; lucro = 2600 - 2000 + 800 = 1400; margem 17,5%
    expect(result.netRevenueCents).toBe(8000);
    expect(result.creditCents).toBe(800);
    expect(result.profitCents).toBe(1400);
    expect(result.marginPercent).toBeCloseTo(17.5);
    expect(result.sources).toMatchObject({ discount: "order", credit: "order" });
  });

  it("devolução em andamento fica aguardando apuração mesmo com custos conferidos", () => {
    const returning = { ...order, returnState: "in_progress", refundedCents: 0 };
    const result = calculate(returning, financial, settings);
    expect(result.ready).toBe(false);
    expect(result.missing).toContain("returnInProgress");
    expect(result.profitCents).toBeNull();
  });

  it("sinaliza margem abaixo da meta configurada da plataforma", () => {
    const profile = { marginGoalPercent: 30 };
    expect(calculate(order, financial, settings, [], profile).belowGoal).toBe(true); // 26% < 30%
    expect(calculate(order, financial, settings, [], { marginGoalPercent: 20 }).belowGoal).toBe(false);
    expect(calculate(order, financial, settings, [], {}).belowGoal).toBe(false);
  });

  it("usa o custo histórico vigente na data da venda, nunca o custo atual em pedido antigo", () => {
    const products = [{ id: "p1", sku: "SKU-A", productCost: 99, packagingCost: 9, costHistory: [
      { effectiveFrom: "1970-01-01", productCost: 10, packagingCost: 1 },
      { effectiveFrom: "2026-03-01", productCost: 25, packagingCost: 2 }
    ] }];
    const january = { ...order, day: "2026-01-15" };
    const march = { ...order, day: "2026-03-15" };
    const settingsNoProduct = { taxCents: 600, otherCents: 100, reviewed: true };
    // 2 unidades: janeiro usa R$10 + R$1; março usa R$25 + R$2.
    expect(calculate(january, financial, settingsNoProduct, products).costs)
      .toMatchObject({ productCostCents: 2000, packagingCents: 200 });
    expect(calculate(march, financial, settingsNoProduct, products).costs)
      .toMatchObject({ productCostCents: 5000, packagingCents: 400 });
    expect(calculate(march, financial, settingsNoProduct, products).catalog.effectiveFrom).toBe("2026-03-01");
    // Pedido anterior à primeira vigência: sem custo inventado.
    const futureHistory = [{ ...products[0], costHistory: [{ effectiveFrom: "2027-01-01", productCost: 10, packagingCost: 1 }] }];
    const noCost = calculate(january, financial, settingsNoProduct, futureHistory);
    expect(noCost.costs.productCostCents).toBeNull();
    expect(noCost.catalog.noEffectiveCost).toBe(true);
  });

  it("associação manual do item tem prioridade sobre SKU/modelo/título", () => {
    const products = [
      { id: "certo", sku: "OUTRO", productCost: 20, packagingCost: 1 },
      { id: "sku", sku: "SKU-A", productCost: 99, packagingCost: 9 }
    ];
    const result = calculate(order, financial, { taxCents: 600, otherCents: 100, reviewed: true, itemAssociations: { "0": "certo" } }, products);
    expect(result.costs).toMatchObject({ productCostCents: 4000, packagingCents: 200 });
  });

  it("casa o produto pelo título quando o SKU da planilha não é o do cadastro", () => {
    const sheinOrder = { ...order, items: [{ title: "vestido longo", sku: "SHEIN-999", quantity: 2 }] };
    const products = [{ name: "Vestido Longo", sku: "OUTRO-SKU", productCost: 20, packagingCost: 1 }];
    const result = calculate(sheinOrder, financial, { taxCents: 600, otherCents: 100, reviewed: true }, products);
    expect(result.costs).toMatchObject({ productCostCents: 4000, packagingCents: 200 });
    expect(result.catalog.matched).toBe(1);
  });
});
