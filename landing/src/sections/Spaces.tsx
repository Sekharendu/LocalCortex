import { useEffect, useRef, useState } from "react";
import { SectionHead } from "../components/Text";
import { links, newTab } from "../data/facts";
import { createPlanets, type PlanetScene, type PlanetSpec } from "../lib/planets";

// Example Spaces: the names, files and chats are made up to show the idea (labelled "example" on the page).
const SPACES: PlanetSpec[] = [
  {
    name: "General",
    tint: "#c9ccd4",
    files: ["employee-handbook.pdf", "notes.md"],
    chats: ["How many vacation days do I get?"],
  },
  {
    name: "Thesis",
    tint: "#dfe1ff",
    files: ["chapter-2-draft.docx", "related-work.pdf", "interview-notes.txt"],
    chats: ["Which papers use QASPER?", "Summarise chapter 2"],
  },
  {
    name: "Job search",
    tint: "#bcd0c9",
    files: ["resume.pdf", "cover-letter.docx"],
    chats: ["What projects are on my resume?"],
  },
];

// docs/decisions.md 2026-11-22 (Spaces) and 2026-12-15 (sidebar).
const FACTS = [
  { k: "Kept apart", v: "A chat only searches the files in its own Space. Files from other Spaces never reach the answer." },
  { k: "General", v: "Files and chats from before Spaces, and anything added without one, land in the General Space." },
  { k: "Empty is fine", v: "A new Space with no files still lets you chat, with a nudge to add some." },
  { k: "Delete with a count", v: "Deleting a Space first shows how many chats and files go with it." },
];

/** //03 — what a Space is: a planet with its own files in orbit. A chat on it only reaches its own moons. */
export function Spaces() {
  const [pick, setPick] = useState<{ space: number; chat: number | null }>({ space: 1, chat: null });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scene = useRef<PlanetScene | null>(null);
  const space = SPACES[pick.space];
  const others = SPACES.filter((s) => s !== space).map((s) => s.name);

  useEffect(() => {
    if (!canvasRef.current) return;
    const made = createPlanets(canvasRef.current, SPACES, {
      space: (i) => setPick({ space: i, chat: null }),
      chat: (i) => setPick((now) => ({ ...now, chat: i })),
    });
    scene.current = made;
    return () => {
      made.destroy();
      scene.current = null;
    };
  }, []);
  useEffect(() => scene.current?.show(pick.space, pick.chat), [pick]);

  return (
    <section id="spaces" className="sheet dark sheet-up" data-theme="dark">
      <div className="wrap">
        <SectionHead n="03" title="Spaces" tag="FILES + CHATS, KEPT APART" />
        <h2 className="display spaces-title">
          One Space per project. <span className="grad-text">Its chats only read its files.</span>
        </h2>
        <p className="spaces-lede">
          Each planet is a Space. Its files are the moons, its chats are the lights. Drag to spin it, then click a light
          to see what that chat can search.
        </p>

        <div className="orbit">
          <div className="orbit-sky">
            <canvas ref={canvasRef} aria-hidden />
            <div className="orbit-spin">
              <button type="button" aria-label="Spin the planet left" onClick={() => scene.current?.spin(-0.8)}>
                [ ← ]
              </button>
              <span aria-hidden>drag to spin</span>
              <button type="button" aria-label="Spin the planet right" onClick={() => scene.current?.spin(0.8)}>
                [ → ]
              </button>
            </div>
          </div>

          <div className="orbit-panel">
            <div className="tabs" role="group" aria-label="Choose a Space">
              {SPACES.map((s, i) => (
                <button key={s.name} type="button" aria-pressed={i === pick.space} onClick={() => setPick({ space: i, chat: null })}>
                  {s.name}
                </button>
              ))}
            </div>
            <p className="orbit-k">
              <i className="key-light" /> chats
            </p>
            <ul className="orbit-chats">
              {space.chats.map((c, i) => (
                <li key={c}>
                  <button type="button" aria-pressed={i === pick.chat} onClick={() => setPick({ ...pick, chat: i })}>
                    {c}
                  </button>
                </li>
              ))}
            </ul>
            <p className="orbit-k">
              <i className="key-moon" /> files
            </p>
            <ul className="orbit-files" data-lit={pick.chat !== null}>
              {space.files.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="orbit-result" aria-live="polite">
              {pick.chat === null ? (
                "Pick a chat to see what it searches."
              ) : (
                <>
                  <b>Searches {space.files.length} files in {space.name}.</b> {others.join(" and ")} are never searched.
                </>
              )}
            </p>
          </div>
        </div>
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
