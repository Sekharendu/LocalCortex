import { useRef, useState } from "react";
import { gsap, ScrollTrigger, useGSAP, MOTION } from "../lib/gsap";
import { decodeFrame, reducedMotion } from "../lib/glyphs";
import { links, newTab } from "../data/facts";

const LINE = "Your files already know the answer. LocalCortex only says what they say.";
const WORDS = LINE.split(" ");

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
    <section ref={ref} className="manifesto paper" data-theme="paper">
      <div className="wrap mani-grid">
        <p className="mani-line" aria-label={LINE}>
          {WORDS.map((w, i) => (
            <span key={i} aria-hidden className={`mw ${i < n ? "lit" : ""} ${i === n ? "front" : ""}`}>
              {i === n && front ? front : w}{" "}
            </span>
          ))}
        </p>
        <aside className="memo">
          <div className="memo-k">[ WHERE YOUR DATA GOES ]</div>
          <p className="memo-lead">Five steps on your machine, one in the cloud.</p>
          <div className="memo-row">
            <b>Stays on your machine</b>
            <p>
              Your files, the search index and your chats live in Ollama, Qdrant and Postgres, running in Docker beside the
              app. They stay private to you.
            </p>
          </div>
          <div className="memo-row">
            <b>Sent to write the answer</b>
            <p>
              The question, the passages chosen for it (sometimes a whole small document) and the recent turns of the chat go
              to Cloudflare Workers AI, which also rewrites follow-up questions.
            </p>
          </div>
          <div className="memo-row">
            <b>Not used for training</b>
            <p>
              LocalCortex trains nothing on your data. Cloudflare says it does not use content processed by Workers AI to train
              AI models.{" "}
              <a href={links.cloudflareData} {...newTab(links.cloudflareData)}>
                Cloudflare's data usage ↗
              </a>
            </p>
          </div>
          <a href={links.architecture} {...newTab(links.architecture)}>
            Architecture →
          </a>
        </aside>
      </div>
    </section>
  );
}
