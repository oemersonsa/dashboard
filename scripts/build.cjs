const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { execFileSync } = require("child_process");

// Fonte única dos vendors: sempre regenera a partir de node_modules antes
// de copiar public/ (evita drift entre npm e public/vendor commitado).
execFileSync(process.execPath, [path.join(__dirname, "vendor.cjs")], { stdio: "inherit" });

const publicDir = path.resolve(__dirname, "../public");
const output = path.resolve(__dirname, "../dist");

/* ═══ CSS: resolve @import url(...) e gera um arquivo único com hash ═══ */
function css(file, seen = new Set()) {
  if (seen.has(file)) throw new Error(`CSS import circular: ${file}`);
  const next = new Set(seen).add(file);
  return fs.readFileSync(file, "utf8").replace(/@import\s+url\(["']([^"']+)["']\);/g, (_, target) => css(path.resolve(path.dirname(file), target), next));
}

const styles = css(path.join(publicDir, "styles/main.css"));
const hash = crypto.createHash("sha256").update(styles).digest("hex").slice(0, 12);
const name = `app.${hash}.css`;

/* ═══ Saída única em dist/ ═══ */
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(path.join(output, "compiled"), { recursive: true });
fs.writeFileSync(path.join(output, "compiled", name), styles);
fs.writeFileSync(path.join(output, "compiled", "manifest.json"), JSON.stringify({ styles: `/compiled/${name}` }));

// Copia os estáticos do app sem artefatos gerados (compiled/, .gz, .br).
fs.cpSync(publicDir, output, {
  recursive: true,
  filter: (source) => {
    const relative = path.relative(publicDir, source);
    if (relative === "") return true;
    if (relative === "compiled" || relative.startsWith(`compiled${path.sep}`)) return false;
    return !/\.(br|gz)$/.test(source);
  }
});

fs.writeFileSync(
  path.join(output, "index.html"),
  fs.readFileSync(path.join(publicDir, "index.html"), "utf8").replace("/styles/main.css", `/compiled/${name}`)
);

// Comprime os recursos grandes para o servidor e a CDN (etag/negociação em static.js).
function compress(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) compress(file);
    else if (/\.(html|css|m?js|json|svg)$/.test(entry.name)) {
      const data = fs.readFileSync(file);
      if (data.length < 1024) continue;
      fs.writeFileSync(`${file}.gz`, zlib.gzipSync(data));
      fs.writeFileSync(`${file}.br`, zlib.brotliCompressSync(data));
    }
  }
}
compress(output);

console.log(`Build em dist/: ${name} e recursos comprimidos.`);
