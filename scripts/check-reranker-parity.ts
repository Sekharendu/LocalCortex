/**
 * Parity check: the Node local reranker (src/retrieval/localReranker.ts) against the Python
 * scores saved by eval/full-model-run-20261123/score_pairs.py. Same model, same inputs.
 *
 * Expect small differences: int8 dynamic quantization scales activations per batch tensor, so a
 * pair's score depends on which passages share its batch, and the saved file reuses scores from
 * earlier runs with other batches (Python today vs its own saved scores: max diff 1.47, top-10 set
 * equal on 30/40). Node vs Python on identical batches of 8 was exact (max diff 0.00000, 40/40;
 * Nov 24).
 *   npx tsx scripts/check-reranker-parity.ts [--rows 40]
 */
import { readFileSync } from "node:fs";
import { scoreLocal, loadLocalReranker } from "../src/retrieval/localReranker.js";

const dir = "eval/full-model-run-20261123";
const rowsWanted = Number(process.argv[process.argv.indexOf("--rows") + 1] || 40);
const jl = (f: string) => readFileSync(`${dir}/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const saved = new Map(jl("scores.jsonl").map((r) => [r.id, r.scores as Record<string, number>]));
const all = jl("candidates.jsonl");
const step = Math.max(1, Math.floor(all.length / rowsWanted));
const rows = all.filter((_, i) => i % step === 0).slice(0, rowsWanted);

const t0 = Date.now(); await loadLocalReranker(); console.log(`load ${Date.now() - t0} ms`);
let maxDiff = 0, pairs = 0, sameOrder = 0, sameTop10 = 0, ms = 0;
for (const r of rows) {
  const keys = Object.keys(r.texts).filter((k) => k in saved.get(r.id)!);
  const t = Date.now();
  const node = await scoreLocal(r.query, keys.map((k) => r.texts[k]));
  ms += Date.now() - t;
  const py = keys.map((k) => saved.get(r.id)![k]);
  node.forEach((v, i) => { maxDiff = Math.max(maxDiff, Math.abs(v - py[i])); pairs++; });
  const order = (s: number[]) => keys.map((_, i) => i).sort((a, b) => s[b] - s[a]).join(",");
  if (order(node) === order(py)) sameOrder++;
  const top = (s: number[]) => keys.map((_, i) => i).sort((a, b) => s[b] - s[a]).slice(0, 10).sort().join(",");
  if (top(node) === top(py)) sameTop10++;
}
console.log(`${rows.length} questions, ${pairs} pairs: max |node - python| = ${maxDiff.toFixed(4)}`);
console.log(`identical full order ${sameOrder}/${rows.length}, identical top-10 set ${sameTop10}/${rows.length}`);
console.log(`scoring ${(ms / rows.length / 1000).toFixed(2)} s per question (${(pairs / rows.length).toFixed(0)} pairs)`);
