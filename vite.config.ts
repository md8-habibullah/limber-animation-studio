import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative addresses, so the built app also works in a folder of a site.
  base: "./",
  server: { host: "127.0.0.1", port: 5190, strictPort: true },
  build: { target: "es2023", chunkSizeWarningLimit: 2500 },
  test: { include: ["tests/**/*.test.ts"], maxWorkers: 2, testTimeout: 30_000 },
});
