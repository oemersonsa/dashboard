// public/scripts/ui/charts.js
import { getPlatformBrandColor } from "../core/constants.js";
import { alphaColor, hexToRgb } from "../core/format.js";

function lightenHex(color, ratio) {
  const rgb = hexToRgb(color);
  if (!rgb) return color;
  const mix = (value) => Math.round(value + (255 - value) * ratio);
  const hex = (value) => value.toString(16).padStart(2, "0");
  return `#${hex(mix(rgb.r))}${hex(mix(rgb.g))}${hex(mix(rgb.b))}`;
}

/**
 * Plugin do Chart.js que aplica o acabamento de "pílula de vidro" nas
 * barras: brilho especular no topo e sombra suave na base. É desenhado
 * por cima das barras (não mexe no layout nem no redimensionamento) e
 * só atua quando um dos temas liquid glass está ativo.
 */
export const glassBarsPlugin = {
  id: "glassBars",
  afterDatasetsDraw(chart) {
    const skin = document.documentElement.dataset.theme || "";
    if (!skin.startsWith("liquid")) return;
    const { ctx } = chart;
    if (!ctx) return;

    ctx.save();
    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (dataset.type === "line") return;
      const meta = chart.getDatasetMeta(datasetIndex);
      if (!meta || meta.hidden) return;
      meta.data.forEach((element) => {
        if (!element || element.skip) return;
        const width = Number(element.width || 0);
        const top = Math.min(Number(element.y), Number(element.base));
        const height = Math.abs(Number(element.base) - Number(element.y));
        if (!(width > 0) || !(height > 0)) return;

        const left = element.x - width / 2;
        const radius = Math.min(width / 2, height / 2, 6);

        ctx.save();
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(left, top, width, height, radius);
        } else {
          ctx.rect(left, top, width, height);
        }
        ctx.clip();

        const sheen = ctx.createLinearGradient(0, top, 0, top + height);
        sheen.addColorStop(0, "rgba(255, 255, 255, 0.62)");
        sheen.addColorStop(0.34, "rgba(255, 255, 255, 0.18)");
        sheen.addColorStop(0.58, "rgba(255, 255, 255, 0.02)");
        sheen.addColorStop(0.79, "rgba(0, 0, 0, 0.04)");
        sheen.addColorStop(1, "rgba(0, 0, 0, 0.24)");
        ctx.fillStyle = sheen;
        ctx.fillRect(left, top, width, height);
        ctx.restore();
      });
    });
    ctx.restore();
  }
};

/**
 * Retorna a cor visível da plataforma respeitando o tema atual.
 * Quando o marketplace é reconhecido, usa a cor do ícone/logo.
 * Se a cor for muito escura no tema dark, clareia mantendo o matiz.
 * Se `alpha` for passado, retorna rgba.
 */
export function getPlatformVisualColor(platform, alpha = null) {
  const base = getPlatformBrandColor(platform) || platform?.color || "#2563eb";
  const isDark = document.body.classList.contains("dark-theme");
  const rgb = hexToRgb(base);
  const brightness = rgb
    ? ((rgb.r * 299) + (rgb.g * 587) + (rgb.b * 114)) / 1000
    : 255;

  const visibleBase = isDark && brightness < 72 ? lightenHex(base, 0.55) : base;
  return alpha === null ? visibleBase : alphaColor(visibleBase, alpha);
}

/**
 * Cor legível para texto (contraste garantido).
 */
export function getReadablePlatformColor(color) {
  const rgb = hexToRgb(color);
  if (!rgb) return color;
  const isDark = document.body.classList.contains("dark-theme");
  const brightness = ((rgb.r * 299) + (rgb.g * 587) + (rgb.b * 114)) / 1000;
  if (isDark && brightness < 72) return "#f3f4f6";
  if (!isDark && brightness > 225) return "#111827";
  return color;
}

/**
 * Retorna objeto com base, texto e tons suaves.
 */
export function getPlatformTone(platform) {
  const base = getPlatformVisualColor(platform);
  const isDark = document.body.classList.contains("dark-theme");
  return {
    base,
    text: getReadablePlatformColor(base),
    softBg: alphaColor(base, isDark ? 0.18 : 0.12),
    softBorder: alphaColor(base, isDark ? 0.34 : 0.2)
  };
}