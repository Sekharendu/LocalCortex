// Builds what GitHub Pages serves at localcortex.space:
//   /       the landing page (landing/)
//   /docs/  the docs (site/, built with SITE_BASE=/docs/)
// into pages-dist/. Pages serves one 404.html for the whole site, so it is the docs'
// not-found page plus a redirect: an old docs URL from before the move
// (localcortex.space/quickstart) goes to /docs/quickstart, where the docs router
// shows the page or its own 404.
import { execSync } from "node:child_process";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "pages-dist");
const run = (cmd, env = {}) =>
  execSync(cmd, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });

run("pnpm build:landing", { LANDING_BASE: "/" });
run("pnpm build:site", { SITE_BASE: "/docs/" });

await rm(out, { recursive: true, force: true });
await cp(join(root, "landing", "dist"), out, { recursive: true });
await cp(join(root, "site", "dist"), join(out, "docs"), { recursive: true });

const redirect = `<script>
      (function () {
        var p = location.pathname;
        if (p !== "/docs" && p.indexOf("/docs/") !== 0) location.replace("/docs" + p + location.search + location.hash);
      })();
    </script>`;
const docs404 = await readFile(join(out, "docs", "404.html"), "utf8");
if (!docs404.includes("<head>")) throw new Error("[build-pages] docs 404.html has no <head>");
await writeFile(join(out, "404.html"), docs404.replace("<head>", `<head>\n    ${redirect}`));
console.log("[build-pages] wrote pages-dist/ (landing at /, docs at /docs/, 404 redirect)");
