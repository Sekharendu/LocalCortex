import type { Plugin } from "vite";
/** Adds the Cloudflare Web Analytics beacon at build time when VITE_CF_ANALYTICS_TOKEN is set. */
export declare function cloudflareAnalytics(): Plugin;
