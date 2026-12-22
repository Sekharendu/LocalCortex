import { useRef, useState } from "react";
import { gsap, useGSAP } from "../lib/gsap";
import { AnimatePresence, motion, useInView } from "motion/react";
import { SectionHead } from "../components/Text";
import { reducedMotion, runDecode } from "../lib/glyphs";
import { links, newTab } from "../data/facts";

// What the loaders really do (src/ingest/loader.ts, AGENTS.md). Before/after snippets are short examples.
const KINDS = [
  {
    ext: ".pdf",
    name: "PDF",
    how: "Line breaks are kept page by page, and each passage remembers its page for the citation.",
    before: "SkillsProgramming in TypeScript",
    after: "Skills\nProgramming in TypeScript",
    tag: "page 2 · cited as p. 2",
  },
  {
    ext: ".docx",
    name: "Word",
    how: "Heading 1–6 styles become # headings and list items become “- ”, so sections stay sections.",
    before: "[Heading 2] Paid time off\n[List] Vacation\n[List] Sick leave",
    after: "## Paid time off\n- Vacation\n- Sick leave",
    tag: "headings kept",
  },
  {
    ext: ".md",
    name: "Markdown",
    how: "Split along headings first, then paragraphs, lines and sentences. A heading never ends up alone without its text.",
    before: "## Vacation\n(cut here: heading alone)",
    after: "## Vacation\nFull-time employees accrue 15 days…",
    tag: "heading stays with its text",
  },
  {
    ext: ".txt",
    name: "Plain text",
    how: "Notes without headings get a “Title › Section” line embedded above every chunk, so a passage still knows where it came from.",
    before: "Worked on the search API…",
    after: "Resume › Experience\nWorked on the search API…",
    tag: "header for search only",
  },
];

function Tile({ before, after }: { before: string; after: string }) {
  const [shown, setShown] = useState(after);
  useGSAP(() => void runDecode(setShown, after, 900, 16), { dependencies: [after], revertOnUpdate: true });
  return (
    <div className="tile-cols">
      <div>
        <div className="tile-k">as uploaded</div>
        <pre className="tile-pre tile-before">{before}</pre>
      </div>
      <div className="tile-arrow" aria-hidden>
        →
      </div>
      <div>
        <div className="tile-k">as indexed</div>
        <pre className="tile-pre tile-after">{shown}</pre>
      </div>
    </div>
  );
}

export function Reads() {
  const [active, setActive] = useState(0);
  const [hold, setHold] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: 0.4 });

  // Next file type every 3.6 s while in view and not hovered: a repeating timeline, reverted on change.
  useGSAP(
    () => {
      if (!inView || hold || reducedMotion()) return;
      gsap.timeline({ repeat: -1 }).call(() => setActive((a) => (a + 1) % KINDS.length), undefined, 3.6);
    },
    { dependencies: [inView, hold], scope: ref, revertOnUpdate: true },
  );

  const k = KINDS[active];
  return (
    <section ref={ref} id="reads" className="sheet paper sheet-up" data-theme="paper">
      <div className="wrap">
        <SectionHead n="02" title="What it reads" tag="4 FILE TYPES · PARSED LOCALLY" />
        <div className="reads-grid">
          <div>
            <h2 className="display">
              Your files, read the way <span className="ink-gold">you wrote them.</span>
            </h2>
            <ul className="kinds" onMouseLeave={() => setHold(false)}>
              {KINDS.map((x, i) => (
                <li key={x.ext}>
                  <button
                    className={`kind ${i === active ? "on" : ""}`}
                    onMouseEnter={() => (setActive(i), setHold(true))}
                    onFocus={() => (setActive(i), setHold(true))}
                    onClick={() => setActive(i)}
                    aria-pressed={i === active}
                  >
                    <span className="kind-ext">{x.ext}</span>
                    <span className="kind-name">{x.name}</span>
                    <span className="kind-bar" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="tile dark" data-theme="dark">
            <div className="tile-head">
              <span>{k.ext}</span>
              <span className="tile-tag">[ {k.tag} ]</span>
            </div>
            <AnimatePresence mode="wait">
              <motion.div
                key={k.ext}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.35, ease: [0.2, 0.7, 0.1, 1] }}
              >
                <p className="tile-how">{k.how}</p>
                <Tile before={k.before} after={k.after} />
              </motion.div>
            </AnimatePresence>
            <div className="tile-foot">
              <span>example snippet</span>
              <a href={links.ingestion} {...newTab(links.ingestion)}>
                how ingestion works →
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
