import { defineConfig } from "vite";

/** Builds the desktop app's own two files: the main program, and with `--mode door` the small door to the page. */
export default defineConfig(({ mode }) => ({
  build: {
    target: "node24", ssr: mode === "door" ? "desktop/preload.ts" : "desktop/main.ts", outDir: "dist-desktop", emptyOutDir: mode !== "door", minify: false, copyPublicDir: false,
    rolldownOptions: { external: ["electron"], output: { format: mode === "door" ? "cjs" : "es", entryFileNames: mode === "door" ? "preload.cjs" : "main.mjs", codeSplitting: false } },
  },
  ssr: { noExternal: true, external: ["electron"], target: "node" },
}));
