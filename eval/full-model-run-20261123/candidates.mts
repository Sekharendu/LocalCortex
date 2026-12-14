// Full model run (Nov 23): search top 20 for every question in the four sets, inside the question's own document.
// Same setup as the final test (eval/final-test-20261117/candidates.mts): app retrieve(), hybrid rrf, topK 20, gate off,
// documentScope = that document; plus a dense top-1 for the 0.63 gate. Test-set rows already exist there and are copied.
// No Cloudflare calls. Resumable: one line per question in candidates.jsonl.
// Run (repo root): node --import tsx eval/full-model-run-20261123/candidates.mts qasper-dev-pdf|qasper-dev-docx|ragbench-dev|copy-test
import fs from "node:fs";
const HERE = "eval/full-model-run-20261123";
const OUT = `${HERE}/candidates.jsonl`;
const QDRANT = "http://127.0.0.1:36333";
const RB_STATE = "X:/LocalCortex-ragbench/state";
const QS = "C:/Users/hp/.codex/visualizations/2026/10/29/01a1861e-e89a-7d02-8dd1-60d661cf470a/qasper-scoped-hybrid-r4";
const job = process.argv[2];
const jl = (p: string) => fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const done = new Set(fs.existsSync(OUT) ? jl(OUT).map((r) => r.id) : []);
const write = (r: any) => { fs.appendFileSync(OUT, JSON.stringify(r) + "\n"); done.add(r.id); };

if (job === "copy-test") {
  const FT = "eval/final-test-20261117";
  let n = 0;
  for (const [f, set] of [["candidates-qasper-pdf.jsonl", "qasper-test"], ["candidates-qasper-docx.jsonl", "qasper-test"], ["candidates-ragbench.jsonl", "ragbench-test"]]) {
    const coll = f.includes("ragbench") ? "eval-ragbench-test-20261117" : `eval-qasper-full2-20261028-primary-r3-${f.includes("docx") ? "docx" : "pdf"}`;
    for (const r of jl(`${FT}/${f}`)) if (!done.has(r.id)) { write({ ...r, set, collection: coll }); n++; }
  }
  const rb = jl("eval/ragbench-20261115/test.jsonl").filter((q) => !done.has(q.id));
  console.log(JSON.stringify({ copied: n, ragbenchTestWithoutCandidates: rb.map((q) => q.id) }));
  process.exit(0);
}

let collection: string, stats: string, docStore: string;
type Job = { id: string; set: string; source: string; format: string; documentId: string; question: string; group: string; relevant: number[] | null };
const jobs: Job[] = [];
if (job === "ragbench-dev") {
  collection = "eval-ragbench-dev-20261115"; stats = `${RB_STATE}/sparse-stats.json`; docStore = `${RB_STATE}/documents.json`;
  const docId = new Map<string, string>(jl(`${RB_STATE}/ingest-dev.jsonl`).filter((r) => r.ok).map((r) => [r.path, r.documentId]));
  // Labels from the dev rerank candidates (score.mts rules) where the question had one.
  const lab = new Map<string, number[]>(jl("eval/ragbench-20261115/rerank/candidates.jsonl").map((r) => [r.id, r.relevant]));
  for (const q of jl("eval/ragbench-20261115/dev.jsonl"))
    jobs.push({ id: q.id, set: "ragbench-dev", source: q.source, format: "pdf", documentId: docId.get(q.path) ?? "", question: q.question,
      group: lab.has(q.id) ? "answerable" : "unlocated", relevant: lab.get(q.id) ?? [] });
} else if (job === "qasper-dev-pdf" || job === "qasper-dev-docx") {
  const fmt = job.endsWith("docx") ? "docx" : "pdf";
  collection = `eval-qasper-full2-20261028-primary-r3-${fmt}`; stats = `${QS}/${fmt}/sparse-stats.json`; docStore = `${QS}/${fmt}/documents.json`;
  for (const l of jl("eval/scenario1-top5-mrr-20261112/labels.auto.jsonl")) if (l.format === fmt)
    jobs.push({ id: l.caseId, set: "qasper-dev", source: "qasper", format: fmt, documentId: l.documentId, question: l.question,
      group: l.allReferencesUnanswerable ? "unanswerable" : l.relevantChunks?.length ? "answerable" : "no-answer-passage", relevant: l.relevantChunks ?? [] });
} else throw new Error("usage: qasper-dev-pdf | qasper-dev-docx | ragbench-dev | copy-test");

Object.assign(process.env, {
  QDRANT_URL: QDRANT, OLLAMA_URL: "http://127.0.0.1:11434", QDRANT_COLLECTION: collection!,
  DOC_STORE_PATH: docStore!, SPARSE_STATS_PATH: stats!,
  OLLAMA_EMBED_MODEL: "nomic-embed-text", OLLAMA_EMBED_DIM: "768", OLLAMA_EMBED_PREFIXES: "1",
  RETRIEVE_FUSION: "rrf", RERANK_ENABLED: "0", CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "",
});
for (const k of ["RETRIEVE_MODE", "RETRIEVE_SCORE_THRESHOLD", "RETRIEVE_TOP_K"]) delete process.env[k];
const { retrieve } = await import("../../src/retrieval/retriever.ts");
const { expandAcronyms } = await import("../../src/retrieval/acronyms.ts");
async function retry<T>(f: () => Promise<T>, tries = 8): Promise<T> {
  for (let a = 1; ; a++) {
    try { return await f(); } catch (e) {
      if (a >= tries) throw e;
      console.log("retry", a, String(e).slice(0, 120));
      await new Promise((r) => setTimeout(r, 5000 * a));
    }
  }
}
let n = 0; const t0 = Date.now();
const missing = jobs.filter((j) => !j.documentId).map((j) => j.id);
if (missing.length) console.log(JSON.stringify({ warning: "no documentId", missing }));
for (const j of jobs) {
  if (done.has(j.id) || !j.documentId) continue;
  const scope = { status: "resolved" as const, references: [], documentIds: [j.documentId] };
  const hy: any[] = await retry(() => retrieve(j.question, { mode: "hybrid", topK: 20, scoreThreshold: -1, collection, documentScope: scope } as any));
  const de: any[] = await retry(() => retrieve(j.question, { mode: "dense", topK: 1, scoreThreshold: -1, collection, documentScope: scope } as any));
  if (hy.some((h) => h.documentId !== j.documentId)) throw new Error("search escaped the document " + j.id);
  write({ id: j.id, set: j.set, source: j.source, format: j.format, group: j.group, collection, documentId: j.documentId,
    question: j.question, query: expandAcronyms(j.question), relevant: j.relevant, topDense: de[0]?.score ?? null,
    hybrid: hy.map((h) => h.chunkIndex), texts: Object.fromEntries(hy.map((h) => [h.chunkIndex, h.text])) });
  if (++n % 50 === 0) console.log(JSON.stringify({ job, done: n, of: jobs.length, sec: Math.round((Date.now() - t0) / 1000) }));
}
console.log(JSON.stringify({ finished: true, job, wroteThisRun: n, of: jobs.length }));
process.exit(0);
