import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import mdx from "@mdx-js/rollup";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeShiki from "@shikijs/rehype";
import { remarkHeadings } from "./src/lib/remark-headings";
import { rehypeNumericCells } from "./src/lib/rehype-numeric-cells";
import { searchIndexPlugin } from "./src/lib/search-index";
import { fileURLToPath } from "node:url";
import { cloudflareAnalytics } from "../scripts/vite-cf-analytics.mjs";

// localcortex.space serves the docs from /docs/ (the landing page is at /); other hosts (Vercel,
// local dev) serve it from /. SITE_BASE lets the one build target either.
const base = process.env.SITE_BASE ?? "/";

export default defineConfig({
  base,
  define: {
    __SITE_BASE__: JSON.stringify(base),
  },
  plugins: [
    cloudflareAnalytics(),
    {
      enforce: "pre",
      ...mdx({
        remarkPlugins: [remarkGfm, remarkHeadings],
        rehypePlugins: [
          rehypeSlug,
          rehypeNumericCells,
          [
            rehypeShiki,
            {
              // The site is dark only. defaultColor: false leaves tokens uncolored, so
              // code renders in the single --code-fg color from global.css
              // (monochrome by design, like the landing page).
              themes: { dark: "github-dark" },
              defaultColor: false,
              // Expose the fence language so CodeBlock can show it in its header.
              transformers: [
                {
                  name: "data-language",
                  pre(this: { options: { lang: string } }, node: { properties: Record<string, unknown> }) {
                    node.properties["data-language"] = this.options.lang;
                  },
                },
              ],
            },
          ],
        ],
      }),
    },
    react(),
    // Full-text search index (virtual:search-index), built from the MDX sources.
    searchIndexPlugin(fileURLToPath(new URL("./src/pages", import.meta.url))),
  ],
  // Read by the `vite-react-ssg` CLI at build time.
  ssgOptions: {
    script: "async",
    // No "prettify": indenting the pre-rendered HTML adds whitespace text
    // nodes React never rendered, so hydration failed (React error #418).
    formatting: "none",
  },
});
