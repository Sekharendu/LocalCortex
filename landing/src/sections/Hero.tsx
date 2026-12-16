import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Scramble } from "../components/Text";
import { fullRun, links, newTab } from "../data/facts";
import { scrollToId } from "../lib/scroll";

const FACTS = [
  { k: "Search & storage", v: "on your machine" },
  { k: "Sources", v: "on every answer" },
  { k: "Refuses", v: "below a 0.63 match" },
  { k: "License", v: "MIT, open source" },
];

const rise = (i: number) => ({
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.8, delay: 0.15 + i * 0.08, ease: [0.2, 0.7, 0.1, 1] as const },
});

export function Hero({ artSlot }: { artSlot: ReactNode }) {
  const gemma = fullRun.rows[0];
  return (
    <div className="hero">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <motion.div className="label" {...rise(0)}>
            [ CHAT WITH YOUR DOCUMENTS ]
          </motion.div>
          <motion.h1 className="hero-title" {...rise(1)}>
            Answers from your files, <span className="ink-gold">or none at all.</span>
          </motion.h1>
          <motion.p className="hero-lead" {...rise(2)}>
            Upload .txt, .md, .pdf or .docx files and ask questions. Every answer comes with its sources, and when your
            files don't hold the answer, LocalCortex says so instead of guessing.
          </motion.p>
          <motion.div className="hero-actions" {...rise(3)}>
            <a className="btn btn-ink" href={links.quickstart} {...newTab(links.quickstart)}>
              <Scramble text="Run it locally" /> <span aria-hidden>→</span>
            </a>
            <a className="btn btn-line" href="#calibration" onClick={(e) => (e.preventDefault(), scrollToId("calibration"))}>
              <Scramble text="How it decides" /> <span aria-hidden>↓</span>
            </a>
          </motion.div>
          <motion.a className="research" href={links.quality} {...newTab(links.quality)} {...rise(4)}>
            <span className="research-k">eval · {fullRun.date}</span>
            <span className="research-v">
              <b>{fullRun.questions.toLocaleString("en-US")}</b> questions × 3 answer models
            </span>
            <span className="research-n">
              {gemma.model}: {gemma.pct}% right, {gemma.seconds} s per answer <em>(rough automatic grade)</em>
            </span>
          </motion.a>
        </div>
        {artSlot}
      </div>
      <div className="wrap">
        <ul className="hero-strip">
          {FACTS.map((f, i) => (
            <motion.li key={f.k} {...rise(5 + i * 0.5)}>
              <span className="strip-k">{f.k}</span>
              <span className="strip-v">{f.v}</span>
            </motion.li>
          ))}
        </ul>
      </div>
    </div>
  );
}
