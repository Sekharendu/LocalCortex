import { motion } from "motion/react";
import { Scramble, SectionHead } from "../components/Text";
import { GITHUB, links, newTab } from "../data/facts";

const ROWS = [
  { k: "Quickstart", v: "Run the whole app with Docker", href: links.quickstart },
  { k: "Using the app", v: "Spaces, files, chats and answer models", href: links.usingApp },
  { k: "How it works", v: "Ingestion, retrieval, answering, memory", href: links.ingestion },
  { k: "Evaluation", v: "How quality is measured, and what didn't work", href: links.quality },
  { k: "API reference", v: "Every route, request and error", href: links.api },
  { k: "Source", v: "GitHub · MIT license", href: GITHUB },
];

export function Library() {
  return (
    <section id="library" className="sheet paper sheet-up" data-theme="paper">
      <div className="wrap">
        <SectionHead n="06" title="Library" tag="LOCALCORTEX.SPACE" />
        <ul className="lib">
          {ROWS.map((r, i) => (
            <motion.li
              key={r.k}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ delay: i * 0.06, duration: 0.5 }}
            >
              <a href={r.href} {...newTab(r.href)}>
                <span className="lib-n">0{i + 1}</span>
                <span className="lib-k">
                  <Scramble text={r.k} />
                </span>
                <span className="lib-v">{r.v}</span>
                <span className="lib-arrow" aria-hidden>
                  ↗
                </span>
              </a>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  );
}
