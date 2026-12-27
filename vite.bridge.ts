import { defineConfig } from "vite";

/** Builds the program that AI apps start: one file, with everything it needs in it. */
export default defineConfig({
  build: {
    target: "node22", ssr: "bridge/main.ts", outDir: "dist-bridge", emptyOutDir: true, minify: true, copyPublicDir: false,
    rolldownOptions: { output: { entryFileNames: "limber.mjs", codeSplitting: false } },
  },
  ssr: { noExternal: true, target: "node" },
});
