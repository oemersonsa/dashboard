import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.js"],
    exclude: ["tests/e2e/**", "node_modules/**"],
    // Cada arquivo roda em processo próprio (bancos de teste isolados)
    pool: "forks",
    fileParallelism: false,
    coverage: {
      provider: "v8",
      include: [
        "public/scripts/features/**/*.calc.{js,mjs}",
        "public/scripts/core/sync.js",
        "public/scripts/features/backup/backup.validation.js",
        "src/**/*.js"
      ],
      exclude: ["src/db/migrations/**", "src/main/**"],
      reporter: ["text", "html", "json-summary"],
      thresholds: { lines: 80, statements: 80, functions: 75, branches: 65 }
    }
  }
});
