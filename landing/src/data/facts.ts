// Real LocalCortex facts, each with the file it comes from. Nothing here is invented;
// historical numbers are labelled as such where they are shown.

// The docs live on the same site, under /docs (localcortex.space/docs).
export const DOCS = "/docs";
export const GITHUB = "https://github.com/Sekharendu/LocalCortex";

export const CONTACT = {
  linkedin: "https://www.linkedin.com/in/sekharendu-dey/",
  x: "https://x.com/sekharenducodes",
  bug: `${GITHUB}/issues/new`,
};

// The Worker's public /visits address, set when the site is built (worker/README.md, step 5). Empty = no visit count.
export const VISITS_URL = String(import.meta.env.VITE_VISITS_URL ?? "").trim();

/** Off-site links open in a new tab; the docs open in this one. */
export const newTab = (href: string) =>
  /^https?:/.test(href) ? { target: "_blank", rel: "noreferrer" } : {};

export const links = {
  quickstart: `${DOCS}/quickstart`,
  usingApp: `${DOCS}/using-the-app`,
  spaces: `${DOCS}/spaces`,
  ingestion: `${DOCS}/how-it-works/ingestion`,
  retrieval: `${DOCS}/how-it-works/retrieval`,
  answering: `${DOCS}/how-it-works/answering`,
  memory: `${DOCS}/how-it-works/memory`,
  architecture: `${DOCS}/how-it-works/architecture`,
  leaves: `${DOCS}/accounts#what-leaves-your-machine`,
  quality: `${DOCS}/evaluation/measuring-quality`,
  tried: `${DOCS}/evaluation/what-we-tried`,
  api: `${DOCS}/reference/api`,
  // Cloudflare's Workers AI data-usage page ("No training", checked 2026-12-17).
  cloudflareData: "https://developers.cloudflare.com/workers-ai/platform/data-usage/",
};

// src/generation/refusal.ts / promptBuilder.ts
export const REFUSAL = "I could not find any relevant information in the knowledge base to answer this question.";

// src/generation/models.ts — answer models on Cloudflare Workers AI, picked in the composer.
export const models = [
  { id: "gemma", name: "Gemma 4 26B", note: "Most accurate", isDefault: true },
  { id: "glm", name: "GLM 4.7 Flash", note: "Slower on long answers", isDefault: false },
  { id: "granite", name: "Granite 4.0 Micro", note: "Fastest, cheapest", isDefault: false },
] as const;

// eval/full-model-run-20261123/progress.md (updated 2026-12-10) and grade.md.
// "Right" is a rough automatic grade, not a hand check.
export const fullRun = {
  date: "Dec 10, 2026",
  files: 739, // 250 QASPER files + 489 distinct PDFs in eval/ragbench-20261115/dev.jsonl and test.jsonl
  questions: 1676,
  sets: "QASPER (871) + RAGBench ordinary PDFs (805)",
  rows: [
    { model: "Gemma 4 26B", right: 1108, graded: 1672, pct: 66, withChunkPct: 73, seconds: 3.1, refusedPct: 15.0 },
    { model: "GLM 4.7 Flash", right: 982, graded: 1672, pct: 59, withChunkPct: 65, seconds: 4.6, refusedPct: 10.8 },
    { model: "Granite 4.0 Micro", right: 881, graded: 1674, pct: 53, withChunkPct: 58, seconds: 2.7, refusedPct: 22.3 },
  ],
};

// eval/full-model-run-20261123/topk.md: the shipped "blend" order, R@10 over all 1,580 questions that
// have a labelled passage. The held-out questions were never used to tune the search:
// 401 of 471 with the passage in the top 10, eval/final-test-20261117/README.md.
export const passageFound = { pct: 84, top: 10, questions: 1580, heldOut: { questions: 471, pct: 85 } };

// AGENTS.md / docs measuring-quality.mdx — the first version, answering with local llama3 on CPU.
export const v1 = {
  label: "V1 · local llama3 on a laptop CPU · Sep 2026",
  items: [
    { value: "61/62", text: "answers read by hand and judged correct" },
    { value: "14/14", text: "questions that should be refused were refused" },
    { value: "10/10", text: "questions about missing topics refused (hallucination test)" },
    { value: "105/113", text: "questions with the right passage ranked first" },
  ],
};

// data/answer-style-2026-09-25T17-12-42-074Z.json (row 1) and
// data/rerank-compare-2026-11-24T12-13-21-089Z.json (handbook set, first question).
export const inspected = {
  question: "How many vacation days do I get per year?",
  score: 0.822, // its top match in the threshold calibration run
  candidates: 20, // RERANK_CANDIDATES
  toContext: 10, // RERANK_TOP_K; rerank-compare: on → rank 1, 10 returned
  rankWithRerank: 1,
  answer:
    "Full-time employees accrue 15 days of paid vacation per year during their first five years of service. After five years, the accrual rate increases to 20 days per year.",
  answerFrom: "answer style check, Sep 25 2026 (local llama3)",
  source: "eval-corpus.txt",
  followUp: { q: "And after five years?", a: "After five years, the accrual rate increases to 20 days per year." },
};
