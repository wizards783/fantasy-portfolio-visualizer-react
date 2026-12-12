import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// base "./" keeps asset URLs relative, so the build works on any static host / sub-path (GitHub Pages project sites).
export default defineConfig({
  base: "./",
  plugins: [react()],
  define: { global: "globalThis" },
  build: { chunkSizeWarningLimit: 1600 },
  test: { environment: "node" },
});
