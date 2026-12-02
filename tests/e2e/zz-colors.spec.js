import { test } from "@playwright/test";

test("sample marketplace logo colors", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const keys = ["mercado-livre", "shopee", "amazon", "shein", "magalu", "nuvem-shop", "tiktok", "kwai"];
    const out = {};
    for (const key of keys) {
      const img = new Image();
      img.src = `/assets/marketplaces/${key}.png`;
      await img.decode().catch(() => {});
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const counts = new Map();
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 180) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const key2 = `${r >> 5}-${g >> 5}-${b >> 5}`;
        const entry = counts.get(key2) || { n: 0, r: 0, g: 0, b: 0 };
        entry.n += 1; entry.r += r; entry.g += g; entry.b += b;
        counts.set(key2, entry);
      }
      const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((e) => {
        const hex = "#" + [e.r / e.n, e.g / e.n, e.b / e.n].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
        return `${hex} (${e.n})`;
      });
      out[key] = { size: [img.naturalWidth, img.naturalHeight], top };
    }
    return out;
  });
  console.log("COLORS", JSON.stringify(result, null, 1));
});
