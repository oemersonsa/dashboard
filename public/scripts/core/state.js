import {
  STORAGE_KEY, STORAGE_BACKUP_KEY, AUTH_STORAGE_KEY,
  ALL_MONTHS, BRAND_COLORS, LEGACY_PLATFORM_PRESETS,
  LEGACY_PLATFORM_KEY_ALIASES, PRICING_DEFAULTS, getPlatformBrandColor
} from "./constants.js";
import { slugify } from "./format.js";
import { loadSession } from "./api.js";
import { normalizeTab } from "./navigation.js";

function clone(v) { return JSON.parse(JSON.stringify(v)); }

export const state = loadState();

function getDefaultMonth() { return ALL_MONTHS[new Date().getMonth()]; }
function getCurrentYear() { return new Date().getFullYear(); }

export function formatPeriodKey(month, year = getCurrentYear()) {
  return `${year}-${normalizeMonthName(month)}`;
}

export function parsePeriodKey(period) {
  const raw = String(period || "").trim();
  const fallbackMonth = getDefaultMonth();
  const fallbackYear = getCurrentYear();
  if (!raw) return { year: fallbackYear, month: fallbackMonth, key: formatPeriodKey(fallbackMonth, fallbackYear) };
  const yf = raw.match(/^(\d{4})[-_\s/]+(.+)$/);
  const yl = raw.match(/^(.+?)[-_\s/]+(\d{4})$/);
  const year = Number(yf?.[1] || yl?.[2] || fallbackYear);
  const monthPart = yf?.[2] || yl?.[1] || raw;
  const month = normalizeMonthName(monthPart);
  return { year, month, key: formatPeriodKey(month, year) };
}

export function normalizePeriodKey(p) { return parsePeriodKey(p).key; }
export function getPeriodMonth(p) { return parsePeriodKey(p).month; }
export function getPeriodYear(p) { return parsePeriodKey(p).year; }
export function getPeriodLabel(p) {
  const x = parsePeriodKey(p);
  // A chave interna é "Marco" (legado); a exibição usa a forma correta.
  return `${x.month === "Marco" ? "Março" : x.month} ${x.year}`;
}

export function sortPeriodKeys(periods) {
  return [...periods].sort((a, b) => {
    const pa = parsePeriodKey(a);
    const pb = parsePeriodKey(b);
    if (pa.year !== pb.year) return pa.year - pb.year;
    return ALL_MONTHS.indexOf(pa.month) - ALL_MONTHS.indexOf(pb.month);
  });
}

/* Quantidade de dias do mês de um período (ex.: "2026-Fevereiro" → 28/29). */
export function getMonthDays(month) {
  const period = parsePeriodKey(month);
  const index = ALL_MONTHS.indexOf(period.month);
  if (index < 0) return 30;
  return new Date(period.year, index + 1, 0).getDate();
}

/* Chave de período de uma data de calendário (ex.: Date → "2026-Setembro"). */
export function periodKeyForDate(date = new Date()) {
  return formatPeriodKey(ALL_MONTHS[date.getMonth()], date.getFullYear());
}

/* Plataformas visíveis: canais arquivados mantêm o histórico, mas saem da UI. */
export function activePlatforms(stateData = state) {
  return (stateData.platforms || []).filter((platform) => !platform.archived);
}

export function getAvailablePeriods() {
  return sortPeriodKeys([...new Set([...(state.periods || []), ...Object.keys(state.db), state.currentMonth].filter(Boolean))]);
}

export function normalizeMonthName(month) {
  const raw = String(month || "").trim();
  if (!raw) return getDefaultMonth();
  const normalized = raw
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "").toLowerCase();
  const matched = ALL_MONTHS.find((m) =>
    m.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === normalized
  );
  return matched || getDefaultMonth();
}

export function canonicalizePlatformKey(value) {
  const n = slugify(value);
  return LEGACY_PLATFORM_KEY_ALIASES[n] || n;
}

function getPlatformKeyCandidates(platformOrKey) {
  const rawKey = typeof platformOrKey === "string" ? platformOrKey : platformOrKey?.key;
  const rawName = typeof platformOrKey === "string" ? "" : platformOrKey?.name;
  const canonicalKey = canonicalizePlatformKey(rawKey || rawName);
  const candidates = new Set([canonicalKey]);
  Object.entries(LEGACY_PLATFORM_KEY_ALIASES).forEach(([alias, target]) => {
    if (target === canonicalKey) candidates.add(alias);
  });
  const nName = slugify(rawName);
  if (nName) candidates.add(nName);
  return [...candidates].filter(Boolean);
}

export function normalizePlatform(platform = {}, index = 0) {
  const name = String(platform.name || "").trim();
  const short = String(platform.icon || platform.short || name.slice(0, 2) || `P${index + 1}`)
    .trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  const nc = String(platform.color || "").trim();
  const brandColor = getPlatformBrandColor(platform);
  const color = brandColor || (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(nc)
    ? nc : BRAND_COLORS[index % BRAND_COLORS.length]);
  return {
    key: String(canonicalizePlatformKey(platform.key || name || `plataforma-${index + 1}`)).slice(0, 30) || `plataforma-${index + 1}`,
    name: name || `Plataforma ${index + 1}`,
    color, icon: short || `P${index + 1}`,
    iconText: platform.iconText || "#ffffff",
    archived: Boolean(platform.archived)
  };
}

function inferPlatformsFromLegacyData(data) {
  const keySet = new Set();
  Object.values(data || {}).forEach((md) => {
    (md?.days || []).forEach((day) => {
      Object.keys(day || {}).forEach((key) => { if (key !== "d") keySet.add(key.replace(/^(orders_|refunds_)/, "")); });
    });
    Object.keys(md?.returns || {}).forEach((key) => keySet.add(key));
  });
  return [...keySet].map((key, i) => {
    const preset = LEGACY_PLATFORM_PRESETS[key] || {};
    return normalizePlatform({
      key, name: preset.name || key.toUpperCase(),
      icon: preset.icon || key.toUpperCase().slice(0, 2),
      color: preset.color || BRAND_COLORS[i % BRAND_COLORS.length],
      iconText: preset.iconText || "#ffffff"
    }, i);
  });
}

function defaultState() {
  return {
    auth: null, platforms: [], db: {},
    goals: {},   
    currentMonth: formatPeriodKey(getDefaultMonth(), getCurrentYear()),
    pricing: clone(PRICING_DEFAULTS), 
    currentScreen: "dashboard",
    activeTab: "overview"  
  };
}

function normalizeAuth(auth) {
  const username = String(auth?.username || "").trim();
  if (!username) return null;
  const provider = auth?.provider === "google" ? "local" : (auth?.provider || "local");
  return { provider, username, password: String(auth.password || "") };
}

// Custos opcionais do perfil da plataforma (embalagem padrão, ads, afiliados
// e imposto usados em Pedidos e margens): null = não configurado, para não
// transformar custo desconhecido em zero.
function safeNullableNonNegative(value, max = Infinity) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(0, number)) : null;
}

export function normalizePricingProfile(platform, profile = {}, presetMap) {
  const preset = presetMap[slugify(platform?.name)] || {};
  const isCustom = profile.sourceType === "custom";
  const source = isCustom ? profile : { ...profile, ...preset };
  return {
    commissionRate: safeNonNegative(source.commissionRate),
    transactionRate: safeNonNegative(source.transactionRate),
    fixedFee: safeNonNegative(source.fixedFee),
    extraShippingCost: safeNonNegative(source.extraShippingCost),
    flexShippingCost: safeNullableNonNegative(source.flexShippingCost),
    sellerDiscountRate: Math.min(99.9, safeNonNegative(source.sellerDiscountRate)),
    feeTiers: normalizeFeeTiers(source.feeTiers),
    packagingDefaultCost: safeNullableNonNegative(source.packagingDefaultCost),
    adsRate: safeNullableNonNegative(source.adsRate, 100),
    adsFixedFee: safeNullableNonNegative(source.adsFixedFee),
    affiliateRate: safeNullableNonNegative(source.affiliateRate, 100),
    affiliateFixedFee: safeNullableNonNegative(source.affiliateFixedFee),
    taxRate: safeNullableNonNegative(source.taxRate, 100),
    marginGoalPercent: safeNullableNonNegative(source.marginGoalPercent, 100),
    sourceType: String(source.sourceType || "custom"),
    note: String(source.note || "Informe as taxas da sua conta e revise as condições antes de publicar."),
    sourceUrl: String(source.sourceUrl || ""),
    lastReviewedAt: String(source.lastReviewedAt || "")
  };
}

function normalizeFeeTiers(tiers = []) {
  if (!Array.isArray(tiers)) return [];
  return tiers.map((t) => ({
    min: safeNonNegative(t.min),
    max: t.max === null || t.max === undefined || t.max === "" ? null : safeNonNegative(t.max),
    commissionRate: safeNonNegative(t.commissionRate),
    fixedFee: safeNonNegative(t.fixedFee)
  })).filter((t) => Number.isFinite(t.min) && (t.max === null || Number.isFinite(t.max)) && Number.isFinite(t.commissionRate) && Number.isFinite(t.fixedFee))
    .sort((a, b) => a.min - b.min);
}

function safeNonNegative(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

function normalizeCostHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((entry) => entry && typeof entry === "object" && /^\d{4}-\d{2}-\d{2}$/.test(entry.effectiveFrom || ""))
    .map((entry) => ({
      effectiveFrom: entry.effectiveFrom,
      productCost: safeNonNegative(entry.productCost),
      packagingCost: safeNonNegative(entry.packagingCost)
    }))
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))
    .slice(0, 50);
}

function normalizePricing(pricing = {}, platforms, presetMap) {
  const rawProducts = Array.isArray(pricing.products) ? pricing.products : [];
  const products = rawProducts.filter((product) => product && typeof product === "object").map((product, index) => ({
    id: String(product.id || `produto-${index + 1}`),
    name: String(product.name || `Produto ${index + 1}`).slice(0, 80),
    sku: String(product.sku || "").slice(0, 40),
    productCost: safeNonNegative(product.productCost),
    packagingCost: safeNonNegative(product.packagingCost),
    costHistory: normalizeCostHistory(product.costHistory),
    extraCost: safeNonNegative(product.extraCost),
    shippingSubsidy: safeNonNegative(product.shippingSubsidy),
    taxRate: Math.min(100, safeNonNegative(product.taxRate)),
    returnReserveRate: Math.min(100, safeNonNegative(product.returnReserveRate)),
    manualPrice: safeNonNegative(product.manualPrice)
  }));
  if (!products.length) {
    products.push({
      id: "produto-principal",
      name: "Produto principal",
      sku: "",
      productCost: safeNonNegative(pricing.productCost),
      packagingCost: safeNonNegative(pricing.packagingCost),
      costHistory: [],
      extraCost: safeNonNegative(pricing.extraCost),
      shippingSubsidy: safeNonNegative(pricing.shippingSubsidy),
      taxRate: Math.min(100, safeNonNegative(pricing.taxRate)),
      returnReserveRate: Math.min(100, safeNonNegative(pricing.returnReserveRate)),
      manualPrice: safeNonNegative(pricing.manualPrice)
    });
  }
  const activeProductId = products.some((product) => product.id === pricing.activeProductId)
    ? pricing.activeProductId : products[0].id;
  const activeProduct = products.find((product) => product.id === activeProductId);
  const next = {
    productCost: activeProduct.productCost,
    packagingCost: activeProduct.packagingCost,
    extraCost: activeProduct.extraCost,
    shippingSubsidy: activeProduct.shippingSubsidy,
    taxRate: activeProduct.taxRate,
    returnReserveRate: activeProduct.returnReserveRate,
    targetMargin: Math.min(99, safeNonNegative(pricing.targetMargin)),
    targetProfit: safeNonNegative(pricing.targetProfit),
    manualPrice: activeProduct.manualPrice,
    mode: pricing.mode === "profit" ? "profit" : "margin",
    profiles: {},
    products,
    activeProductId
  };
  platforms.forEach((p) => {
    next.profiles[p.key] = normalizePricingProfile(p, pricing.profiles?.[p.key] || {}, presetMap);
  });
  return next;
}

function normalizeDay(day = {}, platforms) {
  const n = { d: day.d || "" };
  const legacyOrders = Math.max(0, Math.round(Number(day.orders ?? day.pedidos ?? 0)));
  const hasAnyPO = platforms.some((p) => getPlatformKeyCandidates(p).some((c) => Number(day[`orders_${c}`] || 0) > 0));
  const firstActive = platforms.find((p) => getPlatformKeyCandidates(p).some((c) => Number(day[c] || 0) > 0)) || platforms[0];
  platforms.forEach((p) => {
    const kc = getPlatformKeyCandidates(p);
    n[p.key] = kc.reduce((s, c) => s + Number(day[c] || 0), 0);
    const ok = `orders_${p.key}`;
    let ov = kc.reduce((s, c) => s + Math.max(0, Math.round(Number(day[`orders_${c}`] || 0))), 0);
    if (!hasAnyPO && legacyOrders > 0 && firstActive && p.key === firstActive.key) ov = legacyOrders;
    n[ok] = ov;
    const refunds = kc.reduce((sum, key) => sum + Number(day[`refunds_${key}`] || 0), 0);
    if (refunds > 0) n[`refunds_${p.key}`] = refunds;
  });
  return n;
}

function sortDays(days) {
  return [...days].sort((a, b) => {
    const [da, ma] = (a.d || "").split("/").map(Number);
    const [db, mb] = (b.d || "").split("/").map(Number);
    if (ma !== mb) return ma - mb;
    return da - db;
  });
}

export function normalizeMonthData(monthData = {}, platforms) {
  const raw = Array.isArray(monthData.days) ? monthData.days : [];
  const days = raw.map((d) => normalizeDay(d, platforms));
  const returns = {};
  platforms.forEach((p) => {
    const kc = getPlatformKeyCandidates(p);
    returns[p.key] = kc.reduce((s, c) => s + Number((monthData.returns || {})[c] || 0), 0);
  });
  return { days: sortDays(days), returns };
}

export function normalizeState(raw, presetMap) {
  const base = defaultState();
  const rawDb = raw?.db || {};
  const npl = Array.isArray(raw?.platforms) && raw.platforms.length
    ? raw.platforms.map((p, i) => normalizePlatform(p, i))
    : inferPlatformsFromLegacyData(rawDb);
  const next = {
    auth: normalizeAuth(raw?.auth),
    platforms: npl, db: {},
    currentMonth: normalizePeriodKey(raw?.currentMonth || base.currentMonth),
    pricing: clone(PRICING_DEFAULTS),
    currentScreen: raw?.currentScreen === "hub" ? "dashboard" : raw?.currentScreen || "dashboard"
  };
  const goals = {};
  const rawGoals = raw?.goals || {};
  Object.entries(rawGoals).forEach(([month, value]) => {
    const target = Number(value?.target ?? value ?? 0);
    if (Number.isFinite(target) && target > 0) {
      goals[month] = { target };
    }
  });
  next.goals = goals; 
  Object.keys(rawDb).forEach((m) => {
    const nm = normalizePeriodKey(m);
    next.db[nm] = rawDb[m];
  });
  if (!next.platforms.length && !Object.keys(next.db).length) {
    next.db = {};
  } else {
    Object.keys(next.db).forEach((m) => {
      next.db[m] = normalizeMonthData(next.db[m], next.platforms);
    });
    if (!next.db[next.currentMonth]) {
      const months = sortPeriodKeys(Object.keys(next.db));
      next.currentMonth = months[months.length - 1] || base.currentMonth;
    }
  }
  next.pricing = normalizePricing(raw?.pricing || base.pricing, next.platforms, presetMap);
  const normalizedTab = normalizeTab(raw?.activeTab);
  next.activeTab = ["overview", "analytics", "entries", "projection", "orders"].includes(normalizedTab)
    ? normalizedTab
    : "overview";
  return next;
}

function loadState() {
   if (typeof localStorage === "undefined") {
    return defaultState();
  }
  try {
    const authRaw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (authRaw) {
      const parsed = JSON.parse(authRaw);
      const next = defaultState();
      next.auth = normalizeAuth(parsed.auth);
      next.currentScreen = parsed.currentScreen === "hub" ? "dashboard" : parsed.currentScreen || "dashboard";
      return next;
    }
    const raw = localStorage.getItem(AUTH_STORAGE_KEY)
      || localStorage.getItem(STORAGE_KEY)
      || localStorage.getItem(STORAGE_BACKUP_KEY);
    if (!raw) return defaultState();
    return { ...defaultState(), ...JSON.parse(raw) };
  } catch (e) {
    console.error("Falha ao carregar state:", e);
    return defaultState();
  }
}

export function saveState(options = {}) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({
    auth: state.auth, currentScreen: state.currentScreen
  }));
  if (!options.localOnly) {
    window.dispatchEvent(new CustomEvent("dashboard:save-request"));
  }
}

export function saveNavigation() {
  const username = loadSession()?.username;
  if (username) localStorage.setItem(`dashboard-navigation-v1:${username}`, JSON.stringify({
    currentMonth: state.currentMonth, currentScreen: state.currentScreen, activeTab: state.activeTab
  }));
}

export function loadNavigation() {
  try { return JSON.parse(localStorage.getItem(`dashboard-navigation-v1:${loadSession()?.username}`) || "{}"); }
  catch { return {}; }
}

export function getBusinessSnapshot() {
  return {
    platforms: state.platforms,
    db: state.db,
    goals: state.goals || {},  
    currentMonth: state.currentMonth,
    currentScreen: state.currentScreen,
    activeTab: state.activeTab || "overview",
    pricing: state.pricing
  };
}

/* ═══ Helpers de meta ═══ */
export function getGoal(month) {
  return state.goals?.[month]?.target || 0;
}

export function setGoal(month, target) {
  const t = Number(target || 0);
  if (!state.goals) state.goals = {};
  if (!Number.isFinite(t) || t <= 0) {
    delete state.goals[month];
  } else {
    state.goals[month] = { target: t };
  }
  saveState();
}
