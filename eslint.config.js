import { defineConfig } from "eslint/config";
import js from "@eslint/js";

const browserGlobals = {
  window: "readonly", document: "readonly", navigator: "readonly",
  localStorage: "readonly", sessionStorage: "readonly",
  location: "readonly", history: "readonly",
  fetch: "readonly", console: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly",
  requestAnimationFrame: "readonly", cancelAnimationFrame: "readonly",
  MutationObserver: "readonly", ResizeObserver: "readonly", IntersectionObserver: "readonly",
  Worker: "readonly", URL: "readonly", URLSearchParams: "readonly", Blob: "readonly",
  FileReader: "readonly", FormData: "readonly", Headers: "readonly", Request: "readonly", Response: "readonly",
  AbortController: "readonly", AbortSignal: "readonly",
  CustomEvent: "readonly", Event: "readonly", MouseEvent: "readonly", KeyboardEvent: "readonly",
  getComputedStyle: "readonly", alert: "readonly", confirm: "readonly", prompt: "readonly",
  btoa: "readonly", atob: "readonly", crypto: "readonly",
  Chart: "readonly", XLSX: "readonly", html2canvas: "readonly",
  Intl: "readonly", JSON: "readonly", Math: "readonly", Date: "readonly", Number: "readonly",
  String: "readonly", Boolean: "readonly", Array: "readonly", Object: "readonly", Map: "readonly", Set: "readonly",
  Promise: "readonly", Symbol: "readonly", Error: "readonly", TypeError: "readonly", RangeError: "readonly",
  Reflect: "readonly", Proxy: "readonly", WeakMap: "readonly", WeakSet: "readonly",
  parseInt: "readonly", parseFloat: "readonly", isNaN: "readonly", isFinite: "readonly",
  encodeURIComponent: "readonly", decodeURIComponent: "readonly", encodeURI: "readonly", decodeURI: "readonly",
  structuredClone: "readonly", queueMicrotask: "readonly", matchMedia: "readonly", CSS: "readonly",
  TextDecoder: "readonly", TextEncoder: "readonly", Image: "readonly", Option: "readonly",
  self: "readonly", importScripts: "readonly", postMessage: "readonly", onmessage: "writable"
};

const nodeGlobals = {
  process: "readonly", console: "readonly", Buffer: "readonly",
  __dirname: "readonly", __filename: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly",
  URL: "readonly", URLSearchParams: "readonly", AbortSignal: "readonly", AbortController: "readonly",
  fetch: "readonly", Response: "readonly"
};

export default defineConfig([
  { ignores: ["node_modules/**", "dist/**", "public/vendor/**", "public/compiled/**", "coverage/**", "test-results/**"] },
  js.configs.recommended,
  {
    files: ["src/**/*.js", "api/**/*.js", "scripts/**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: nodeGlobals },
    rules: { "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }], "no-empty": ["error", { allowEmptyCatch: true }] }
  },
  {
    files: ["public/scripts/**/*.js", "public/scripts/**/*.mjs"],
    languageOptions: { sourceType: "module", globals: browserGlobals },
    rules: { "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }], "no-empty": ["error", { allowEmptyCatch: true }] }
  }
]);
