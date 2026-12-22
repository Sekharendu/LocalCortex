import { useRef, useState } from "react";
import { useGSAP } from "../lib/gsap";
import { useInView } from "motion/react";
import { Scramble, Typewriter } from "../components/Text";
import { StarMark } from "../components/Logo";
import { DOCS, GITHUB, links, newTab } from "../data/facts";
import { runDecode } from "../lib/glyphs";

const CMD = "docker compose --profile app up -d";

export function Close() {
  return (
    <section id="close" className="sheet dark sheet-up close" data-theme="dark">
      <div className="wrap close-grid">
        <div>
          <div className="label-dark">[ RUN IT ]</div>
          <h2 className="display">
            One command, <span className="grad-text">then open localhost:8080.</span>
          </h2>
          <div className="term">
            <div className="term-bar">
              <i />
              <i />
              <i />
              <span>terminal</span>
            </div>
            <div className="term-body">
              <span className="term-prompt">&gt;</span> <Typewriter text={CMD} />
            </div>
          </div>
          <p className="close-note">Needs Docker with Compose v2. Answers run on LocalCortex's hosted Cloudflare account, so there's no token to set up: just sign in. The embedding model (about 274 MB) and the reranker (about 570 MB) download once; after that your files are handled offline, and only answers need the internet.</p>
        </div>
        <a className="round-cta" href={links.quickstart} {...newTab(links.quickstart)}>
          <StarMark size={22} />
          <span>
            <Scramble text="Quickstart" />
          </span>
        </a>
      </div>
      <footer className="wrap foot">
        <span className="foot-left">
          <span>MIT © 2026 Sekharendu Dey</span>
          <span className="foot-credit">Design inspired by Parsewave</span>
        </span>
        <nav>
          <a href={DOCS} {...newTab(DOCS)}>
            <Scramble text="Docs" />
          </a>
          <a href={GITHUB} {...newTab(GITHUB)}>
            <Scramble text="GitHub" />
          </a>
          <a href={links.api} {...newTab(links.api)}>
            <Scramble text="API" />
          </a>
        </nav>
      </footer>
      <Endmark />
    </section>
  );
}

function Endmark() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const [t, setT] = useState("localcortex".replace(/./g, " "));
  useGSAP(
    () => {
      if (inView) runDecode(setT, "localcortex", 1100, 55);
    },
    { dependencies: [inView], scope: ref, revertOnUpdate: true },
  );
  return (
    <div ref={ref} className="endmark" aria-label="localcortex">
      <span aria-hidden>{t}</span>
    </div>
  );
}
