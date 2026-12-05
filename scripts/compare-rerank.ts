/**
 * Reranker on vs off through the app's own retrieval path (retrieveForQuestion: search ->
 * local rerank + blend -> the chunks handed to context assembly). No generation, so no
 * Cloudflare calls. A question counts as found at k if a chunk containing one of its
 * expectedSubstrings is in the first k chunks.
 *   npx tsx scripts/compare-rerank.ts                      # handbook (rag) + large corpus (rag-large)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { retrieveForQuestion } from "../src/rag.js";
import { rerankConfig, contextConfig } from "../src/config.js";
import { loadLocalReranker } from "../src/retrieval/localReranker.js";

const sets = [
  { name: "handbook", collection: "rag", file: "data/eval-set.json" },
  { name: "large corpus", collection: "rag-large", file: "data/large-eval-set.json" },
];
type Entry = { question: string; expectedSubstrings: string[] };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
const rankOf = (chunks: { text: string }[], e: Entry) =>
  chunks.findIndex((c) => e.expectedSubstrings.some((x) => norm(c.text).includes(norm(x)))) + 1 || null;

// Only the chunk order matters here; skip neighbour/whole-document assembly.
contextConfig.expand = false;
const retry = async <T>(f: () => Promise<T>) => { try { return await f(); } catch { return f(); } };
await loadLocalReranker();
const rows: unknown[] = [];
for (const s of sets) {
  const entries: Entry[] = JSON.parse(readFileSync(s.file, "utf8"));
  const tally = { off: [0, 0, 0, 0], on: [0, 0, 0, 0] } as Record<string, number[]>;
  const ms = { off: 0, on: 0 } as Record<string, number>;
  for (const e of entries) {
    const row: Record<string, unknown> = { set: s.name, question: e.question };
    for (const mode of ["off", "on"] as const) {
      rerankConfig.enabled = mode === "on"; rerankConfig.backend = mode === "on" ? "local" : "off";
      const t = Date.now();
      const { chunks } = await retry(() => retrieveForQuestion(e.question, { collection: s.collection }));
      ms[mode] += Date.now() - t;
      const r = rankOf(chunks, e);
      row[mode] = { rank: r, returned: chunks.length };
      [1, 5, 10, chunks.length].forEach((k, i) => { if (r !== null && r <= k) tally[mode][i]++; });
    }
    rows.push(row);
  }
  const n = entries.length;
  const fmt = (m: string) => `@1 ${tally[m][0]}  @5 ${tally[m][1]}  @10 ${tally[m][2]}  in-context ${tally[m][3]}  (${(ms[m] / n / 1000).toFixed(1)} s/q)`;
  console.log(`\n${s.name} (${n} questions)\n  off (search top 15): ${fmt("off")}\n  on  (20 -> blend -> 10): ${fmt("on")}`);
}
const out = `data/rerank-compare-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(out, JSON.stringify(rows, null, 1));
console.log(`\nper-question ranks: ${out}`);
