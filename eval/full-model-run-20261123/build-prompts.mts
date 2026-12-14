// Full model run (Nov 23): freeze one answer prompt per question (1,676) so the daily runner needs only Cloudflare.
// Order = final-test setup: 50/50 blend 0.5/(60+reranker rank) + 0.5/(60+search rank) over the search top 20, top 10 ->
// selectPassages -> buildPrompt (same calls as eval/model-swap-20261122/build-prompts.mts). Rows without reranker scores
// are skipped until scored (or use search order with --allow-search-order; recorded in "order"). Needs the eval Qdrant on 127.0.0.1:36333. No LLM calls.
// Run (repo root): node --import tsx eval/full-model-run-20261123/build-prompts.mts
import fs from "node:fs";
const HERE = "eval/full-model-run-20261123";
Object.assign(process.env, {
  QDRANT_URL: "http://127.0.0.1:36333", RERANK_ENABLED: "0", CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "",
});
for (const k of ["RETRIEVE_MODE", "RETRIEVE_SCORE_THRESHOLD", "RETRIEVE_TOP_K", "RAG_PROFILE"]) delete process.env[k];
const { selectPassages } = await import("../../src/retrieval/context.ts");
const { chunksByDocumentId } = await import("../../src/retrieval/vectorStore.ts");
const { buildPrompt } = await import("../../src/generation/promptBuilder.ts");
const { C_SYSTEM_PROMPT } = await import("../../src/generation/promptVariants.ts");
const { countTokens } = await import("../../src/generation/tokens.ts");
const { contextBudget } = await import("../../src/rag.ts");
const { contextConfig, answerSettings } = await import("../../src/config.ts");
const jl = (p: string) => fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const settings = answerSettings();
async function retry<T>(f: () => Promise<T>, tries = 8): Promise<T> {
  for (let a = 1; ; a++) {
    try { return await f(); } catch (e) {
      if (a >= tries) throw e;
      console.log("retry", a, String(e).slice(0, 120));
      await new Promise((r) => setTimeout(r, 5000 * a));
    }
  }
}
const scores = new Map<string, Record<string, number>>(jl(`${HERE}/scores.jsonl`).map((r) => [r.id, r.scores]));
const ref = new Map<string, any>();
for (const f of ["dev", "test"]) for (const q of jl(`eval/ragbench-20261115/${f}.jsonl`)) ref.set(q.id, q.answer);
for (const q of jl(`${HERE}/qasper-references.jsonl`)) ref.set(q.id, q.references);
const SET_ORDER = ["qasper-dev", "qasper-test", "ragbench-dev", "ragbench-test"];
const rows = jl(`${HERE}/candidates.jsonl`).sort((a, b) => SET_ORDER.indexOf(a.set) - SET_ORDER.indexOf(b.set));
const OUT = `${HERE}/prompts.jsonl`;
const done = new Set(jl(OUT).map((r) => r.id));
let waiting = 0, n = done.size, cacheKey = "", cache: any[] = [];
for (const r of rows) {
  if (done.has(r.id)) continue;
  const s = scores.get(r.id);
  if (!s && !process.argv.includes("--allow-search-order")) { waiting++; continue; }
  const search: number[] = r.hybrid;
  let top: number[], order = "blend";
  if (s && search.every((i) => String(i) in s)) {
    const rrRank = new Map([...search].sort((a, b) => s[String(b)] - s[String(a)]).map((i, k) => [i, k + 1]));
    top = search.map((i, k) => ({ i, v: 0.5 / (60 + rrRank.get(i)!) + 0.5 / (60 + k + 1) })).sort((a, b) => b.v - a.v).map((x) => x.i).slice(0, 10);
  } else { top = search.slice(0, 10); order = "search"; }
  const key = r.collection + "/" + r.documentId;
  if (key !== cacheKey) { cache = await retry(() => chunksByDocumentId(r.collection, r.documentId)); cacheKey = key; }
  const byIdx = new Map<number, any>(cache.map((c: any) => [c.chunkIndex, c]));
  const pick = top.map((ci, k) => { const c = byIdx.get(ci); return { text: c.text, source: c.source, page: c.page, documentId: c.documentId, chunkIndex: ci, score: 1 - k / 100 }; });
  const passages = selectPassages([{ chunks: cache, hits: pick } as any], { budgetTokens: contextBudget(r.question, [], settings.promptVariant, settings.numCtx),
    wholeMaxTokens: contextConfig.wholeDocMaxTokens, chunkedMaxTokens: settings.chunkedDocMaxTokens, titleChunk: contextConfig.titleChunk });
  const prompt = buildPrompt(r.question, passages, [], settings.promptVariant);
  const P = prompt.replace(/\s+/g, " ");
  const goldInPrompt = (r.relevant ?? []).filter((i: number) => byIdx.has(i) && P.includes(byIdx.get(i).text.replace(/\s+/g, " ").trim().slice(0, 120)));
  fs.appendFileSync(OUT, JSON.stringify({ n: ++n, id: r.id, set: r.set, source: r.source, format: r.format, group: r.group,
    question: r.question, reference: ref.get(r.id) ?? null, relevant: r.relevant, top10: top, order,
    goldInTop10: (r.relevant ?? []).some((i: number) => top.includes(i)), goldInPrompt, topDense: r.topDense, gatePass: (r.topDense ?? 0) >= 0.63,
    llama3Tokens: countTokens(C_SYSTEM_PROMPT) + countTokens(prompt), prompt }) + "\n");
  if (n % 100 === 0) console.log(JSON.stringify({ done: n, of: rows.length }));
}
console.log(JSON.stringify({ finished: true, total: n, of: rows.length, waitingForScores: waiting }));
process.exit(0);
