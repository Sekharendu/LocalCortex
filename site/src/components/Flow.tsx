import { Link } from "react-router-dom";
import { ChevronRightIcon } from "./Icons";

// The "How it works" flow on the Overview: four steps in order, each a link to
// its page. A bar under the steps shows where each one runs; the step that runs
// on Cloudflare is dashed, like its part of the bar. Narrow columns stack it.

type Step = { title: string; body: string; href: string; where: "local" | "remote" };

const STEPS: Step[] = [
  { title: "Upload & chunk", body: "Files are read, split into passages and embedded.", href: "/how-it-works/ingestion", where: "local" },
  { title: "Find passages", body: "Hybrid search pulls the closest 20. Nothing close means no answer.", href: "/how-it-works/retrieval", where: "local" },
  { title: "Rerank", body: "A small model on your CPU keeps the best 10.", href: "/how-it-works/reranking", where: "local" },
  { title: "Answer", body: "The model you picked writes the answer and cites its passages.", href: "/how-it-works/answering", where: "remote" },
];

const WHERE = { local: "On your machine", remote: "Cloudflare" };

export function Flow() {
  return (
    <div className="flow-wrap">
      <ol className="flow">
        {STEPS.map((s, i) => (
          <li key={s.href}>
            <Link className={s.where === "remote" ? "card flow-step is-remote" : "card flow-step"} to={s.href}>
              <span className="flow-num">{String(i + 1).padStart(2, "0")}</span>
              <span className="card-title">
                {s.title}
                <ChevronRightIcon />
              </span>
              <span className="flow-body">{s.body}</span>
              <span className="flow-where">[ {WHERE[s.where].toUpperCase()} ]</span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="flow-lanes" aria-hidden="true">
        <span className="flow-lane">[ ON YOUR MACHINE ]</span>
        <span className="flow-lane is-remote">[ CLOUDFLARE ]</span>
      </div>
    </div>
  );
}
