import { useEffect, useRef, useState } from "react";
import { Scramble } from "../components/Text";
import { StarMark } from "../components/Logo";
import { GITHUB, DOCS, newTab } from "../data/facts";
import { lockScroll, scrollToId } from "../lib/scroll";
import { ScrollTrigger, useGSAP } from "../lib/gsap";
import { NAV_DARK_FROM } from "./Stage";

/** `n` is the number the section shows in its own heading. */
const LINKS = [
  { n: "01", id: "calibration", label: "How it decides" },
  { n: "02", id: "try", label: "Try it" },
  { n: "03", id: "spaces", label: "Spaces" },
  { n: "04", id: "reads", label: "Files" },
  { n: "06", id: "measured", label: "Results" },
  { n: "08", id: "privacy", label: "Privacy" },
];

/** The middle of the 56px bar: whichever sheet is under this line sets the bar's colours. */
const NAV_MIDDLE = 28;
const RULE = "═".repeat(160);

/** Document ranges (top, bottom) where the bar sits on a dark sheet. */
function darkRanges(): [number, number][] {
  const at = (el: Element): [number, number] => {
    // A pinned section is taller in the document than on screen; its spacer has the real size.
    const r = (el.closest(".pin-spacer") ?? el).getBoundingClientRect();
    return [r.top + window.scrollY, r.bottom + window.scrollY];
  };
  const ranges = [...document.querySelectorAll('main > [data-theme="dark"], main > .pin-spacer > [data-theme="dark"]')].map(at);
  const stage = document.getElementById("top");
  const instrument = document.getElementById("calibration");
  if (stage && instrument) {
    if (stage.classList.contains("stage-static")) ranges.push(at(instrument));
    else {
      // The dark instrument is uncovered part-way through the pinned hero.
      const [top, bottom] = at(stage);
      ranges.push([top + (bottom - top - window.innerHeight) * NAV_DARK_FROM + NAV_MIDDLE, bottom]);
    }
  }
  return ranges;
}

/** Fixed bar in the colours of the sheet under it, with a drop-down menu on narrower screens. */
export function Nav() {
  const [dark, setDark] = useState(false);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Positions are measured when the layout changes; scrolling only compares numbers.
  useGSAP(() => {
    let ranges: [number, number][] = [];
    const update = () => {
      const y = window.scrollY + NAV_MIDDLE;
      setDark(ranges.some(([top, bottom]) => y >= top && y < bottom));
    };
    const measure = () => {
      ranges = darkRanges();
      update();
    };
    measure();
    ScrollTrigger.addEventListener("refresh", measure);
    window.addEventListener("scroll", update, { passive: true });
    // Catches height changes that ScrollTrigger doesn't refresh for, such as an opened row.
    const sizes = new ResizeObserver(measure);
    const main = document.querySelector("main");
    if (main) sizes.observe(main);
    return () => {
      ScrollTrigger.removeEventListener("refresh", measure);
      window.removeEventListener("scroll", update);
      sizes.disconnect();
    };
  });

  useEffect(() => {
    if (!open) return;
    const main = document.querySelector("main");
    if (main) main.inert = true;
    lockScroll(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!menuRef.current?.contains(t) && !t.closest(".nav")) setOpen(false);
    };
    const wide = window.matchMedia("(min-width: 1200px)");
    const onWide = () => wide.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    wide.addEventListener("change", onWide);
    return () => {
      if (main) main.inert = false;
      lockScroll(false);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    // Wait for the menu to release the page: a locked page can't scroll and an inert one can't take focus.
    window.setTimeout(() => {
      scrollToId(id);
      const target = document.getElementById(id);
      if (!target) return;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    });
  };

  return (
    <>
      <a href="#reads" className="skip" onClick={go("reads")}>
        Skip to content
      </a>
      <header className={`nav ${dark && !open ? "nav-dark" : ""}`}>
        <a href="#top" className="brand" onClick={go("top")}>
          <StarMark size={22} className="brand-star" />
          <span>localcortex</span>
        </a>
        <span className="nav-rule" aria-hidden>
          {RULE}
        </span>
        <nav className="nav-links" aria-label="Sections">
          <ul>
            {LINKS.map((l) => (
              <li key={l.id}>
                <a href={`#${l.id}`} onClick={go(l.id)}>
                  <Scramble text={l.label} />
                </a>
              </li>
            ))}
            <li>
              <a href={DOCS} {...newTab(DOCS)}>
                <Scramble text="Docs" />
              </a>
            </li>
          </ul>
        </nav>
        <span className="nav-rule nav-rule-2" aria-hidden>
          {RULE}
        </span>
        <a className="nav-cta" href={GITHUB} {...newTab(GITHUB)}>
          [ <Scramble text="GitHub" /> ]
        </a>
        <button
          ref={buttonRef}
          type="button"
          className="nav-menu"
          aria-expanded={open}
          aria-controls="menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          [ {open ? "Close" : "Menu"} ]
        </button>
      </header>

      <div ref={menuRef} id="menu" className={`menu ${open ? "menu-open" : ""}`} data-lenis-prevent>
        <ol>
          {LINKS.map((l) => (
            <li key={l.id}>
              <a href={`#${l.id}`} onClick={go(l.id)}>
                <span className="menu-n" aria-hidden>
                  <i>{"//"}</i>
                  {l.n}
                </span>
                {l.label}
              </a>
            </li>
          ))}
          <li>
            <a href={DOCS} {...newTab(DOCS)}>
              <span className="menu-n" aria-hidden>
                <i>→</i>
              </span>
              Docs
            </a>
          </li>
        </ol>
        <a className="menu-cta" href={GITHUB} {...newTab(GITHUB)}>
          <span>View on GitHub</span>
          <span aria-hidden>→</span>
        </a>
        <p>Free and MIT licensed. Runs on your own machine.</p>
      </div>
    </>
  );
}
