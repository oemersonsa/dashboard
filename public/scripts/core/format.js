import { DASH_HTML } from "./constants.js";

export const R = (v) => "R$ " + Number(v || 0).toLocaleString("pt-BR", {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});

export const RS = (v) => {
  const value = Number(v || 0);
  const digits = Number.isInteger(value)
    ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return "R$ " + value.toLocaleString("pt-BR", digits);
};

export const escapeHtml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const escapeAttribute = (value) => escapeHtml(value).replace(/`/g, "&#96;");

export function parseMoney(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const raw = String(value ?? "").trim().replace(/^R\$\s*/, "").replace(/\s/g, "");
  if (!raw) return 0;
  let normalized = raw;
  if (raw.includes(",")) {
    if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(raw)) return NaN;
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(raw)) {
    normalized = raw.replace(/\./g, "");
  } else if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw)) return NaN;
  const number = Number(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : NaN;
}

export const slugify = (value) =>
  String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function hexToRgb(color) {
  const raw = String(color || "").trim().replace(/^#/, "");
  // Aceita 3 ou 6 dígitos hexadecimais
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return null;

  const full = raw.length === 3
    ? raw.split("").map((c) => c + c).join("")
    : raw;

  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return null;

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

export function alphaColor(color, alpha) {
  const rgb = hexToRgb(color);
  if (!rgb) return color;
  const a = Math.max(0, Math.min(1, Number(alpha) || 0));
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
}

/* Percentual formatado em pt-BR (1 casa, vírgula decimal). */
export function percentBR(value, digits = 1) {
  return Number(value || 0).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/* Varição percentual em relação ao período anterior.
   `reverse` inverte a leitura de "bom/ruim" (ex.: devoluções menores = melhor). */
export function varH(current, previous, reverse = false) {
  if (previous === null || previous === undefined || previous === 0) return DASH_HTML;
  const diff = ((current - previous) / previous) * 100;
  const increased = diff >= 0;
  const good = reverse ? diff < 0 : diff >= 0;
  const cls = good ? "up" : "down";
  const arrow = increased ? "↑" : "↓";
  return `<span class="${cls}">${arrow} ${percentBR(Math.abs(diff))}%</span>`;
}

export function formatSavedAt(v) {  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
  });
}
