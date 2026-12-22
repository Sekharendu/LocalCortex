import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Scramble } from "../components/Text";
import { fullRun, links, newTab } from "../data/facts";
import { scrollToId } from "../lib/scroll";

const FACTS = [
  { k: "Files & chats", v: "on your machine" },
  { k: "Sources", v: "on every answer" },
  { k: "Your data", v: "stays yours" },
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
            [ PRIVATE BY DESIGN ]
          </motion.div>
          <motion.h1 className="hero-title" {...rise(1)}>
            Your files <span className="ink-gold">stay yours.</span>
          </motion.h1>
          <motion.p className="hero-lead" {...rise(2)}>
            Ask questions about your files. They're stored, indexed and searched locally. Only the few passages an answer
            needs are sent to write it, and none of it is stored externally or trains a model. When your files don't hold
            the answer, it says so.
          </motion.p>
          <motion.div className="hero-actions" {...rise(3)}>
            <a className="btn btn-ink" href={links.quickstart} {...newTab(links.quickstart)}>
              <Scramble text="Run it locally" /> <span aria-hidden>→</span>
            </a>
            <a className="btn btn-line" href="#privacy" onClick={(e) => (e.preventDefault(), scrollToId("privacy"))}>
              <Scramble text="Where your data goes" /> <span aria-hidden>↓</span>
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
