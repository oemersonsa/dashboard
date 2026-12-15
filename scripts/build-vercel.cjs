/* Deploy da Vercel: o build canônico (que já regenera os vendors) gera dist/. */
require("./build.cjs");
console.log("Interface pronta em dist/ para a CDN da Vercel.");
