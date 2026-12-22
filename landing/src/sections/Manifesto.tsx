import { useRef, useState } from "react";
import { gsap, ScrollTrigger, useGSAP, MOTION } from "../lib/gsap";
import { decodeFrame, reducedMotion } from "../lib/glyphs";
import { SectionHead } from "../components/Text";
import { links, newTab } from "../data/facts";

const LINE = "Your files stay yours. Only what an answer needs ever leaves, and only to write it.";
const WORDS = LINE.split(" ");

// One made-up page of a long handbook. `sent` marks the passage an answer to QUESTION would use.
const QUESTION = "How many vacation days do I get per year?";
const PAGE: { text: string; sent?: boolean; head?: boolean }[] = [
  { text: "Remote work", head: true },
  { text: "Employees may work remotely up to three days per week, with manager approval." },
  { text: "Vacation policy", head: true, sent: true },
  {
    text: "Full-time employees accrue 15 days of paid vacation per year during their first five years of service. After five years, the accrual rate increases to 20 days per year.",
    sent: true,
  },
  { text: "Parental leave", head: true },
  { text: "New parents are eligible for 12 weeks of paid leave, taken within the first year." },
];

type View = "you" | "cloud";
const VIEWS: { id: View; n: string; name: string }[] = [
  { id: "you", n: "A", name: "What you see" },
  { id: "cloud", n: "B", name: "What Cloudflare sees" },
];

// What one answer can send, and how much of it this example uses.
const SENT = [
  { name: "question", max: 1, used: 1 },
  { name: "passages, up to 10", max: 10, used: 1 },
  { name: "earlier messages, up to 6", max: 6, used: 0 },
];

const DISSOLVE = "#*+=:";
/** Text at k = 0, dots at k = 1; in between each letter thins out at its own moment. Keeps every width. */
function dissolve(text: string, k: number) {
  return Array.from(text, (ch, i) => {
    if (ch === " ") return ch;
    const own = (k - ((i * 37) % 100) / 140) / 0.28;
    return own <= 0 ? ch : own >= 1 ? "·" : DISSOLVE[Math.floor(own * DISSOLVE.length)];
  }).join("");
}

function ViewSwitch({ view, onPick }: { view: View; onPick: (v: View) => void }) {
  return (
    <div className="tabs" role="group" aria-label="Choose a view of the page">
      {VIEWS.map((v) => (
        <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => onPick(v.id)}>
          <span className="view-n" aria-hidden>
            //{v.n}
          </span>
          {v.name}
        </button>
      ))}
    </div>
  );
}

/** One page, two views: as you see it, and with every line that is never sent turned to dots. */
function DataPage({ view, onPick }: { view: View; onPick: (v: View) => void }) {
  const cloud = view === "cloud";
  const [k, setK] = useState(cloud ? 1 : 0);
  const at = useRef({ k });

  // Runs on from wherever the last switch left it, so flicking back and forth never jumps.
  useGSAP(
    () => {
      const to = cloud ? 1 : 0;
      if (reducedMotion()) {
        at.current.k = to;
        setK(to);
        return;
      }
      const tween = gsap.to(at.current, { k: to, duration: 0.65, ease: "none", onUpdate: () => setK(at.current.k) });
      return () => tween.kill();
    },
    { dependencies: [cloud] },
  );

  const kept = (text: string) => (
    <>
      <span className="kept" aria-hidden={cloud}>
        {dissolve(text, k)}
      </span>
      {cloud ? <span className="sr">Not sent.</span> : null}
    </>
  );

  return (
    <figure className="page-panel" data-view={view} aria-label="What is sent to write an answer">
      <ViewSwitch view={view} onPick={onPick} />
      <div className="page-body">
        <p className="page-file">{kept("employee-handbook.pdf · p. 12")}</p>
        {PAGE.map((l) => (
          <p key={l.text} className={l.head ? "page-h" : undefined}>
            {l.sent ? <span className="sent">{l.text}</span> : kept(l.text)}
          </p>
        ))}
      </div>
      <p className="page-q">
        <b aria-hidden>&gt;</b> {QUESTION}
      </p>
      <div className="page-counts">
        {SENT.map((c) => (
          <div key={c.name}>
            <span>{c.name}</span>
            <span className="cells" aria-hidden>
              {Array.from({ length: c.max }, (_, i) => (
                <i key={i} className={i < c.used ? "on" : undefined} />
              ))}
            </span>
            <span className="sr">{c.used} in this example</span>
          </div>
        ))}
      </div>
      <figcaption>Filled squares are sent. A short file or a summary can send it all.</figcaption>
    </figure>
  );
}

/** Squeezes the scrambled word into the real word's width, so the headline never rewraps as it lights up. */
function fitToSlot(el: HTMLSpanElement | null) {
  const slot = el?.parentElement;
  if (el && slot) el.style.transform = `scaleX(${Math.min(1, slot.offsetWidth / el.offsetWidth)})`;
}

// Windows the whole section fits in. global.css tightens its spacing below 860px high.
const FITS = "((min-width: 1100px) and (min-height: 740px))";

/** Pinned: one word lights per scroll step, the word at the front scrambles. */
export function Manifesto() {
  const ref = useRef<HTMLElement>(null);
  const rm = reducedMotion();
  const [n, setN] = useState(rm ? WORDS.length : 0);
  const [front, setFront] = useState("");
  // Follows the scroll (the page dissolves as the line lights up) until someone uses the switch.
  const [picked, setPicked] = useState<View | null>(null);
  const view = picked ?? (n > WORDS.length / 2 ? "cloud" : "you");

  // Pin the section; its children (the words) change, the pinned element itself is never tweened.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      const steps = (vars: ScrollTrigger.Vars) => {
        ScrollTrigger.create({
          trigger: ref.current,
          scrub: true,
          refreshPriority: -1, // last on the page: measured after the stages above it
          onUpdate: (self) => setN(Math.round(self.progress * WORDS.length)),
          ...vars,
        });
      };
      mm.add(`${MOTION.motion} and ${FITS}`, () => steps({ start: "top top", end: "+=140%", pin: true }));
      // Taller than the window (phones, very short windows): a pin would cut it off, so plain scrolling drives it.
      mm.add(`${MOTION.motion} and (not ${FITS})`, () =>
        steps({ start: "top 60%", endTrigger: ".page-panel", end: "center center" }),
      );
      mm.add(MOTION.reduce, () => setN(WORDS.length));
    },
    { scope: ref },
  );

  // The front word keeps scrambling until the next step lands (on GSAP's ticker, removed on change).
  useGSAP(
    () => {
      if (rm || n >= WORDS.length) {
        setFront("");
        return;
      }
      const w = WORDS[n];
      const start = gsap.ticker.time;
      const tick = (time: number) => setFront(decodeFrame(w, (((time - start) / 0.7) % 1) * 0.8));
      gsap.ticker.add(tick);
      return () => gsap.ticker.remove(tick);
    },
    { dependencies: [n, rm], scope: ref, revertOnUpdate: true },
  );

  return (
    <section ref={ref} id="privacy" className="manifesto paper" data-theme="paper">
      <div className="wrap">
        <SectionHead n="07" title="Where your data goes" tag="EXAMPLE PAGE" />
        <div className="mani-grid">
          <p className="mani-line" aria-label={LINE}>
            {WORDS.map((w, i) => (
              <span key={i} aria-hidden className={`mw ${i < n ? "lit" : ""} ${i === n ? "front" : ""}`}>
                {i === n && front ? (
                  <span className="mw-slot">
                    <span className="mw-real">{w}</span>
                    <span className="mw-scramble" ref={fitToSlot}>
                      {front}
                    </span>
                  </span>
                ) : (
                  w
                )}{" "}
              </span>
            ))}
          </p>
          <DataPage view={view} onPick={setPicked} />
          <div className="memo-rows">
            <div className="memo-row">
              <b>Stays on your machine</b>
              <p>Your files, the search index and your chats.</p>
            </div>
            <div className="memo-row">
              <b>Not used for training</b>
              <p>
                We don't, and Cloudflare says the same.{" "}
                <a href={links.cloudflareData} {...newTab(links.cloudflareData)}>
                  Its policy ↗
                </a>
              </p>
            </div>
            <div className="memo-row">
              <b>Sign-in is only sign-in</b>
              <p>
                It sees your name and email, never your files.{" "}
                <a href={links.leaves} {...newTab(links.leaves)}>
                  Details →
                </a>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
