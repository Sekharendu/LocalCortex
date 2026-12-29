/**
 * Per-user neuron budget over a rolling 24 hours.
 *
 * Each user gets one Durable Object (`idFromName(uid)`) holding a small SQLite table of model calls.
 * A Durable Object runs one request at a time and its SQL calls are synchronous, so "check the total,
 * then record the call" can't interleave between two of the same user's requests (Workers KV, used
 * before, is eventually consistent and has no atomic increment).
 *
 * A call is recorded before it is sent, as a reservation sized from the request (input size plus
 * max_tokens), and settled to its real cost once the reply's `usage` has streamed through. So two
 * questions sent at once both count, and a reply that never reports usage keeps its estimate.
 *
 * The same ledger counts questions to the expensive models (Gemma and GLM). One question can make
 * several calls (a follow-up rewrite, the parts of a long summary), so the app sends one id with all
 * of them, and the first call decides which model answers the whole question.
 */

/** Neurons per million tokens [input, output]: developers.cloudflare.com/workers-ai/platform/pricing (2026-11-18). */
export const NEURON_RATES: Record<string, readonly [number, number]> = {
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/zai-org/glm-4.7-flash": [5500, 36400],
  "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158],
};
/** The cheap model that answers once a user, or everyone together, is out of premium questions. */
export const FALLBACK_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";
export const isPremium = (model: string) => model !== FALLBACK_MODEL;

const FALLBACK_RATE = [9091, 36400] as const; // unknown model: the most expensive of each

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function neuronCost(model: string, inputTokens: number, outputTokens: number): number {
  const [rin, rout] = NEURON_RATES[model] ?? FALLBACK_RATE;
  return (inputTokens * rin + outputTokens * rout) / 1e6;
}

/** Upper-side estimate before the call: ~3 bytes per token of request JSON, plus the full output cap. */
export function estimateCost(model: string, requestBytes: number, maxTokens: number): number {
  return neuronCost(model, Math.ceil(requestBytes / 3), maxTokens);
}

export interface TokenUsage { prompt_tokens: number; completion_tokens: number }

/** The last `usage` object in a JSON body or an SSE stream (`data: {...}` frames). */
export function lastUsage(text: string): TokenUsage | null {
  let usage: TokenUsage | null = null;
  for (const line of text.split("\n")) {
    const s = line.replace(/^data:\s*/, "").trim();
    if (!s.startsWith("{") || !s.includes("usage")) continue;
    try {
      const o = JSON.parse(s) as { usage?: Partial<TokenUsage>; result?: { usage?: Partial<TokenUsage> } };
      const u = o.usage ?? o.result?.usage;
      if (u && Number.isFinite(u.prompt_tokens)) {
        usage = { prompt_tokens: Number(u.prompt_tokens), completion_tokens: Number(u.completion_tokens) || 0 };
      }
    } catch { /* partial or non-JSON line */ }
  }
  return usage;
}

export interface UsageSummary {
  /** Neurons a user may use in any 24 hours. */
  limit: number;
  /** Neurons used in the last 24 hours, rounded to 0.1 (calls still streaming count at their estimate). */
  used: number;
  remaining: number;
  windowHours: 24;
  /** When the oldest call in the window drops out (ISO), or null with nothing used. */
  nextFreeAt: string | null;
  /** When everything used so far has dropped out (ISO), or null. */
  clearAt: string | null;
  calls: number;
  byModel: Record<string, number>;
}

export type ReserveResult = { ok: true; id: string } | { ok: false; summary: UsageSummary };

/** Why a question was moved to the fallback model: the user's own count, or the shared pool. */
export type SwitchReason = "user" | "everyone";

export interface PremiumSummary {
  /** Premium questions a user may ask in any 24 hours, and how many they have asked. */
  limit: number;
  used: number;
  /** When the oldest of them drops out of the window (ISO), or null with none used. */
  nextFreeAt: string | null;
}

/** What `admit` needs to choose the model for a question. */
export interface AdmitRequest {
  question: string;
  limit: number;
  /** False once everyone together has used the shared premium pool. */
  poolOpen: boolean;
}

/** The part of Durable Object SQL storage (`ctx.storage.sql`) the ledger uses. */
export interface SqlLike {
  exec(query: string, ...bindings: (string | number | null)[]): { toArray(): Record<string, unknown>[] };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The SQL behind each user's Durable Object. Synchronous on purpose (see the file comment). */
export class UsageLedger {
  constructor(private readonly sql: SqlLike, private readonly newId: () => string = () => crypto.randomUUID()) {
    sql.exec(`CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY,
      at INTEGER NOT NULL,
      model TEXT NOT NULL,
      neurons REAL NOT NULL,
      settled INTEGER NOT NULL DEFAULT 0
    )`);
    sql.exec("CREATE INDEX IF NOT EXISTS calls_at ON calls (at)");
    // One row per question that asked for a premium model. `switched` is null when it got one.
    sql.exec(`CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      at INTEGER NOT NULL,
      switched TEXT
    )`);
  }

  private prune(at: number) {
    this.sql.exec("DELETE FROM calls WHERE at <= ?", at - WINDOW_MS);
    this.sql.exec("DELETE FROM questions WHERE at <= ?", at - WINDOW_MS);
  }

  premium(at: number, limit: number): PremiumSummary {
    this.prune(at);
    const row = this.sql.exec("SELECT COUNT(*) AS n, MIN(at) AS first FROM questions WHERE switched IS NULL").toArray()[0];
    const used = Number(row?.n ?? 0);
    return { limit, used, nextFreeAt: used ? new Date(Number(row.first) + WINDOW_MS).toISOString() : null };
  }

  /**
   * Decides whether a question that asked for a premium model gets one: null for yes, else why not.
   * Later calls for the same question get the same answer, so one reply never mixes two models.
   */
  admit(at: number, { question, limit, poolOpen }: AdmitRequest): SwitchReason | null {
    const { used } = this.premium(at, limit);
    const known = this.sql.exec("SELECT switched FROM questions WHERE id = ?", question).toArray()[0];
    if (known) return known.switched == null ? null : (String(known.switched) as SwitchReason);
    const switched: SwitchReason | null = used >= limit ? "user" : poolOpen ? null : "everyone";
    this.sql.exec("INSERT INTO questions (id, at, switched) VALUES (?, ?, ?)", question, at, switched);
    return switched;
  }

  /** Gives a question back when one of its calls never ran, so a failure doesn't use one up. */
  forget(question: string) {
    this.sql.exec("DELETE FROM questions WHERE id = ?", question);
  }

  summary(at: number, limit: number): UsageSummary {
    this.prune(at);
    const rows = this.sql.exec("SELECT model, SUM(neurons) AS n, COUNT(*) AS c, MIN(at) AS first, MAX(at) AS last FROM calls GROUP BY model").toArray();
    let used = 0, calls = 0, first = Infinity, last = -Infinity;
    const byModel: Record<string, number> = {};
    for (const r of rows) {
      const n = Number(r.n);
      used += n;
      calls += Number(r.c);
      first = Math.min(first, Number(r.first));
      last = Math.max(last, Number(r.last));
      byModel[String(r.model)] = round1(n);
    }
    return {
      limit,
      used: round1(used),
      remaining: round1(Math.max(0, limit - used)),
      windowHours: 24,
      nextFreeAt: calls ? new Date(first + WINDOW_MS).toISOString() : null,
      clearAt: calls ? new Date(last + WINDOW_MS).toISOString() : null,
      calls,
      byModel,
    };
  }

  /** Records a call at its estimate, unless the user has already used their limit. */
  reserve(at: number, model: string, estimate: number, limit: number): ReserveResult {
    const summary = this.summary(at, limit);
    if (summary.used >= limit) return { ok: false, summary };
    const id = this.newId();
    this.sql.exec("INSERT INTO calls (id, at, model, neurons) VALUES (?, ?, ?, ?)", id, at, model, estimate);
    return { ok: true, id };
  }

  /** Replaces a reservation's estimate with the real cost. */
  settle(id: string, neurons: number) {
    this.sql.exec("UPDATE calls SET neurons = ?, settled = 1 WHERE id = ?", Math.max(0, neurons), id);
  }

  /** Drops a reservation for a call that never ran (Workers AI refused or was unreachable). */
  cancel(id: string) {
    this.sql.exec("DELETE FROM calls WHERE id = ?", id);
  }
}

/** What the Worker needs from a user's ledger: the Durable Object over fetch, or a fake in tests. */
export interface UsageClient {
  reserve(model: string, estimate: number, limit: number, at: number): Promise<ReserveResult>;
  settle(id: string, neurons: number): Promise<void>;
  cancel(id: string): Promise<void>;
  summary(limit: number, at: number): Promise<UsageSummary>;
  admit(request: AdmitRequest, at: number): Promise<SwitchReason | null>;
  forget(question: string): Promise<void>;
  premium(limit: number, at: number): Promise<PremiumSummary>;
}

/** The parts of a Durable Object namespace binding used here (no @cloudflare/workers-types dependency). */
export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> };
}

export function usageClient(ns: DurableObjectNamespaceLike, user: string): UsageClient {
  const stub = ns.get(ns.idFromName(user));
  async function call<T>(op: string, body: unknown): Promise<T> {
    const res = await stub.fetch(`https://usage/${op}`, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`usage ledger ${op} failed: HTTP ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    reserve: (model, estimate, limit, at) => call("reserve", { model, estimate, limit, at }),
    settle: async (id, neurons) => { await call("settle", { id, neurons }); },
    cancel: async (id) => { await call("cancel", { id }); },
    summary: (limit, at) => call("summary", { limit, at }),
    admit: async (request, at) => (await call<{ switched: SwitchReason | null }>("admit", { ...request, at })).switched,
    forget: async (question) => { await call("forget", { question }); },
    premium: (limit, at) => call("premium", { limit, at }),
  };
}

/** The Durable Object class (bound as USAGE in wrangler.toml). One instance per user. */
export class UserUsage {
  private readonly ledger: UsageLedger;
  constructor(state: { storage: { sql: SqlLike } }) {
    this.ledger = new UsageLedger(state.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    const op = new URL(request.url).pathname.slice(1);
    const b = (await request.json()) as Record<string, unknown>;
    const num = (k: string) => Number(b[k]);
    const ok = (body: unknown) => new Response(JSON.stringify(body ?? {}), { headers: { "content-type": "application/json" } });
    switch (op) {
      case "reserve": return ok(this.ledger.reserve(num("at"), String(b.model), num("estimate"), num("limit")));
      case "settle": this.ledger.settle(String(b.id), num("neurons")); return ok({});
      case "cancel": this.ledger.cancel(String(b.id)); return ok({});
      case "summary": return ok(this.ledger.summary(num("at"), num("limit")));
      case "admit": return ok({ switched: this.ledger.admit(num("at"), { question: String(b.question), limit: num("limit"), poolOpen: b.poolOpen === true }) });
      case "forget": this.ledger.forget(String(b.question)); return ok({});
      case "premium": return ok(this.ledger.premium(num("at"), num("limit")));
      default: return new Response("not found", { status: 404 });
    }
  }
}
