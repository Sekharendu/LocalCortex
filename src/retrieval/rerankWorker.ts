import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";

/**
 * Runs the reranker model in its own process (started by localReranker.ts). Scoring blocks for
 * about a second at a time, which inside the API froze every other request. A process rather than
 * a thread: onnxruntime is native code, and a thread stopped mid-calculation took the API with it.
 *
 * Import nothing from this project here: the same file is started by tsx, by plain Node
 * (vitest) and from dist/, and only package and node: imports resolve in all three.
 */

const MAX_LENGTH = 512;
const MAX_QUERY_TOKENS = 256;
const BATCH = 8;
const BOS = 0, PAD = 1, EOS = 2;

/** First argument of the process, then the model folder. */
export const WORKER_ARG = "--rerank-worker";

export type ToWorker = { type: "score"; id: number; query: string; passages: string[] } | { type: "cancel"; id: number };
export type FromWorker = { type: "ready" } | { type: "scores"; id: number; scores: number[] } | { type: "failed"; id: number; error: string };

interface Tokenizer { encode(text: string, options: { add_special_tokens: boolean }): number[] }
type Model = (inputs: Record<string, unknown>) => Promise<{ logits: { data: ArrayLike<number> } }>;
interface Loaded { tokenizer: Tokenizer; model: Model; Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown }

/** Token ids for one (query, passage) pair, passage truncated so the pair fits 512. */
export function pairIds(queryIds: number[], passageIds: number[]): number[] {
  const q = queryIds.slice(0, MAX_QUERY_TOKENS);
  const room = MAX_LENGTH - q.length - 4;
  return [BOS, ...q, EOS, EOS, ...passageIds.slice(0, room), EOS];
}

async function load(dir: string): Promise<Loaded> {
  const hf = await import("@huggingface/transformers");
  hf.env.allowRemoteModels = false;
  hf.env.localModelPath = path.dirname(dir) + path.sep;
  const name = path.basename(dir);
  const tokenizer = await hf.AutoTokenizer.from_pretrained(name);
  const model = await hf.AutoModelForSequenceClassification.from_pretrained(name, { dtype: "int8", device: "cpu" });
  return { tokenizer: tokenizer as unknown as Tokenizer, model: model as unknown as Model, Tensor: hf.Tensor as unknown as Loaded["Tensor"] };
}

async function score(loaded: Loaded, query: string, passages: string[], cancelled: () => boolean): Promise<number[]> {
  const { tokenizer, model, Tensor } = loaded;
  const queryIds = tokenizer.encode(query, { add_special_tokens: false });
  const scores: number[] = [];
  for (let start = 0; start < passages.length; start += BATCH) {
    await nextTurn(); // let a waiting "cancel" message in
    if (cancelled()) throw new Error("cancelled");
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

// Only when started as the reranker process, not when imported for pairIds.
if (process.argv[2] === WORKER_ARG && process.send) {
  const send = (m: FromWorker) => process.send!(m);
  process.on("disconnect", () => process.exit()); // the API is gone, so nobody is asking
  let loaded: Loaded;
  try {
    loaded = await load(process.argv[3]);
  } catch (e) {
    console.error("[rerank] could not load the model:", e);
    process.exit(1);
  }
  let cancelledId = -1;
  process.on("message", async (m: ToWorker) => {
    if (m.type === "cancel") { cancelledId = m.id; return; }
    try {
      send({ type: "scores", id: m.id, scores: await score(loaded, m.query, m.passages, () => cancelledId === m.id) });
    } catch (e) {
      send({ type: "failed", id: m.id, error: e instanceof Error ? e.message : String(e) });
    }
  });
  send({ type: "ready" });
}
