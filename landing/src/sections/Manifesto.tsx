import { useRef, useState, type ReactNode } from "react";
import { gsap, ScrollTrigger, useGSAP, MOTION } from "../lib/gsap";
import { decodeFrame, reducedMotion } from "../lib/glyphs";
import { links, newTab, VISITS_URL } from "../data/facts";

// True when the site was built with Cloudflare Web Analytics (scripts/vite-cf-analytics.mjs), so the
// memo below always says what the page really does.
const PAGE_ANALYTICS = /^[A-Za-z0-9]{16,64}$/.test(String(import.meta.env.VITE_CF_ANALYTICS_TOKEN ?? "").trim());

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
  { text: "Final pay", head: true },
  { text: "Final paychecks are issued within three business days of the last day worked." },
];

/** The same page twice: as you see it, and with every line that is never sent blacked out. */
function DataPage({ lit }: { lit: boolean }) {
  // Follows the scroll (the page blacks out as the line above lights up) until someone uses the switch.
  const [picked, setPicked] = useState<"you" | "cloud" | null>(null);
  const cloud = (picked ?? (lit ? "cloud" : "you")) === "cloud";
  return (
    <figure className="page" data-view={cloud ? "cloud" : "you"} aria-label="What is sent to write an answer">
      <div className="page-switch" role="group" aria-label="Choose a view of the page">
        <button type="button" aria-pressed={!cloud} onClick={() => setPicked("you")}>
          What you see
        </button>
        <button type="button" aria-pressed={cloud} onClick={() => setPicked("cloud")}>
          What Cloudflare sees
        </button>
      </div>
      <div className="page-sheet">
        <p className="page-file">
          <Line sent={false} cloud={cloud}>
            employee-handbook.pdf · page 12 of 84
          </Line>
        </p>
        {PAGE.map((l) => (
          <p key={l.text} className={l.head ? "page-h" : undefined}>
            <Line sent={!!l.sent} cloud={cloud}>
              {l.text}
            </Line>
          </p>
        ))}
      </div>
      <figcaption>
        <p className="page-q">
          <span>also sent</span> “{QUESTION}” and the last few messages of the chat
        </p>
        <p>
          Example page. Each answer sends up to 10 passages, so a very short file could be sent almost whole.
        </p>
      </figcaption>
    </figure>
  );
}

function Line({ sent, cloud, children }: { sent: boolean; cloud: boolean; children: ReactNode }) {
  if (sent) return <span className="ln ln-sent">{children}</span>;
  return (
    <>
      <span className="ln ln-kept" aria-hidden={cloud}>
        {children}
      </span>
      {cloud ? <span className="sr">Not sent.</span> : null}
    </>
  );
}

/** Pinned: one word lights per scroll step, the word at the front scrambles. */
export function Manifesto() {
  const ref = useRef<HTMLElement>(null);
  const rm = reducedMotion();
  const [n, setN] = useState(rm ? WORDS.length : 0);
  const [front, setFront] = useState("");

  // Pin the section; its children (the words) change, the pinned element itself is never tweened.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION.motion, () => {
        ScrollTrigger.create({
          trigger: ref.current,
          start: "top top",
          end: "+=140%",
          pin: true,
          scrub: true,
          refreshPriority: -1, // last on the page: measured after the stages above it
          onUpdate: (self) => setN(Math.round(self.progress * WORDS.length)),
        });
      });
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
      <div className="wrap mani-grid">
        <p className="mani-line" aria-label={LINE}>
          {WORDS.map((w, i) => (
            <span key={i} aria-hidden className={`mw ${i < n ? "lit" : ""} ${i === n ? "front" : ""}`}>
              {i === n && front ? front : w}{" "}
            </span>
          ))}
        </p>
        <DataPage lit={n > WORDS.length / 2} />
        <div className="memo-rows">
          <div className="memo-row">
            <b>Stays on your machine</b>
            <p>Your files, the search index and your chats, in Docker beside the app.</p>
          </div>
          <div className="memo-row">
            <b>Not used for training</b>
            <p>
              LocalCortex trains nothing on your data. Cloudflare says it does not train AI models on what Workers AI
              processes.{" "}
              <a href={links.cloudflareData} {...newTab(links.cloudflareData)}>
                Cloudflare's data usage ↗
              </a>
            </p>
          </div>
          <div className="memo-row">
            <b>Your account</b>
            <p>
              Sign-in only proves who you are: it knows your email, never your files or chats. If you ask to hear about more
              usage, your email is kept for that one message. {PAGE_ANALYTICS ? "This page counts visits without cookies or personal data; the app sends no analytics." : "Neither the app nor this page sends analytics."}{" "}
              {VISITS_URL && "The footer asks LocalCortex's Worker for the visit total. "}
              <a href={links.architecture} {...newTab(links.architecture)}>
                Architecture →
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
