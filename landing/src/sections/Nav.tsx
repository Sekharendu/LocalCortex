import { useRef, useState } from "react";
import { Scramble } from "../components/Text";
import { StarMark } from "../components/Logo";
import { GITHUB, DOCS, newTab } from "../data/facts";
import { scrollToId } from "../lib/scroll";
import { gsap, useGSAP } from "../lib/gsap";

const LINKS = [
  { id: "calibration", label: "How it decides" },
  { id: "reads", label: "Files" },
  { id: "spaces", label: "Spaces" },
  { id: "measured", label: "Results" },
  { id: "privacy", label: "Privacy" },
];

/** Fixed nav that takes the colours of whichever sheet is under it. */
export function Nav() {
  const ref = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<"paper" | "dark">("paper");

  // Theme probe on GSAP's ticker (throttled); ticker callbacks aren't reverted by the context, so remove it in cleanup.
  useGSAP(
    () => {
    let last = 0;
    const probe = () => {
      const now = performance.now();
      if (now - last < 80) return;
      last = now;
      const nav = ref.current;
      if (!nav) return;
      const y = nav.getBoundingClientRect().height / 2;
      nav.style.pointerEvents = "none";
      const stack = document.elementsFromPoint(window.innerWidth / 2, y);
      nav.style.pointerEvents = "";
      for (const el of stack) {
        if (nav.contains(el)) continue;
        const sheet = (el as HTMLElement).closest<HTMLElement>("[data-theme]");
        if (sheet) {
          setTheme(sheet.dataset.theme === "dark" ? "dark" : "paper");
          return;
        }
      }
    };
    gsap.ticker.add(probe);
    return () => gsap.ticker.remove(probe);
    },
    { scope: ref },
  );

  return (
    <header ref={ref} className="nav" data-on={theme}>
      <div className="wrap nav-row">
        <a href="#top" className="brand" onClick={(e) => (e.preventDefault(), scrollToId("top"))}>
          <StarMark size={18} className="brand-star" />
          <span>localcortex</span>
        </a>
        <nav className="nav-links" aria-label="Sections">
          {LINKS.map((l) => (
            <a key={l.id} href={`#${l.id}`} onClick={(e) => (e.preventDefault(), scrollToId(l.id))}>
              <Scramble text={l.label} />
            </a>
          ))}
          <a href={DOCS} {...newTab(DOCS)}>
            <Scramble text="Docs" />
          </a>
        </nav>
        <a className="nav-cta" href={GITHUB} {...newTab(GITHUB)}>
          [ <Scramble text="GITHUB" /> ]
        </a>
      </div>
    </header>
  );
}
