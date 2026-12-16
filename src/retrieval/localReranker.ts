import path from "node:path";
import { existsSync } from "node:fs";
import { RerankingError } from "../errors.js";
import { rerankConfig } from "../config.js";
import type { RetrievedChunk } from "./retriever.js";

/**
 * Local cross-encoder reranker: int8 bge-reranker-v2-m3 (ONNX) run in-process through
 * @huggingface/transformers (onnxruntime-node, CPU). Chosen on Nov 17 (docs/decisions.md):
 * blended 50/50 with the search order it beat search alone on QASPER and ordinary PDFs.
 *
 * Inputs are built by hand to match the Python reference used in the evaluation
 * (HF tokenizer, truncation "only_second", max 512): `<s> query </s></s> passage </s>`,
 * cutting only the passage and keeping the final `</s>`. transformers.js's own pair
 * truncation cuts the tail, final `</s>` included, which shifts scores.
 */

const MAX_LENGTH = 512;
const MAX_QUERY_TOKENS = 256;
const BATCH = 8;
const BOS = 0, PAD = 1, EOS = 2;
/** Questions waiting for the CPU at most; more fall back to search order instead of piling up. */
const MAX_WAITING = 4;

interface Tokenizer { encode(text: string, options: { add_special_tokens: boolean }): number[] }
type Model = (inputs: Record<string, unknown>) => Promise<{ logits: { data: ArrayLike<number> } }>;
interface Loaded { tokenizer: Tokenizer; model: Model; Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown }

let loading: Promise<Loaded> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

export function localModelDir(): string {
  return path.resolve(rerankConfig.modelDir);
}

/** Load once per process; a failed load is retried on the next question. */
export function loadLocalReranker(): Promise<Loaded> {
  loading ??= (async () => {
    const dir = localModelDir();
    if (!existsSync(path.join(dir, "onnx", "model_int8.onnx"))) {
      throw new RerankingError(`Local reranker model not found in ${dir} (expected onnx/model_int8.onnx; set RERANK_MODEL_DIR)`);
    }
    const hf = await import("@huggingface/transformers");
    hf.env.allowRemoteModels = false;
    hf.env.localModelPath = path.dirname(dir) + path.sep;
    const name = path.basename(dir);
    const tokenizer = await hf.AutoTokenizer.from_pretrained(name);
    const model = await hf.AutoModelForSequenceClassification.from_pretrained(name, { dtype: "int8", device: "cpu" });
    return { tokenizer: tokenizer as unknown as Tokenizer, model: model as unknown as Model, Tensor: hf.Tensor as unknown as Loaded["Tensor"] };
  })().catch((cause) => {
    loading = null;
    throw cause instanceof RerankingError ? cause : new RerankingError("Local reranker failed to load", { cause });
  });
  return loading;
}

/** Token ids for one (query, passage) pair, passage truncated so the pair fits 512. */
export function pairIds(queryIds: number[], passageIds: number[]): number[] {
  const q = queryIds.slice(0, MAX_QUERY_TOKENS);
  const room = MAX_LENGTH - q.length - 4;
  return [BOS, ...q, EOS, EOS, ...passageIds.slice(0, room), EOS];
}

async function scoreNow(loaded: Loaded, query: string, passages: string[], signal?: AbortSignal): Promise<number[]> {
  const { tokenizer, model, Tensor } = loaded;
  const queryIds = tokenizer.encode(query, { add_special_tokens: false });
  const scores: number[] = [];
  for (let start = 0; start < passages.length; start += BATCH) {
    signal?.throwIfAborted();
    const rows = passages.slice(start, start + BATCH).map(p => pairIds(queryIds, tokenizer.encode(p, { add_special_tokens: false })));
    const width = Math.max(...rows.map(r => r.length));
    const ids = new BigInt64Array(rows.length * width).fill(BigInt(PAD));
    const mask = new BigInt64Array(rows.length * width);
    rows.forEach((r, i) => r.forEach((id, j) => { ids[i * width + j] = BigInt(id); mask[i * width + j] = 1n; }));
    const dims = [rows.length, width];
    const { logits } = await model({ input_ids: new Tensor("int64", ids, dims), attention_mask: new Tensor("int64", mask, dims) });
    scores.push(...Array.from(logits.data, Number));
  }
  return scores;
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
    return scoreNow(await loadLocalReranker(), query, passages, signal);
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
