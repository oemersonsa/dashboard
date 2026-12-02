/* Deploy da Vercel: o build canônico já gera dist/ completo. */
require("./vendor.cjs");
require("./build.cjs");
console.log("Interface pronta em dist/ para a CDN da Vercel.");
