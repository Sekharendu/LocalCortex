import { motion } from "motion/react";
import { Odometer, SectionHead } from "../components/Text";
import { fullRun, links, v1, newTab } from "../data/facts";

export function Measured() {
  const g = fullRun.rows[0];
  const fastest = fullRun.rows.reduce((a, b) => (b.seconds < a.seconds ? b : a));
  const big = [
    { v: fullRun.questions.toLocaleString("en-US"), k: "questions asked of every model" },
    { v: `${g.pct}%`, k: `right with ${g.model} (rough automatic grade)` },
    { v: `${g.withChunkPct}%`, k: "right when the answer passage reached the prompt" },
    { v: `${fastest.seconds} s`, k: `average answer time, ${fastest.model}` },
  ];
  return (
    <section id="measured" className="sheet dark sheet-up" data-theme="dark">
      <div className="wrap">
        <SectionHead n="05" title="What we measured" tag={`FULL MODEL RUN · ${fullRun.date.toUpperCase()}`} />
        <h2 className="display">
          Numbers from real runs, <span className="grad-text">with their caveats attached.</span>
        </h2>
        <p className="measured-sets">
          {fullRun.sets}. Each answer was graded automatically against the expected answer, so treat the percentages as rough.
        </p>
        <div className="odos">
          {big.map((b, i) => (
            <div key={b.k} className="odo-cell">
              <Odometer value={b.v} className="odo-big" delay={i * 140} />
              <span className="odo-k">{b.k}</span>
            </div>
          ))}
        </div>

        <div className="model-table" role="table" aria-label="Per-model results">
          <div className="mt-row mt-head" role="row">
            <span role="columnheader">answer model</span>
            <span role="columnheader">right / graded</span>
            <span role="columnheader">grade</span>
            <span role="columnheader">passage in prompt</span>
            <span role="columnheader">avg time</span>
            <span role="columnheader">refused</span>
          </div>
          {fullRun.rows.map((r, i) => (
            <motion.div
              key={r.model}
              className="mt-row"
              role="row"
              initial={{ opacity: 0, x: -12 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ delay: i * 0.12, duration: 0.5 }}
            >
              <span role="cell" className="mt-model">{r.model}</span>
              <span role="cell">{r.right.toLocaleString("en-US")} / {r.graded.toLocaleString("en-US")}</span>
              <span role="cell" className="mt-bar">
                <i style={{ width: `${r.pct}%` }} />
                <b>{r.pct}%</b>
              </span>
              <span role="cell">{r.withChunkPct}%</span>
              <span role="cell">{r.seconds} s</span>
              <span role="cell">{r.refusedPct.toFixed(1)}%</span>
            </motion.div>
          ))}
        </div>

        <div className="v1">
          <div className="v1-head">
            <span className="label-dark">[ HISTORICAL ]</span> {v1.label}
          </div>
          <div className="v1-grid">
            {v1.items.map((it, i) => (
              <div key={it.text} className="v1-cell">
                <Odometer value={it.value} className="odo-mid" delay={i * 120} />
                <span className="odo-k">{it.text}</span>
              </div>
            ))}
          </div>
        </div>
        <a className="text-link" href={links.quality} {...newTab(links.quality)}>
          How we measure quality →
        </a>
      </div>
    </section>
  );
}
