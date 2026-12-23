import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// VITE_BASE decides the deployment base path.
// - Local dev / user-site preview: unset → "/" (works as-is)
// - GitHub Pages project site: the workflow sets VITE_BASE=/<repo-name>/
// GitHub Pages deploy guarantee (never hardcode absolute asset paths):
const base = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 2300 },
});
