import path from "node:path";
import { existsSync } from "node:fs";
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RerankingError } from "../errors.js";
import { rerankConfig } from "../config.js";
import type { RetrievedChunk } from "./retriever.js";
import { WORKER_ARG, type FromWorker, type ToWorker } from "./rerankWorker.js";

export { pairIds } from "./rerankWorker.js";

/**
 * Local cross-encoder reranker: int8 bge-reranker-v2-m3 (ONNX) run through
 * @huggingface/transformers (onnxruntime-node, CPU) in its own process, see rerankWorker.ts. Chosen on Nov 17 (docs/decisions.md):
 * blended 50/50 with the search order it beat search alone on QASPER and ordinary PDFs.
 *
 * Inputs are built by hand to match the Python reference used in the evaluation
 * (HF tokenizer, truncation "only_second", max 512): `<s> query </s></s> passage </s>`,
 * cutting only the passage and keeping the final `</s>`. transformers.js's own pair
 * truncation cuts the tail, final `</s>` included, which shifts scores.
 */

/** Questions waiting for the CPU at most; more fall back to search order instead of piling up. */
const MAX_WAITING = 4;

interface Pending { resolve(scores: number[]): void; reject(err: Error): void }

let starting: Promise<ChildProcess> | null = null;
let pending: Pending | null = null;
let nextId = 0;
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

export function localModelDir(): string {
  return path.resolve(rerankConfig.modelDir);
}

/** Start the process and load the model, once. After a failed load or a crash the
 * next question starts a new one. */
export function loadLocalReranker(): Promise<ChildProcess> {
  if (!starting) {
    const mine = (starting = startWorker());
    mine.catch(() => { if (starting === mine) starting = null; });
  }
  return starting;
}

function startWorker(): Promise<ChildProcess> {
  const dir = localModelDir();
  if (!existsSync(path.join(dir, "onnx", "model_int8.onnx"))) {
    return Promise.reject(new RerankingError(`Local reranker model not found in ${dir} (expected onnx/model_int8.onnx; set RERANK_MODEL_DIR)`));
  }
  return new Promise((resolve, reject) => {
    // .ts under tsx and vitest, .js in dist/.
    const file = new URL(`./rerankWorker${path.extname(new URL(import.meta.url).pathname)}`, import.meta.url);
    const worker = fork(fileURLToPath(file), [WORKER_ARG, dir]);
    let ended = false; // "error" can be followed by "exit"
    const died = (cause: Error) => {
      if (ended) return;
      ended = true;
      starting = null;
      const err = new RerankingError(`Local reranker stopped: ${cause.message}`, { cause });
      reject(err);
      pending?.reject(err);
      pending = null;
    };
    worker.on("error", died);
    worker.on("exit", (code, signal) => died(new Error(`exit ${signal ?? code}`)));
    worker.on("message", (m: FromWorker) => {
      if (m.type === "ready") {
        hold(worker, false);
        resolve(worker);
        return;
      }
      if (m.type === "scores") pending?.resolve(m.scores);
      else pending?.reject(new RerankingError(m.error));
      pending = null;
    });
  });
}

/** Only a reranker that is working keeps this process alive; an idle one must not. */
function hold(worker: ChildProcess, on: boolean): void {
  if (on) { worker.ref(); worker.channel?.ref(); }
  else { worker.unref(); worker.channel?.unref(); }
}

/** One scoring round trip. The queue below guarantees there is never more than one. */
async function scoreNow(query: string, passages: string[], signal?: AbortSignal): Promise<number[]> {
  const worker = await loadLocalReranker();
  signal?.throwIfAborted(); // the load can take seconds
  const id = nextId++;
  const send = (m: ToWorker) => { if (worker.connected) worker.send(m); };
  const cancel = () => send({ type: "cancel", id });
  hold(worker, true);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await new Promise<number[]>((resolve, reject) => {
      if (!worker.connected) return reject(new RerankingError("Local reranker stopped"));
      pending = { resolve, reject };
      send({ type: "score", id, query, passages });
    });
  } catch (err) {
    signal?.throwIfAborted();
    throw err;
  } finally {
    signal?.removeEventListener("abort", cancel);
    hold(worker, false);
  }
}

/**
 * Relevance logits for each passage, in input order. One question is scored at a time
 * (the CPU is shared with Ollama); at most MAX_WAITING more wait, beyond that this
 * throws so the caller keeps the search order.
 */
export async function scoreLocal(query: string, passages: string[], signal?: AbortSignal): Promise<number[]> {
  if (passages.length === 0) return [];
  if (waiting >= MAX_WAITING) throw new RerankingError("Local reranker busy");
  waiting++;
  const run = queue.then(async () => {
    signal?.throwIfAborted();
    return scoreNow(query, passages, signal);
  });
  queue = run.catch(() => {});
  try {
    return await run;
  } finally {
    waiting--;
  }
}

/**
 * The Nov 17 blend: score = 0.5/(60 + reranker rank) + 0.5/(60 + search rank), ranks
 * 1-based, candidates in search order. Ties keep the search order. Returns the top k with
 * `rerankScore` set to the blend score (context assembly uses it for priority).
 */
export function blendRerank(candidates: RetrievedChunk[], scores: number[], topK: number): RetrievedChunk[] {
  if (scores.length !== candidates.length) throw new RerankingError("Reranker returned the wrong number of scores");
  const rrRank = new Map(
    candidates.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b).map((i, k) => [i, k + 1]),
  );
  return candidates
    .map((c, i) => ({ c, i, v: 0.5 / (60 + rrRank.get(i)!) + 0.5 / (60 + i + 1) }))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .slice(0, topK)
    .map(({ c, v }) => ({ ...c, rerankScore: v }));
}

/** Rerank with the local model and blend; any failure keeps the search order (logged). */
export async function rerankLocal(
  query: string,
  candidates: RetrievedChunk[],
  topK: number,
  signal?: AbortSignal,
): Promise<RetrievedChunk[]> {
  try {
    const scores = await scoreLocal(query, candidates.map(c => c.text), signal);
    return blendRerank(candidates, scores, topK);
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn(`[rerank] local reranker unavailable, using search order: ${err instanceof Error ? err.message : String(err)}`);
    return candidates.slice(0, topK);
  }
}
