// Cloudflare Web Analytics for the website only (landing page and docs), never the app.
// Cookieless and aggregate: page views, referrers, countries; no personal data.
// The beacon is added only when VITE_CF_ANALYTICS_TOKEN is set at build time (a public site token,
// from Cloudflare → Web Analytics → localcortex.space; set it as a repository variable for
// .github/workflows/pages.yml). Without it the pages ship with no analytics at all.
// The accounts page (site/src/pages/accounts.mdx) says the website counts visits: change it if you
// turn this off.

/** @returns {import("vite").Plugin} */
export function cloudflareAnalytics() {
  const token = (process.env.VITE_CF_ANALYTICS_TOKEN ?? "").trim();
  return {
    name: "cloudflare-web-analytics",
    apply: "build",
    transformIndexHtml() {
      if (!/^[A-Za-z0-9]{16,64}$/.test(token)) return [];
      return [
        {
          tag: "script",
          attrs: {
            defer: true,
            src: "https://static.cloudflareinsights.com/beacon.min.js",
            "data-cf-beacon": JSON.stringify({ token }),
          },
          injectTo: "body",
        },
      ];
    },
  };
}
