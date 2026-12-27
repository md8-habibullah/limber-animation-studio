import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative addresses, so the built app also works in a folder of a site.
  base: "./",
  server: { host: "127.0.0.1", port: 5190, strictPort: true },
  // These two fetch a helper that lies beside them, so they must be served from where they are.
  optimizeDeps: { exclude: ["three/addons/loaders/DRACOLoader.js", "three/addons/loaders/KTX2Loader.js"] },
  build: { target: "es2023", chunkSizeWarningLimit: 2500 },
  test: { include: ["tests/**/*.test.ts"], maxWorkers: 2, testTimeout: 30_000 },
});
