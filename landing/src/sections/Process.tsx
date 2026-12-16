import { motion } from "motion/react";
import { SectionHead } from "../components/Text";
import { links, models, newTab } from "../data/facts";
import { reducedMotion } from "../lib/glyphs";

const STAGES = [
  { k: "Read", where: "your machine", text: "Loads .txt, .md, .pdf and .docx, keeping line breaks and headings." },
  { k: "Split", where: "your machine", text: "Cuts along headings, then paragraphs, lines and sentences." },
  { k: "Embed", where: "your machine", text: "nomic-embed-text through Ollama turns each passage into a vector." },
  { k: "Store", where: "your machine", text: "Qdrant keeps the vectors; Postgres keeps your chats." },
  { k: "Search", where: "your machine", text: "Matches the question, applies the 0.63 gate, reranks the top 20." },
  {
    k: "Answer",
    where: "Cloudflare Workers AI",
    text: `${models.map((m) => m.name).join(", ")} write the answer from the chosen passages.`,
  },
];

/**
 * //04 — the six stages as plain cards. //03 already rides a line along the route, so this one
 * doesn't repeat it: the cards rise in a stagger once, and that's all.
 */
export function Process() {
  return (
    <section id="process" className="sheet paper sheet-up" data-theme="paper">
      <div className="wrap">
        <SectionHead n="04" title="How it works" tag="6 STAGES" />
        <h2 className="display process-title">
          Five steps on your machine. <span className="ink-gold">One in the cloud, said plainly.</span>
        </h2>
        <motion.ol
          className="stages"
          initial={reducedMotion() ? false : "hidden"}
          whileInView="shown"
          viewport={{ once: true, amount: 0.3 }}
          variants={{ shown: { transition: { staggerChildren: 0.08 } } }}
        >
          {STAGES.map((s, i) => (
            <motion.li
              key={s.k}
              className={`stage-card on ${s.where !== "your machine" ? "cloud" : ""}`}
              variants={{ hidden: { opacity: 0, y: 18 }, shown: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.2, 0.7, 0.1, 1] } } }}
            >
              <span className="stage-n">0{i + 1}</span>
              <h3>{s.k}</h3>
              <p>{s.text}</p>
              <span className="stage-where">[ {s.where} ]</span>
            </motion.li>
          ))}
        </motion.ol>
        <p className="process-note">
          Follow-ups that point back, like “what about his projects?”, are rewritten into a full question before the search.{" "}
          <a href={links.architecture} {...newTab(links.architecture)}>
            Architecture →
          </a>
        </p>
      </div>
    </section>
  );
}
