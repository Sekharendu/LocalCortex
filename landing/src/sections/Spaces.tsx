import { useState } from "react";
import { motion } from "motion/react";
import { SectionHead } from "../components/Text";
import { links, newTab } from "../data/facts";
import { reducedMotion } from "../lib/glyphs";

// Planet, from Fluent UI System Icons (planet-20-regular / planet-20-filled; MIT, (c) Microsoft Corporation),
// the same paths as the app's SpaceIcon in web/src/components/Icons.tsx.
const PLANET_REGULAR =
  "M10 3.5a6.5 6.5 0 0 0-6.468 7.153c-.5.053-.818.011-1.009-.059a7.6 7.6 0 0 1 .018-1.38c-.827.123-1.327.571-1.484.98a.78.78 0 0 0 .04.68c.122.22.385.47.889.657c.61.226 1.568.198 2.922-.147c1.334-.34 2.973-.966 4.892-1.839c1.941-.882 3.64-1.537 5.055-1.898c1.397-.357 2.605-.452 3.512-.116c.661.245 1.144.626 1.409 1.109c.267.488.284 1.03.1 1.518c-.342.903-1.324 1.57-2.596 1.654a7.503 7.503 0 0 1-13.823 1.856a9 9 0 0 0 1.088-.132a6.5 6.5 0 0 0 11.923-4.19c.5-.052.819-.01 1.009.06a7.6 7.6 0 0 1-.018 1.383c.828-.123 1.326-.573 1.48-.984a.8.8 0 0 0-.04-.684c-.121-.22-.382-.468-.879-.652c-.61-.226-1.565-.198-2.917.147c-1.333.34-2.97.967-4.89 1.84c-1.94.882-3.64 1.536-5.058 1.897c-1.4.357-2.609.452-3.516.116c-.666-.247-1.152-.63-1.418-1.113a1.78 1.78 0 0 1-.098-1.52c.345-.899 1.33-1.56 2.597-1.646a7.503 7.503 0 0 1 13.824-1.858a9 9 0 0 0-1.089.132A6.5 6.5 0 0 0 10 3.5";
const PLANET_FILLED =
  "M2.72 8.19a7.503 7.503 0 0 1 13.824-1.858c-.668.035-1.358.167-2.047.349c-1.222.323-2.628.858-4.207 1.548l-.004-.008l-.91.414c-1.909.867-3.437 1.466-4.64 1.784c-1.244.329-1.9.29-2.213.175a7.6 7.6 0 0 1 .018-1.38c-.826.124-1.326.572-1.482.98a.78.78 0 0 0 .04.68c.121.22.385.47.889.657c.61.226 1.567.198 2.921-.147c1.335-.34 2.974-.966 4.893-1.839c1.941-.882 3.639-1.536 5.055-1.898c1.397-.357 2.604-.452 3.512-.116c.66.245 1.143.626 1.408 1.109c.268.488.284 1.03.1 1.519c-.341.902-1.325 1.57-2.597 1.653a7.503 7.503 0 0 1-13.823 1.856c.667-.035 1.357-.167 2.046-.349c1.222-.323 2.628-.858 4.207-1.548l.004.008l.91-.414c1.909-.867 3.437-1.466 4.64-1.784c1.244-.329 1.9-.29 2.213-.175a7.6 7.6 0 0 1-.018 1.383c.83-.122 1.327-.573 1.482-.984a.8.8 0 0 0-.04-.684c-.121-.22-.382-.468-.879-.652c-.61-.226-1.566-.198-2.918.147c-1.332.34-2.97.967-4.888 1.84c-1.942.882-3.642 1.536-5.06 1.898c-1.399.356-2.608.45-3.516.115c-.665-.247-1.15-.63-1.417-1.113a1.78 1.78 0 0 1-.098-1.52c.344-.898 1.328-1.56 2.595-1.646";

function Planet({ filled }: { filled: boolean }) {
  return (
    <svg width={22} height={22} viewBox="0 0 20 20" fill="currentColor" stroke="currentColor" strokeWidth="0.65" strokeLinejoin="round" aria-hidden>
      <path d={filled ? PLANET_FILLED : PLANET_REGULAR} />
    </svg>
  );
}

// Example Spaces: the names, files and chats are made up to show the idea (labelled "example" on the page).
const SPACES = [
  {
    name: "General",
    files: ["employee-handbook.pdf", "notes.md"],
    chats: ["How many vacation days do I get?"],
    question: "How many vacation days do I get?",
  },
  {
    name: "Thesis",
    files: ["chapter-2-draft.docx", "related-work.pdf", "interview-notes.txt"],
    chats: ["Which papers use QASPER?", "Summarise chapter 2"],
    question: "Which papers use QASPER?",
  },
  {
    name: "Job search",
    files: ["resume.pdf", "cover-letter.docx"],
    chats: ["What projects are on my resume?"],
    question: "What projects are on my resume?",
  },
];

// docs/decisions.md 2026-11-22 (Spaces) and 2026-12-15 (sidebar).
const FACTS = [
  { k: "Kept apart", v: "A chat only searches the files in its own Space. Files from other Spaces never reach the answer." },
  { k: "General", v: "Files and chats from before Spaces, and anything added without one, land in the General Space." },
  { k: "Empty is fine", v: "A new Space with no files still lets you chat, with a nudge to add some." },
  { k: "Delete with a count", v: "Deleting a Space first shows how many chats and files go with it." },
];

/** //03 — what a Space is. Pick a Space: its files light up, the others stay out of the search. */
export function Spaces() {
  const [active, setActive] = useState(1);
  const rm = reducedMotion();
  const q = SPACES[active];

  return (
    <section id="spaces" className="sheet paper sheet-up" data-theme="paper">
      <div className="wrap">
        <SectionHead n="03" title="Spaces" tag="FILES + CHATS, KEPT APART" />
        <h2 className="display spaces-title">
          One Space per project. <span className="ink-gold">Its chats only read its files.</span>
        </h2>
        <p className="spaces-lede">
          A Space holds your files and any number of chats about them. Pick one below to see what a question asked
          there can search.
        </p>

        <div className="spaces-ask" aria-live="polite">
          <span className="spaces-ask-k">asked in {q.name}</span>
          <span className="spaces-ask-q">“{q.question}”</span>
          <span className="spaces-ask-r">
            searches {q.files.length} files · {SPACES.length - 1} other Spaces not searched
          </span>
        </div>

        <motion.ul
          className="spaces-cards"
          initial={rm ? false : "hidden"}
          whileInView="shown"
          viewport={{ once: true, amount: 0.3 }}
          variants={{ shown: { transition: { staggerChildren: 0.08 } } }}
        >
          {SPACES.map((s, i) => {
            const on = i === active;
            return (
              <motion.li
                key={s.name}
                variants={{ hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0, transition: { duration: 0.5 } } }}
              >
                <button
                  className={`space-card ${on ? "on" : ""}`}
                  onClick={() => setActive(i)}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  aria-pressed={on}
                >
                  <span className="space-head">
                    <Planet filled={!on} />
                    <span className="space-name">{s.name}</span>
                    <span className="space-state">{on ? "searched" : "not searched"}</span>
                  </span>
                  <span className="space-k">files</span>
                  <span className="space-list">
                    {s.files.map((f) => (
                      <span key={f} className="space-file">
                        {f}
                      </span>
                    ))}
                  </span>
                  <span className="space-k">chats</span>
                  <span className="space-list">
                    {s.chats.map((c) => (
                      <span key={c} className="space-chat">
                        {c}
                      </span>
                    ))}
                  </span>
                </button>
              </motion.li>
            );
          })}
        </motion.ul>
        <div className="spaces-foot">
          <span>example Spaces, files and chats</span>
          <a href={links.spaces} {...newTab(links.spaces)}>
            Spaces &amp; files →
          </a>
        </div>

        <dl className="spaces-facts">
          {FACTS.map((f, i) => (
            <div key={f.k}>
              <dt>
                <span className="spaces-n">0{i + 1}</span> {f.k}
              </dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
