import { Fragment, useEffect, useRef, useState } from "react";
import { useGSAP } from "../lib/gsap";
import { useInView } from "motion/react";
import { Scramble, Typewriter } from "../components/Text";
import { StarMark } from "../components/Logo";
import { CONTACT, DOCS, GITHUB, links, newTab, VISITS_URL } from "../data/facts";
import { runDecode } from "../lib/glyphs";

const COMMANDS = [
  "git clone https://github.com/Sekharendu/LocalCortex.git",
  "cd LocalCortex",
  "docker compose --profile app up -d",
];

/** Lets a long address wrap after a slash instead of in the middle of a word. */
const breakAtSlashes = (text: string) =>
  text.split(/(?<=\w\/)/).map((part) => (
    <Fragment key={part}>
      {part}
      <wbr />
    </Fragment>
  ));

export function Close() {
  return (
    <section id="close" className="sheet dark sheet-up close" data-theme="dark">
      <div className="wrap close-grid">
        <div>
          <div className="label-dark">[ RUN IT ]</div>
          <h2 className="display">
            Three lines, <span className="grad-text">then open localhost:8080.</span>
          </h2>
          <p className="close-first">Open Docker Desktop first and wait until it says it's running. Then run:</p>
          <div className="term">
            <div className="term-bar">
              <i />
              <i />
              <i />
              <span>terminal</span>
              <CopyButton text={COMMANDS.join("\n")} />
            </div>
            <div className="term-body">
              {COMMANDS.map((c, i) => (
                <div key={c}>
                  <span className="term-prompt">&gt;</span>{" "}
                  {i === COMMANDS.length - 1 ? <Typewriter text={c} /> : breakAtSlashes(c)}
                </div>
              ))}
            </div>
          </div>
          <p className="close-note">Needs Docker with Compose v2. Answers run on LocalCortex's hosted Cloudflare account, so there's no token to set up: just sign in. The first run downloads about 2 GB, once; after that your files are handled offline, and only answers need the internet.</p>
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
          <Visits />
          <span className="foot-credit">Design inspired by Parsewave</span>
        </span>
        <nav>
          <a href={DOCS} {...newTab(DOCS)}>
            <Scramble text="Docs" />
          </a>
          <a href={links.api} {...newTab(links.api)}>
            <Scramble text="API" />
          </a>
          <a href={GITHUB} {...newTab(GITHUB)}>
            <Scramble text="GitHub" />
          </a>
          <Contact />
        </nav>
      </footer>
      <Endmark />
    </section>
  );
}

const SHOW_VISITS_FROM = 500;

/** "1,204 visits in the last 30 days", once there are enough to be worth saying. Shows nothing on any failure. */
function Visits() {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!VISITS_URL) return;
    const stop = new AbortController();
    fetch(VISITS_URL, { signal: stop.signal, credentials: "omit" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { visits?: unknown; days?: unknown } | null) => {
        if (typeof d?.visits !== "number" || typeof d.days !== "number" || d.visits < SHOW_VISITS_FROM) return;
        setText(`${d.visits.toLocaleString("en-US")} visits in the last ${d.days} days`);
      })
      .catch(() => {});
    return () => stop.abort();
  }, []);
  return text ? <span>{text}</span> : null;
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"copy" | "copied" | "copy failed">("copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("copy failed");
    }
    setTimeout(() => setState("copy"), 1800);
  };
  return (
    <button type="button" className="term-copy" onClick={copy} aria-live="polite">
      {state}
    </button>
  );
}

/** Footer panel with the ways to reach the author. Closes on Escape, or when focus or a click goes elsewhere. */
function Contact() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} className="contact">
      <button ref={button} type="button" aria-expanded={open} aria-controls="contact" onClick={() => setOpen(!open)}>
        <Scramble text="Contact" />
      </button>
      <div id="contact" className="contact-panel" hidden={!open}>
        <a href={CONTACT.linkedin} {...newTab(CONTACT.linkedin)}>
          <span>LinkedIn</span> sekharendu-dey ↗
        </a>
        <a href={CONTACT.x} {...newTab(CONTACT.x)}>
          <span>X</span> @sekharenducodes ↗
        </a>
        <a href={CONTACT.bug} {...newTab(CONTACT.bug)}>
          <span>Found a bug?</span> Open an issue ↗
        </a>
      </div>
    </div>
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
