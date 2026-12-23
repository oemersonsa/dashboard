const known = value => Number.isSafeInteger(value) && value >= 0;
const cents = value => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
const COST_FIELDS = ["productCostCents", "packagingCents", "taxCents", "otherCents",
  "feeOverrideCents", "shippingOverrideCents", "productRefundCents", "adsCents", "affiliateCents"];
const isMercadoLivre = order => /^mercado-livre/i.test(String(order?.platformKey || ""));

const num = (value, max = Infinity) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value, max) : null;
const pctOfCents = (grossCents, rate) => known(grossCents) && rate ? Math.round(grossCents * rate / 100) : 0;
const normalizeText = value => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Um custo do perfil só é aplicado quando foi configurado: valor positivo,
// salvo explicitamente (custom) ou presente como preset da plataforma. Sem
// isso, um perfil vazio não transformaria custo desconhecido em zero.
function isConfigured(profile, values) {
  if (!profile || typeof profile !== "object") return false;
  if (values.some(value => value !== null && value > 0)) return true;
  return profile.sourceType === "custom" && values.some(value => value !== null);
}

// Custo vigente de um produto na data do pedido. Com histórico, vale a
// última vigência até a data (nunca o custo atual para pedido antigo); sem
// vigência na data, retorna null — o pedido fica aguardando apuração em vez
// de usar um custo inventado. Sem histórico (cadastros legados), usa os
// campos atuais do produto.
function costAt(product, day) {
  const history = (Array.isArray(product.costHistory) ? product.costHistory : [])
    .filter(entry => entry && typeof entry === "object" && DAY_RE.test(entry.effectiveFrom || ""))
    .sort((a, b) => a.effectiveFrom < b.effectiveFrom ? -1 : 1);
  if (!history.length) return { productCost: product.productCost, packagingCost: product.packagingCost, effectiveFrom: null };
  const dayKey = DAY_RE.test(day || "") ? day : null;
  let chosen = null;
  for (const entry of history) if (!dayKey || entry.effectiveFrom <= dayKey) chosen = entry;
  if (!chosen) return null;
  return { productCost: chosen.productCost, packagingCost: chosen.packagingCost, effectiveFrom: chosen.effectiveFrom };
}

function catalogCosts(order, products = [], associations = {}) {
  products = Array.isArray(products) ? products.filter(product => product && typeof product === "object") : [];
  const skuText = value => String(value || "").trim().toLocaleLowerCase("pt-BR");
  // O SKU segue o padrão Modelo-Cor-Tamanho (ex.: VST-OLV-M): o modelo é a
  // parte antes do primeiro "-". Um produto cadastrado só pelo modelo casa
  // com qualquer variação dele, e o SKU completo tem prioridade sobre o modelo.
  const skuModel = value => skuText(value).split("-")[0];
  const matches = (order.items || []).map((item, index) => {
    let product = null;
    // Associação manual do usuário tem prioridade sobre qualquer casamento.
    const associatedId = associations && associations[String(index)] ? String(associations[String(index)]) : "";
    if (associatedId) product = products.find(candidate => String(candidate.id || "") === associatedId) || null;
    const sku = skuText(item.sku);
    if (!product && sku) {
      const bySku = products.filter(candidate => skuText(candidate.sku) === sku);
      product = bySku.length === 1 ? bySku[0] : null;
    }
    if (!product && sku) {
      const model = skuModel(sku);
      const byModel = model ? products.filter(candidate => skuText(candidate.sku) && skuModel(candidate.sku) === model) : [];
      product = byModel.length === 1 ? byModel[0] : null;
    }
    if (!product) {
      // Fallback pelo nome/título do anúncio: necessário quando o SKU da
      // planilha é o SKU do marketplace (ex.: Shein), não o SKU do cadastro.
      const title = normalizeText(item.title);
      const byTitle = title ? products.filter(candidate => normalizeText(candidate.name) === title) : [];
      product = byTitle.length === 1 ? byTitle[0] : null;
    }
    return { item, product, costs: product ? costAt(product, order.day) : null };
  });
  const sum = field => matches.length && matches.every(({ item, product, costs }) => product && costs && cents(costs[field]) !== null && Number.isInteger(item.quantity) && item.quantity > 0)
    ? matches.reduce((total, { item, costs }) => total + cents(costs[field]) * item.quantity, 0) : null;
  const effective = matches.find(match => match.costs && match.costs.effectiveFrom);
  return { productCostCents: sum("productCost"), packagingCents: sum("packagingCost"),
    matched: matches.filter(match => match.product).length, items: matches.length,
    noEffectiveCost: matches.some(match => match.product && !match.costs),
    effectiveFrom: effective ? effective.costs.effectiveFrom : null };
}

function feeTiers(profile) {
  if (!Array.isArray(profile?.feeTiers)) return [];
  return profile.feeTiers
    .map(tier => ({
      min: num(tier?.min),
      max: tier?.max === null || tier?.max === undefined || tier?.max === "" ? null : num(tier.max),
      commissionRate: num(tier?.commissionRate, 100) ?? 0,
      fixedFee: num(tier?.fixedFee) ?? 0
    }))
    .filter(tier => tier.min !== null && (tier.max === null || tier.max !== null && tier.max >= tier.min))
    .sort((a, b) => a.min - b.min);
}

function profileEstimates(grossCents, profile, order) {
  const result = { feeCents: null, shippingCents: null, packagingCents: null, taxCents: null, adsCents: null, affiliateCents: null };
  if (!profile || typeof profile !== "object" || !known(grossCents)) return result;
  const grossReais = grossCents / 100;

  // Tarifa do marketplace: comissão + taxa de pagamento + taxa fixa, com
  // faixas por valor da venda quando o perfil as define (mesma regra da
  // calculadora de preços).
  const tiers = feeTiers(profile);
  const transactionRate = num(profile.transactionRate, 100);
  if (tiers.length) {
    const tier = tiers.find(candidate => grossReais >= candidate.min && (candidate.max === null || grossReais <= candidate.max));
    if (tier) result.feeCents = pctOfCents(grossCents, tier.commissionRate + (transactionRate || 0)) + (cents(tier.fixedFee) || 0);
  } else {
    const commissionRate = num(profile.commissionRate, 100);
    const fixedFee = num(profile.fixedFee);
    if (isConfigured(profile, [commissionRate, transactionRate, fixedFee])) {
      result.feeCents = pctOfCents(grossCents, (commissionRate || 0) + (transactionRate || 0)) + (cents(fixedFee) || 0);
    }
  }

  const extraShippingCost = num(profile.extraShippingCost);
  if (isConfigured(profile, [extraShippingCost])) result.shippingCents = cents(extraShippingCost);

  const packagingDefaultCost = num(profile.packagingDefaultCost);
  if (isConfigured(profile, [packagingDefaultCost])) {
    const quantity = (order.items || []).reduce((sum, item) => sum + (Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1), 0) || 1;
    result.packagingCents = (cents(packagingDefaultCost) || 0) * quantity;
  }

  const taxRate = num(profile.taxRate, 100);
  if (isConfigured(profile, [taxRate])) result.taxCents = pctOfCents(grossCents, taxRate);

  const adsRate = num(profile.adsRate, 100);
  const adsFixedFee = num(profile.adsFixedFee);
  if (isConfigured(profile, [adsRate, adsFixedFee])) {
    result.adsCents = pctOfCents(grossCents, adsRate || 0) + (cents(adsFixedFee) || 0);
  }

  const affiliateRate = num(profile.affiliateRate, 100);
  const affiliateFixedFee = num(profile.affiliateFixedFee);
  if (isConfigured(profile, [affiliateRate, affiliateFixedFee])) {
    result.affiliateCents = pctOfCents(grossCents, affiliateRate || 0) + (cents(affiliateFixedFee) || 0);
  }
  return result;
}

/*
 * Lucro de contribuição por pedido, em centavos inteiros.
 *
 * Receita líquida de venda = valor bruto
 *   (-) descontos suportados pelo vendedor (sellerDiscountCents, da planilha)
 *   (-) parcela de produtos de reembolso confirmada (productRefundCents)
 *
 * Lucro de contribuição = receita líquida
 *   (-) tarifa/comissão (com impostos embutidos quando a planilha os combina)
 *   (-) frete pago pelo vendedor (-) custo dos produtos (-) embalagem
 *   (-) impostos (quando não embutidos na tarifa) (-) ads (-) afiliados
 *   (-) outras despesas (+) créditos/bônus do marketplace e receita de envio
 *
 * Os créditos NÃO entram na receita líquida (não são venda de produto), por
 * isso não inflam o denominador da margem. Tarifas já incluem os impostos
 * quando taxIncludedInFee — nesse caso imposto = 0 conhecido, sem somar a
 * estimativa do perfil (evita desconto em dobro).
 * Margem (%) = lucro de contribuição / receita líquida x 100.
 */
function calculate(order, financial = {}, settings = {}, products = [], profile = null) {
  const catalog = catalogCosts(order, products, settings.itemAssociations || {});
  const estimates = profileEstimates(order?.grossCents, profile, order || {});
  const choose = (field, fallback) => known(settings[field]) ? settings[field] : known(fallback) ? fallback : null;
  const billingFee = known(financial.billing?.saleFeeCents) ? financial.billing.saleFeeCents : null;
  const sheetFee = billingFee !== null ? billingFee : known(order.saleFeeCents) ? order.saleFeeCents : null;
  const sheetShipping = known(financial.shipping?.costCents) ? financial.shipping.costCents : null;
  const taxIncludedInFee = order.taxIncludedInFee === true;
  // Flex do Mercado Livre: se a planilha traz frete zerado, vale o valor do
  // Flex configurado (apenas para pedidos do Mercado Livre).
  const flexShippingCents = isMercadoLivre(order) ? cents(num(profile?.flexShippingCost)) : null;
  const costs = {
    feeCents: choose("feeOverrideCents", sheetFee ?? estimates.feeCents),
    shippingCents: choose("shippingOverrideCents",
      sheetShipping !== null && sheetShipping !== 0 ? sheetShipping
        : sheetShipping === 0 && flexShippingCents > 0 ? flexShippingCents
          : sheetShipping ?? estimates.shippingCents),
    productCostCents: choose("productCostCents", catalog.productCostCents),
    packagingCents: choose("packagingCents", catalog.packagingCents ?? estimates.packagingCents),
    taxCents: choose("taxCents", known(order.taxCents) ? order.taxCents : taxIncludedInFee ? 0 : estimates.taxCents),
    // Outros custos, ads e afiliados: sem valor informado, custam zero e
    // não penduram o cálculo (ads/afiliados entram quando configurados).
    otherCents: choose("otherCents", 0),
    adsCents: choose("adsCents", estimates.adsCents ?? 0),
    affiliateCents: choose("affiliateCents", estimates.affiliateCents ?? 0),
    productRefundCents: choose("productRefundCents", order.refundsKnown && order.refundedCents === 0 ? 0 : null)
  };
  const selected = new Set(settings.includedChargeIds || []);
  const charges = financial.billing?.charges || [];
  const included = charges.filter(charge => selected.has(charge.id) && charge.selectable);
  const extraCents = included.reduce((sum, charge) => sum + charge.signedCents, 0);
  const missing = Object.entries(costs).filter(([, value]) => value === null).map(([field]) => field);
  // A conferência manual (settings.reviewed) é apenas uma marcação no
  // detalhe: com todos os custos monetários conhecidos, o lucro aparece
  // sem exigir abrir e salvar cada pedido.
  if (included.length !== selected.size) missing.push("charges");
  // Devolução em andamento (a caminho, em preparação, em revisão): o desfecho
  // ainda não é conhecido, então o pedido aguarda apuração mesmo com custos.
  if (order.returnState === "in_progress") missing.push("returnInProgress");
  const eligible = order.status === "paid" && order.currency === "BRL" && known(order.grossCents);
  const sellerDiscountCents = known(order.sellerDiscountCents) ? order.sellerDiscountCents : 0;
  const marketplaceCreditCents = known(order.marketplaceCreditCents) ? order.marketplaceCreditCents : 0;
  const shippingRevenueCents = known(order.shippingRevenueCents) ? order.shippingRevenueCents : 0;
  const creditCents = marketplaceCreditCents + shippingRevenueCents;
  const confirmedRefundCents = known(costs.productRefundCents) ? costs.productRefundCents : 0;
  const netRevenueCents = known(order.grossCents) ? order.grossCents - sellerDiscountCents - confirmedRefundCents : null;
  const knownCostsCents = Object.values(costs).reduce((sum, value) => sum + (value || 0), 0) + extraCents;
  const ready = eligible && !missing.length;
  const resultCents = ready ? order.grossCents - sellerDiscountCents - knownCostsCents + creditCents : null;
  const marginGoalPercent = num(profile?.marginGoalPercent, 100);
  const marginPercent = resultCents !== null && netRevenueCents > 0 ? resultCents / netRevenueCents * 100 : null;
  const sources = {
    fee: known(settings.feeOverrideCents) ? "manual" : billingFee !== null ? "billing" : known(order.saleFeeCents) ? "order" : estimates.feeCents !== null ? "platform" : "none",
    shipping: known(settings.shippingOverrideCents) ? "manual" : sheetShipping === 0 && flexShippingCents > 0 ? "flex" : sheetShipping !== null ? (financial.shipping?.allocated ? "allocated" : "shipment") : estimates.shippingCents !== null ? "platform" : "none",
    product: known(settings.productCostCents) ? "manual" : catalog.productCostCents !== null ? "sku" : "none",
    packaging: known(settings.packagingCents) ? "manual" : catalog.packagingCents !== null ? "sku" : estimates.packagingCents !== null ? "platform" : "none",
    tax: known(settings.taxCents) ? "manual" : known(order.taxCents) ? "order" : taxIncludedInFee ? "included-in-fee" : estimates.taxCents !== null ? "platform" : "none",
    ads: known(settings.adsCents) ? "manual" : estimates.adsCents !== null ? "platform" : "none",
    affiliate: known(settings.affiliateCents) ? "manual" : estimates.affiliateCents !== null ? "platform" : "none",
    discount: known(order.sellerDiscountCents) && order.sellerDiscountCents > 0 ? "order" : "none",
    credit: creditCents > 0 ? "order" : "none"
  };
  return { costs, catalog, extraCents, knownCostsCents, ready, missing, eligible, reviewed: settings.reviewed === true,
    profitCents: resultCents, marginPercent, netRevenueCents, sellerDiscountCents,
    creditCents, marketplaceCreditCents, shippingRevenueCents,
    goalPercent: marginGoalPercent, belowGoal: ready && marginPercent !== null && marginGoalPercent !== null && marginPercent < marginGoalPercent,
    estimated: ready && (financial.billing?.status !== "available" || !known(financial.billing?.saleFeeCents) || financial.shipping?.allocated === true || Object.values(sources).includes("platform")),
    sources };
}
module.exports = { calculate, COST_FIELDS, known, cents };
