import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { scopeTableCss } from "./scripts/scope-css";

export default defineConfig({
  // Relative, so the calculation worker is found beside the library and not at the
  // root of the app that installs it.
  base: "./",
  plugins: [react()],
  css: { postcss: { plugins: [scopeTableCss()] } },
  build: {
    outDir: "dist-lib",
    lib: { entry: "src/index.ts", formats: ["es"], fileName: "sheetbase-table", cssFileName: "style" },
    rollupOptions: { external: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-virtual", "@sheetbase-labs/sheetbase-shared"] },
  },
});
