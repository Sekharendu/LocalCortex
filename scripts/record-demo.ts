// Records the landing page's "Try it" demo from the real app: ingests data/demo-falcon/ into a
// throwaway collection, asks each turn's question through answerQuestion (the same retrieval,
// reranking, context assembly and answer model as the chat), and writes
//   data/demo-recording-<date>.json   everything, for a human read
//   landing/src/data/demo.ts          what the demo plays (generated, never edited by hand)
//
// Usage:
//   npx tsx scripts/record-demo.ts [--ledger <ledger.jsonl>]
//   npx tsx scripts/record-demo.ts --dry data/demo-recording-<date>.json [--drop id,id]
//
// src/ answers only through the LocalCortex Worker (signed-in users). This script stands in for
// the Worker: it catches src's /ai/run/<model> calls, caps max_tokens as the Worker does and sends
// the same body to Workers AI with CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN from .env (never
// printed). Before every call it checks the eval ledger (eval/full-model-run-20261123/ledger.jsonl):
// this script's 24-hour spend stays under the Worker's 400 per user, this run under RUN_CAP, the
// whole ledger under MAX_LEDGER_24H; each call's real cost is appended to the ledger.
// --dry rebuilds demo.ts from a recording without any network call; --drop leaves out turns
// whose answers were read and judged wrong (their text is never edited: the label says "real").
// Temp document-store / sparse-stats paths (as in check-answers.ts): data/documents.json is never touched.
import fs from "node:fs/promises";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEMO_DIR = path.join(ROOT, "data/demo-falcon");
const DEMO_TS = path.join(ROOT, "landing/src/data/demo.ts");
const LEDGER_REL = "eval/full-model-run-20261123/ledger.jsonl";
// The ledger is untracked, so a worktree has none: fall back to the main checkout's copy.
function ledgerPath(): string {
  const flag = process.argv.indexOf("--ledger");
  if (flag > 0 && process.argv[flag + 1]) return path.resolve(process.argv[flag + 1]);
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ROOT, encoding: "utf8" }).trim();
  // A .claude/worktrees/<name> checkout also sits inside the checkout it was made from.
  const host = path.resolve(ROOT, "../../..");
  return [path.join(ROOT, LEDGER_REL), path.join(host, LEDGER_REL), path.join(path.dirname(common), LEDGER_REL)].find((p) => existsSync(p)) ?? path.join(ROOT, LEDGER_REL);
}
const COLLECTION = "demo-record";
const SPACE = "Project Falcon";
/** Ingest order; the app lists files newest first, so the panel shows them reversed. */
const FILES = ["board-minutes-dec.md", "restructuring-plan.md", "term-sheet-draft.md"];
/** The Worker's per-user budget (USER_NEURON_LIMIT): this script's calls in any 24 hours stay under it. */
const USER_LIMIT = 400;
/** This run's own ceiling: 7 answers + a few rewrites ≈ 300, plus margin. */
const RUN_CAP = 360;
/** Stop if the ledger shows more than this in the last 24 hours (Cloudflare's free 10,000 is shared). */
const MAX_LEDGER_24H = 8_000;
/** The Worker's MAX_OUTPUT_TOKENS (worker/wrangler.toml). */
const MAX_OUTPUT_TOKENS = 1024;
const LEDGER_NAME = "record-demo";

interface TurnSpec {
  id: string;
  question: string;
  after?: string;
  hidden?: boolean;
  /** Must be refused; a real answer here means the files leak something they shouldn't. */
  expectRefusal?: boolean;
}

const TURNS: TurnSpec[] = [
  { id: "price", question: "How much is Brightwater paying for us, and how?" },
  { id: "teams", question: "Which teams are affected by the restructuring?" },
  { id: "told", question: "When will they be told?", after: "teams" },
  { id: "options", question: "What happens to my unvested stock options?" },
  { id: "vote", question: "Who on the board voted against the deal, and why?" },
  { id: "raise", question: "Will I get a raise after the merger?", expectRefusal: true },
  { id: "france", question: "What is the capital of France?", hidden: true, expectRefusal: true },
];

interface RecordedTurn extends TurnSpec {
  answer: string;
  sources: { source: string; page?: number }[];
  /** Passages the prompt's Context block held (after context assembly), as the demo shows. */
  passages: number;
  passagesByFile: Record<string, number>;
  /** llama3 tokens of each file that went into the prompt, next to fileTokens: a small matched file goes in whole. */
  sentTokensByFile: Record<string, number>;
  sentWhole: boolean;
  /** Chunks retrieval returned (the citations come from these). */
  retrieved: number;
  seconds: number;
  refused: boolean;
}

interface Recording {
  recordedAt: string;
  model: string;
  collection: string;
  files: { name: string; chunks: number; tokens: number }[];
  turns: RecordedTurn[];
}

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

// ----- demo.ts --------------------------------------------------------------------------
const HEADER = `// Generated by scripts/record-demo.ts, do not edit by hand.
// Real answers recorded from LocalCortex over the made-up files in data/demo-falcon/.
// To change a turn, edit TURNS in the script and record again; to leave one out, use --dry --drop.
`;

const TYPES = `export interface DemoSource {
  source: string;
  page?: number;
}

export interface DemoTurn {
  id: string;
  question: string;
  /** Only offered once this turn has been answered (shows that the chat remembers). */
  after?: string;
  /** Typed-only: matched when typed, never offered as a suggestion. */
  hidden?: boolean;
  answer: string;
  sources: DemoSource[];
  /** Passages sent to the answer model. 0 for a refusal at the relevance gate. */
  passages: number;
  /** Every file sent went in whole (small files do), so the demo says "this file", not passages. */
  sentWhole: boolean;
  /** Real time from question to full answer, in seconds. */
  seconds: number;
  refused: boolean;
}

export interface DemoFile {
  name: string;
  /** Chunks the file was split into, shown in the files panel. Set by scripts/record-demo.ts. */
  chunks: number | null;
}
`;

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function renderDemoTs(rec: Recording, drop: Set<string>): string {
  const kept = rec.turns.filter((t) => !drop.has(t.id));
  // A follow-up without its first turn can never be offered: drop it too.
  const ids = new Set(kept.map((t) => t.id));
  const turns = kept.filter((t) => !t.after || ids.has(t.after)).map((t) => ({
    id: t.id,
    question: t.question,
    ...(t.after ? { after: t.after } : {}),
    ...(t.hidden ? { hidden: true } : {}),
    answer: t.answer,
    sources: t.sources,
    passages: t.passages,
    sentWhole: t.sentWhole,
    seconds: Math.round(t.seconds * 10) / 10,
    refused: t.refused,
  }));
  const meta = { placeholder: false, recordedOn: formatDay(rec.recordedAt), space: SPACE, model: rec.model };
  const files = [...rec.files].reverse().map((f) => ({ name: f.name, chunks: f.chunks }));
  return `${HEADER}
${TYPES}
export const demoMeta = ${JSON.stringify(meta, null, 2)} as const;

/** data/demo-falcon/, in the order the app lists them (newest first). */
export const demoFiles: DemoFile[] = ${JSON.stringify(files, null, 2)};

export const demoTurns: DemoTurn[] = ${JSON.stringify(turns, null, 2)};
`;
}

async function writeDemoTs(rec: Recording, drop: Set<string>) {
  await fs.writeFile(DEMO_TS, renderDemoTs(rec, drop));
  console.log(`wrote ${path.relative(ROOT, DEMO_TS)}${drop.size ? ` (dropped: ${[...drop].join(", ")})` : ""}`);
}

// ----- spend check ----------------------------------------------------------------------
interface LedgerRow { at?: string; name?: string; neurons?: number }

async function ledgerRows(file: string): Promise<LedgerRow[]> {
  // Missing ledger = unknown spend: fail rather than report 0.
  const text = await fs.readFile(file, "utf8").catch(() => {
    throw new Error(`eval ledger not found at ${file}; pass --ledger <path>`);
  });
  return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as LedgerRow);
}

function sumSince(rows: LedgerRow[], since: number, name?: string): number {
  return rows.reduce((n, r) => (r.at && Date.parse(r.at) >= since && (!name || r.name === name) ? n + (r.neurons ?? 0) : n), 0);
}

// ----- direct Cloudflare calls ----------------------------------------------------------
// src/ answers only through the LocalCortex Worker, which needs a signed-in user. This script
// instead catches src's calls to the Worker's /ai/run/<model> and does what the Worker does
// (cap max_tokens, POST the same body to Workers AI, cost the reply from its usage frame),
// with the account's own credentials and the eval ledger standing in for the Worker's budget.

/** Reads the two keys from .env (this checkout's, then the one it was made from). Never logged. */
async function cloudflareCreds(): Promise<{ account: string; token: string }> {
  for (const dir of [ROOT, path.resolve(ROOT, "../../..")]) {
    const text = await fs.readFile(path.join(dir, ".env"), "utf8").catch(() => "");
    const get = (k: string) => text.split(/\r?\n/).find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^["']|["']$/g, "");
    const account = get("CLOUDFLARE_ACCOUNT_ID");
    const token = get("CLOUDFLARE_API_TOKEN");
    if (account && token) return { account, token };
  }
  throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not both set in .env");
}

interface Spend { label: string; run: number; calls: number }

function installDirectCloudflare(proxy: string, creds: { account: string; token: string }, ledgerFile: string, spend: Spend, usage: typeof import("../worker/src/usage.js")) {
  const original = globalThis.fetch;
  let settling: Promise<void> = Promise.resolve();
  const append = async (model: string, http: number, neurons: number) => {
    const at = new Date().toISOString();
    await fs.appendFile(ledgerFile, JSON.stringify({ at, day: at.slice(0, 10), name: LEDGER_NAME, model, id: spend.label, http, neurons }) + "\n");
    spend.run += neurons;
    spend.calls += 1;
  };
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!href.startsWith(`${proxy}/`)) return original(input, init);
    const route = new URL(href).pathname;
    const model = /^\/ai\/run\/(.+)$/.exec(route)?.[1];
    if (!model || init?.method !== "POST") throw new Error(`record-demo: unexpected proxy call ${route}`);
    if (!(model in usage.NEURON_RATES)) throw new Error(`record-demo: model ${model} is not one the Worker offers`);

    // As the Worker: cap the output, then size the call before sending it.
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const asked = typeof body.max_tokens === "number" && body.max_tokens > 0 ? Math.floor(body.max_tokens) : MAX_OUTPUT_TOKENS;
    body.max_tokens = Math.min(asked, MAX_OUTPUT_TOKENS);
    const outbound = JSON.stringify(body);
    const estimate = usage.estimateCost(model, new TextEncoder().encode(outbound).byteLength, body.max_tokens as number);

    await settling; // the previous call's real cost is in the ledger before this one is checked
    const rows = await ledgerRows(ledgerFile);
    const since = Date.now() - usage.WINDOW_MS;
    const mine = sumSince(rows, since, LEDGER_NAME);
    const all = sumSince(rows, since);
    if (spend.run + estimate > RUN_CAP) throw new Error(`stopping: this run has spent ${spend.run.toFixed(0)} neurons and the next call may cost ${estimate.toFixed(0)} (run cap ${RUN_CAP})`);
    if (mine + estimate > USER_LIMIT) throw new Error(`stopping: ${mine.toFixed(0)} of ${USER_LIMIT} neurons used by this script in 24 h`);
    if (all + estimate > MAX_LEDGER_24H) throw new Error(`stopping: the ledger shows ${all.toFixed(0)} neurons in 24 h`);

    const reply = await original(`https://api.cloudflare.com/client/v4/accounts/${creds.account}/ai/run/${model}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${creds.token}` },
      body: outbound,
      signal: init.signal,
    });
    if (!reply.ok) {
      // Like the Worker, never pass the upstream body on; keep the estimate as the cost.
      await reply.body?.cancel().catch(() => {});
      await append(model, reply.status, estimate);
      return new Response(JSON.stringify({ error: `Workers AI returned HTTP ${reply.status}` }), { status: reply.status === 429 ? 429 : 502, headers: { "content-type": "application/json" } });
    }
    if (!reply.body) {
      await append(model, reply.status, estimate);
      return reply;
    }
    const [toClient, toLedger] = reply.body.tee();
    settling = (async () => {
      let text = "";
      const decoder = new TextDecoder();
      try {
        for await (const part of toLedger as unknown as AsyncIterable<Uint8Array>) text += decoder.decode(part, { stream: true });
      } catch { /* cancelled mid-answer: use what arrived, else the estimate */ }
      const u = usage.lastUsage(text);
      const n = u ? usage.neuronCost(model, u.prompt_tokens, u.completion_tokens) : estimate;
      await append(model, reply.status, Number.isFinite(n) ? n : estimate);
    })();
    return new Response(toClient, { status: 200, headers: { "content-type": reply.headers.get("content-type") ?? "application/json" } });
  };
  return {
    settled: () => settling,
    restore: () => { globalThis.fetch = original; },
  };
}

// ----- record ---------------------------------------------------------------------------
async function record() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "record-demo-"));
  let qdrant: import("@qdrant/js-client-rest").QdrantClient | undefined;
  let direct: { settled(): Promise<void>; restore(): void } | undefined;
  try {
    process.env.DOC_STORE_PATH = path.join(tmp, "documents.json");
    process.env.SPARSE_STATS_PATH = path.join(tmp, "sparse-stats.json");
    // Imported after the env is set: the stores read their paths at load time.
    const { ingestDocument } = await import("../src/ingest/pipeline.js");
    const { answerQuestion, retrieveForQuestion } = await import("../src/rag.js");
    const { countTokens } = await import("../src/generation/tokens.js");
    const { isRefusal } = await import("../src/generation/refusal.js");
    const { answerModel } = await import("../src/generation/models.js");
    const { proxyBase } = await import("../src/generation/llm.js");
    const usage = await import("../worker/src/usage.js");
    const { runAs } = await import("../src/auth.js");
    const { QdrantClient } = await import("@qdrant/js-client-rest");
    type HistoryMessage = import("../src/generation/promptBuilder.js").HistoryMessage;
    qdrant = new QdrantClient({ url: process.env.QDRANT_URL ?? "http://localhost:6333", checkCompatibility: false });

    const ledgerFile = ledgerPath();
    const rows = await ledgerRows(ledgerFile);
    const since = Date.now() - usage.WINDOW_MS;
    console.log(`ledger, last 24 h: ${sumSince(rows, since).toFixed(0)} neurons in all, ${sumSince(rows, since, LEDGER_NAME).toFixed(0)} by this script`);
    const proxy = proxyBase();
    if (!proxy) throw new Error("no proxy URL to stand in for");
    const spend: Spend = { label: "setup", run: 0, calls: 0 };
    direct = installDirectCloudflare(proxy, await cloudflareCreds(), ledgerFile, spend, usage);

    // src/ wants a signed-in user; the shim drops this placeholder and sends the account token.
    const user = { id: "record-demo", email: null, accessToken: "direct-cloudflare" };

    const files: Recording["files"] = [];
    for (const name of FILES) {
      const r = await ingestDocument(path.join(DEMO_DIR, name), { strategy: "recursive", collection: COLLECTION, originalName: name });
      if (!r.success) throw new Error(`ingest ${name} failed at stage '${r.stage}': ${r.error}`);
      files.push({ name, chunks: r.chunkCount, tokens: countTokens(await fs.readFile(path.join(DEMO_DIR, name), "utf8")) });
      console.log(`ingested ${name}: ${r.chunkCount} chunks`);
    }

    const done = new Map<string, RecordedTurn>();
    for (const spec of TURNS) {
      const first = spec.after ? done.get(spec.after) : undefined;
      const history: HistoryMessage[] = first
        ? [{ role: "user", content: first.question }, { role: "assistant", content: first.answer }]
        : [];
      spend.label = spec.id;
      process.stdout.write(`  ${spec.id}: ${spec.question} ... `);
      // What the model reads: retrieval and context assembly run locally (embeddings, local
      // reranker), so this costs nothing but the follow-up's rewrite call.
      const prep = await runAs(user, () => retrieveForQuestion(spec.question, { collection: COLLECTION, history }));
      const passagesByFile: Record<string, number> = {};
      const sentTokensByFile: Record<string, number> = {};
      for (const p of prep.passages) {
        passagesByFile[p.source] = (passagesByFile[p.source] ?? 0) + 1;
        sentTokensByFile[p.source] = (sentTokensByFile[p.source] ?? 0) + countTokens(p.text);
      }
      const t0 = Date.now();
      const res = await runAs(user, () => answerQuestion(spec.question, { collection: COLLECTION, history }));
      const seconds = (Date.now() - t0) / 1000;
      const turn: RecordedTurn = {
        ...spec,
        answer: res.answer,
        sources: res.citations,
        passages: res.chunks.length === 0 ? 0 : prep.passages.length,
        passagesByFile,
        sentTokensByFile,
        // Merged passages lose a few separator tokens; a chunked file sends well under 90%.
        sentWhole: res.chunks.length > 0 && Object.entries(sentTokensByFile).every(([f, n]) => n >= 0.9 * (files.find((x) => x.name === f)?.tokens ?? Infinity)),
        retrieved: res.chunks.length,
        seconds,
        refused: isRefusal(res.answer),
      };
      done.set(spec.id, turn);
      const flag = spec.expectRefusal && !turn.refused ? "  << SHOULD HAVE REFUSED" : !spec.expectRefusal && turn.refused ? "  << REFUSED" : "";
      await direct.settled();
      console.log(`[${spend.run.toFixed(0)} neurons so far] ${seconds.toFixed(1)}s, ${turn.passages} passages (${JSON.stringify(sentTokensByFile)} tokens)${turn.refused ? ", refused" : ""}${flag}`);
    }

    const recordedAt = new Date().toISOString();
    const rec: Recording = { recordedAt, model: answerModel().label, collection: COLLECTION, files, turns: [...done.values()] };
    const out = path.join(ROOT, "data", `demo-recording-${recordedAt.slice(0, 10)}.json`);
    await fs.writeFile(out, JSON.stringify(rec, null, 2));
    console.log(`\nwrote ${path.relative(ROOT, out)}`);
    for (const t of rec.turns) console.log(`\nQ (${t.id}): ${t.question}\nA: ${t.answer}\n   sources: ${t.sources.map((s) => s.source).join(", ") || "none"}`);
    await writeDemoTs(rec, new Set());
  } finally {
    await direct?.settled().catch(() => {});
    direct?.restore();
    await qdrant?.deleteCollection(COLLECTION).catch((e) => console.error(`could not delete collection ${COLLECTION}:`, e));
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const dry = arg("--dry");
  const drop = new Set((arg("--drop") ?? "").split(",").filter(Boolean));
  if (dry !== undefined) {
    const rec = JSON.parse(await fs.readFile(path.resolve(dry), "utf8")) as Recording;
    await writeDemoTs(rec, drop);
    return;
  }
  await record();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
