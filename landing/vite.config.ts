import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflareAnalytics } from "../scripts/vite-cf-analytics.mjs";

// Served from the root of localcortex.space; the docs (site/) are built under /docs.
// LANDING_BASE=./ builds a copy that works from any folder (the claude.ai artifact preview).
export default defineConfig({
  base: process.env.LANDING_BASE ?? "/",
  plugins: [react(), cloudflareAnalytics()],
  server: { port: 5181, strictPort: true },
});
