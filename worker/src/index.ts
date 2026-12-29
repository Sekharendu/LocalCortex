/**
 * LocalCortex answer proxy (Cloudflare Worker).
 *
 * Each LocalCortex install runs on its user's own machine. Answers come from Cloudflare
 * Workers AI, which needs an API token; shipping that token in every install's .env would
 * give it to everyone. Instead this Worker keeps it as a secret and forwards answer
 * requests for signed-in users:
 *
 *   POST /ai/run/<model>   Authorization: Bearer <Firebase ID token>
 *
 * It checks the token against Google's public keys for the Firebase project, answers only users who
 * signed in with Google or GitHub (accounts that are hard to mass-create), allows only the answer
 * models LocalCortex offers, caps the output length, keeps each user inside a neuron budget over a
 * rolling 24 hours and all users together inside a global one (usage.ts), and passes the request
 * body through to Workers AI, streaming the reply back.
 *
 *   GET /usage             Authorization: Bearer <Firebase ID token>
 *
 * returns that user's budget: used, remaining, and when the oldest call drops out of the window.
 *
 * It also carries `premium`: how many of the user's Gemma/GLM questions are used, and whether the
 * next one would be moved to Granite. A question is moved when the user has asked
 * USER_PREMIUM_QUESTIONS in 24 hours, or when everyone together has used PREMIUM_POOL_NEURONS. The
 * app marks all calls of one question with `x-localcortex-question: <uuid>`; the reply says which
 * model ran (`x-localcortex-model`) and why it was moved (`x-localcortex-switched: user|everyone`).
 * Calls without the question header come from installs older than this rule, which would show the
 * wrong model name, so they aren't moved; the neuron budgets still apply to them.
 *
 *   POST /want-more        Authorization: Bearer <Firebase ID token>, body {"want": true|false}
 *
 * records the user's answer to "Would you want more Gemma?" (just the yes or no).
 *
 *   POST /interest         Authorization: Bearer <Firebase ID token>
 *
 * records that the user asked to be told about a paid plan (with the email from their token), and
 *
 *   GET /admin/demand      Authorization: Bearer <ADMIN_TOKEN>
 *
 * returns how many users hit a limit and how many asked (demand.ts). Each refusal at a limit is
 * also recorded there, once per user and day.
 *
 *   GET /visits            public
 *
 * returns the website's visits in the last 30 days, for its footer (visits.ts).
 */
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import { demandClient, type CapKind, type DemandClient } from "./demand.js";
import {
  estimateCost, FALLBACK_MODEL, isPremium, lastUsage, neuronCost, usageClient,
  type DurableObjectNamespaceLike, type SwitchReason, type UsageClient,
} from "./usage.js";
import { VISIT_DAYS, visitsReader } from "./visits.js";

export { UserUsage } from "./usage.js";
export { Demand } from "./demand.js";

/** Must match the model ids in src/generation/models.ts (a test checks this). */
export const ALLOWED_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
  "@cf/ibm-granite/granite-4.0-h-micro",
] as const;

export interface Env {
  /** Secret, like the token: `npx wrangler secret put CLOUDFLARE_ACCOUNT_ID`. */
  CLOUDFLARE_ACCOUNT_ID: string;
  /** Secret: `npx wrangler secret put CLOUDFLARE_API_TOKEN`. Needs Workers AI: Read. */
  CLOUDFLARE_API_TOKEN: string;
  /** The Firebase project ID (Firebase console → Project settings). */
  FIREBASE_PROJECT_ID: string;
  /** Neurons per user in any 24 hours. Default 400 (the free 10,000 a day shared by 25 users). */
  USER_NEURON_LIMIT?: string;
  /** Neurons for all users together in any 24 hours. Default 9000 (headroom under the free 10,000). */
  GLOBAL_NEURON_LIMIT?: string;
  /** Gemma/GLM questions per user in any 24 hours, before Granite answers. Default 3. */
  USER_PREMIUM_QUESTIONS?: string;
  /** Neurons all users may use in 24 hours before everyone gets Granite. Default half of GLOBAL_NEURON_LIMIT. */
  PREMIUM_POOL_NEURONS?: string;
  /** Highest max_tokens a request may ask for. Default 1024. */
  MAX_OUTPUT_TOKENS?: string;
  /** Durable Object namespace of per-user ledgers (class UserUsage); without it there is no limit. */
  USAGE?: DurableObjectNamespaceLike;
  /** Durable Object namespace of the demand ledger (class Demand); without it nothing is recorded. */
  DEMAND?: DurableObjectNamespaceLike;
  /** Secret for GET /admin/demand: `npx wrangler secret put ADMIN_TOKEN`. Without it the route is off. */
  ADMIN_TOKEN?: string;
  /** Secret for GET /visits: a second token with only Account Analytics: Read. Without it the route reports off. */
  ANALYTICS_API_TOKEN?: string;
  /** Secret for GET /visits: the website's site tag in Cloudflare Web Analytics. */
  ANALYTICS_SITE_TAG?: string;
}

/** A reservation held on one ledger while a call runs. */
interface Held {
  usage: UsageClient;
  id: string;
}

/** The Workers runtime's execution context: work that may finish after the response is sent. */
export interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void;
}

export interface HandlerDeps {
  /** Signing keys for tests; Google's published Firebase keys when omitted. */
  jwks?: JSONWebKeySet;
  fetchUpstream?: typeof fetch;
  now?: () => Date;
  /** Per-user ledger; the USAGE Durable Object when omitted. */
  usage?: (env: Env, user: string) => UsageClient | null;
  /** Demand ledger; the DEMAND Durable Object when omitted. */
  demand?: (env: Env) => DemandClient | null;
}

/** Sent by the app with every call of one question (a UUID it makes up). */
export const QUESTION_HEADER = "x-localcortex-question";
const QUESTION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const MAX_BODY_BYTES = 256 * 1024;
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const MAX_UID_LENGTH = 128;
/** Ledger name for the all-users budget; Firebase uids are alphanumeric, so it can't be a user's. */
export const GLOBAL_LEDGER = "__all_users__";
/** Sign-in providers whose users may ask for answers. Email/password and anonymous are refused. */
const ANSWER_PROVIDERS = new Set(["google.com", "github.com"]);
export const PROVIDER_REFUSED = "sign in with Google or GitHub";

/** The only site whose pages may read /visits from a browser. */
const SITE_ORIGIN = "https://localcortex.space";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Seconds until the oldest call leaves the window (at least 1), for the Retry-After header. */
function retryAfter(nextFreeAt: string | null, at: Date): string {
  const ms = nextFreeAt ? Date.parse(nextFreeAt) - at.getTime() : 60_000;
  return String(Math.max(1, Math.ceil(ms / 1000)));
}

/** The error the Worker returns when the account's free Workers AI allocation is used up. */
export const ALLOCATION_USED_UP = "cloudflare daily allocation used up";

/**
 * True when a Workers AI 429 is the account's daily free allocation running out (error code 4006),
 * not a short rate limit. Reads at most 4 KB and only looks at the error codes and messages; the
 * body itself is never passed on.
 */
export async function isAllocationUsedUp(reply: Response): Promise<boolean> {
  try {
    const reader = reply.body?.getReader();
    if (!reader) return false;
    let text = "";
    const decoder = new TextDecoder();
    while (text.length < 4096) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    const errors = (JSON.parse(text) as { errors?: { code?: unknown; message?: unknown }[] }).errors ?? [];
    return errors.some((e) => e?.code === 4006 || (typeof e?.message === "string" && /daily free allocation/i.test(e.message)));
  } catch {
    return false;
  }
}

/** Compares two secrets in time that doesn't depend on where they first differ. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

export function createHandler(deps: HandlerDeps = {}) {
  const upstream = deps.fetchUpstream ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? (() => new Date());
  // jose caches the remote key set for the isolate's lifetime.
  const keys: JWTVerifyGetKey = deps.jwks ? createLocalJWKSet(deps.jwks) : createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  const ledger = deps.usage ?? ((env: Env, user: string) => (env.USAGE ? usageClient(env.USAGE, user) : null));
  const limitOf = (env: Env) => positiveInt(env.USER_NEURON_LIMIT, 400);
  const globalLimitOf = (env: Env) => positiveInt(env.GLOBAL_NEURON_LIMIT, 9000);
  const premiumLimitOf = (env: Env) => positiveInt(env.USER_PREMIUM_QUESTIONS, 3);
  const premiumPoolOf = (env: Env) => positiveInt(env.PREMIUM_POOL_NEURONS, Math.floor(globalLimitOf(env) / 2));
  /** Whether everyone together is still under the premium pool. Not atomic: a few questions may
   *  slip past the halfway mark at once, and the global limit still holds. */
  const poolOpen = async (env: Env, at: number) => {
    const everyone = ledger(env, GLOBAL_LEDGER);
    return !everyone || (await everyone.summary(globalLimitOf(env), at)).used < premiumPoolOf(env);
  };
  const visits = visitsReader(upstream as typeof fetch);
  const demandOf = deps.demand ?? ((env: Env) => (env.DEMAND ? demandClient(env.DEMAND) : null));

  /** Records a refusal at a limit after the response is sent; a failure only loses the count. */
  function noteCapHit(env: Env, ctx: WaitUntil | undefined, user: string, kind: CapKind) {
    const demand = demandOf(env);
    if (!demand) return;
    const done = demand.capHit(user, kind, now().getTime()).catch((err: unknown) => {
      console.error(`[demand] cap hit not recorded: ${err instanceof Error ? err.message : String(err)}`);
    });
    if (ctx) ctx.waitUntil(done);
  }

  async function userId(request: Request, env: Env): Promise<string | null> {
    return (await signedIn(request, env))?.uid ?? null;
  }

  async function signedIn(request: Request, env: Env): Promise<{ uid: string; email: string | null; provider: string | null } | null> {
    const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
    if (!match) return null;
    const projectId = env.FIREBASE_PROJECT_ID.trim();
    try {
      const { payload } = await jwtVerify(match[1], keys, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
        algorithms: ["RS256"],
      });
      const sub = payload.sub;
      if (typeof sub !== "string" || sub.length === 0 || sub.length > MAX_UID_LENGTH) return null;
      const email = typeof payload.email === "string" && payload.email.length <= 320 ? payload.email : null;
      const firebase = payload.firebase as { sign_in_provider?: unknown } | undefined;
      const provider = typeof firebase?.sign_in_provider === "string" ? firebase.sign_in_provider : null;
      return { uid: sub, email, provider };
    } catch {
      return null;
    }
  }

  /** Reads the reply's second copy to its end, then settles every reservation to the reported cost. */
  async function settleFromStream(held: Held[], model: string, stream: ReadableStream<Uint8Array>, fallback: number) {
    let text = "";
    try {
      const decoder = new TextDecoder();
      for await (const part of stream as unknown as AsyncIterable<Uint8Array>) text += decoder.decode(part, { stream: true });
    } catch {
      // The client went away mid-answer (upstream cancelled): use any usage that arrived, else the estimate.
    }
    const u = lastUsage(text);
    const neurons = u ? neuronCost(model, u.prompt_tokens, u.completion_tokens) : fallback;
    const cost = Number.isFinite(neurons) ? neurons : fallback;
    await Promise.all(held.map(({ usage, id }) => usage.settle(id, cost).catch((err: unknown) => {
      console.error(`[usage] settle failed: ${err instanceof Error ? err.message : String(err)}`);
    })));
  }

  return async function handle(request: Request, env: Env, ctx?: WaitUntil): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json(200, { ok: true });

    if (url.pathname === "/visits") {
      const cors = { "access-control-allow-origin": SITE_ORIGIN };
      if (request.method !== "GET") return json(405, { error: "method not allowed" }, { allow: "GET", ...cors });
      if (!env.ANALYTICS_API_TOKEN || !env.ANALYTICS_SITE_TAG || !env.CLOUDFLARE_ACCOUNT_ID) return json(200, { enabled: false }, cors);
      const count = await visits(env, now());
      if (count === null) return json(503, { error: "visits are unavailable right now" }, cors);
      return json(200, { enabled: true, visits: count, days: VISIT_DAYS }, { "cache-control": "public, max-age=3600", ...cors });
    }

    if (url.pathname === "/usage") {
      if (request.method !== "GET") return json(405, { error: "method not allowed" }, { allow: "GET" });
      if (!env.FIREBASE_PROJECT_ID) return json(500, { error: "proxy is not configured" });
      const user = await userId(request, env);
      if (!user) return json(401, { error: "sign in required" });
      const usage = ledger(env, user);
      if (!usage) return json(200, { enabled: false }, { "cache-control": "no-store" });
      try {
        const at = now().getTime();
        const [summary, premium, open] = await Promise.all([
          usage.summary(limitOf(env), at),
          usage.premium(premiumLimitOf(env), at),
          poolOpen(env, at),
        ]);
        const switched: SwitchReason | null = premium.used >= premium.limit ? "user" : open ? null : "everyone";
        return json(200, { enabled: true, ...summary, premium: { ...premium, switched } }, { "cache-control": "no-store" });
      } catch {
        return json(503, { error: "usage is unavailable right now" });
      }
    }

    if (url.pathname === "/interest") {
      if (request.method !== "POST") return json(405, { error: "method not allowed" }, { allow: "POST" });
      if (!env.FIREBASE_PROJECT_ID) return json(500, { error: "proxy is not configured" });
      const who = await signedIn(request, env);
      if (!who) return json(401, { error: "sign in required" });
      const demand = demandOf(env);
      if (!demand) return json(503, { error: "not available" });
      try {
        await demand.interest(who.uid, who.email, now().getTime());
      } catch {
        return json(503, { error: "couldn't save that, try again shortly" });
      }
      return json(200, { ok: true });
    }

    if (url.pathname === "/want-more") {
      if (request.method !== "POST") return json(405, { error: "method not allowed" }, { allow: "POST" });
      if (!env.FIREBASE_PROJECT_ID) return json(500, { error: "proxy is not configured" });
      const user = await userId(request, env);
      if (!user) return json(401, { error: "sign in required" });
      let want: unknown;
      try {
        want = ((await request.json()) as { want?: unknown } | null)?.want;
      } catch { /* not JSON: refused below */ }
      if (typeof want !== "boolean") return json(400, { error: "body needs want: true or false" });
      const demand = demandOf(env);
      if (!demand) return json(503, { error: "not available" });
      try {
        await demand.wantMore(user, want, now().getTime());
      } catch {
        return json(503, { error: "couldn't save that, try again shortly" });
      }
      return json(200, { ok: true });
    }

    if (url.pathname === "/admin/demand") {
      if (request.method !== "GET") return json(405, { error: "method not allowed" }, { allow: "GET" });
      const given = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      if (!env.ADMIN_TOKEN || !given || !(await sameSecret(given, env.ADMIN_TOKEN))) return json(401, { error: "unauthorized" });
      const demand = demandOf(env);
      if (!demand) return json(200, { enabled: false }, { "cache-control": "no-store" });
      try {
        return json(200, { enabled: true, ...(await demand.summary(now().getTime())) }, { "cache-control": "no-store" });
      } catch {
        return json(503, { error: "demand is unavailable right now" });
      }
    }

    const route = /^\/ai\/run\/(.+)$/.exec(url.pathname);
    if (!route) return json(404, { error: "not found" });
    if (request.method !== "POST") return json(405, { error: "method not allowed" }, { allow: "POST" });
    if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN || !env.FIREBASE_PROJECT_ID) {
      return json(500, { error: "proxy is not configured" });
    }

    const asked = decodeURIComponent(route[1]);
    if (!(ALLOWED_MODELS as readonly string[]).includes(asked)) return json(400, { error: "model not allowed" });

    const who = await signedIn(request, env);
    if (!who) return json(401, { error: "sign in required" });
    if (!who.provider || !ANSWER_PROVIDERS.has(who.provider)) return json(403, { error: PROVIDER_REFUSED });
    const user = who.uid;

    const declared = Number(request.headers.get("content-length"));
    if (declared > MAX_BODY_BYTES) return json(413, { error: "request too large" });
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json(413, { error: "request too large" });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      body = parsed as Record<string, unknown>;
    } catch {
      return json(400, { error: "body must be a JSON object" });
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return json(400, { error: "body needs a messages array" });
    }
    const cap = positiveInt(env.MAX_OUTPUT_TOKENS, 1024);
    const wanted = typeof body.max_tokens === "number" && body.max_tokens > 0 ? Math.floor(body.max_tokens) : cap;
    const maxTokens = Math.min(wanted, cap);
    body.max_tokens = maxTokens;

    const usage = ledger(env, user);
    let model = asked;
    let switched: SwitchReason | null = null;
    const questionId = request.headers.get(QUESTION_HEADER);
    const question = questionId && QUESTION_ID.test(questionId) ? questionId.toLowerCase() : null;
    if (usage && question && isPremium(asked)) {
      try {
        const at = now().getTime();
        switched = await usage.admit({ question, limit: premiumLimitOf(env), poolOpen: await poolOpen(env, at) }, at);
      } catch {
        return json(503, { error: "usage check unavailable, try again shortly" });
      }
      if (switched) {
        model = FALLBACK_MODEL;
        delete body.chat_template_kwargs; // Gemma's and GLM's own setting
      }
    }
    const outbound = JSON.stringify(body);

    // Reserve the call's estimated cost before sending it: first on the user's 24-hour budget, then
    // on the all-users one. Each Durable Object serializes its requests, so parallel questions can't
    // both slip past. A refusal by the second releases the first.
    const everyone = usage ? ledger(env, GLOBAL_LEDGER) : null;
    const estimate = estimateCost(model, new TextEncoder().encode(outbound).byteLength, maxTokens);
    const held: Held[] = [];
    const release = async () => {
      const undo = held.map(({ usage: u, id }) => u.cancel(id).catch(() => {}));
      if (usage && question && isPremium(asked)) undo.push(usage.forget(question).catch(() => {}));
      await Promise.all(undo);
    };
    if (usage) {
      let result;
      try {
        result = await usage.reserve(model, estimate, limitOf(env), now().getTime());
      } catch {
        await release();
        return json(503, { error: "usage check unavailable, try again shortly" });
      }
      if (!result.ok) {
        await release();
        noteCapHit(env, ctx, user, "user");
        return json(429, { error: "usage limit reached", usage: result.summary }, { "retry-after": retryAfter(result.summary.nextFreeAt, now()) });
      }
      held.push({ usage, id: result.id });
    }
    if (everyone) {
      let result;
      try {
        result = await everyone.reserve(model, estimate, globalLimitOf(env), now().getTime());
      } catch {
        await release();
        return json(503, { error: "usage check unavailable, try again shortly" });
      }
      if (!result.ok) {
        await release();
        noteCapHit(env, ctx, user, "allocation");
        return json(429, { error: ALLOCATION_USED_UP }, { "retry-after": retryAfter(result.summary.nextFreeAt, now()) });
      }
      held.push({ usage: everyone, id: result.id });
    }

    let reply: Response;
    try {
      reply = await upstream(
        `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
        {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
          body: outbound,
          signal: request.signal,
        },
      );
    } catch {
      await release();
      return json(502, { error: "Workers AI unreachable" });
    }
    if (!reply.ok) {
      // Never echo the upstream body: it can describe the account or the request. A 429 is only
      // classified (allocation used up vs busy) so the app can say which.
      const usedUp = reply.status === 429 && (await isAllocationUsedUp(reply));
      await reply.body?.cancel().catch(() => {});
      await release();
      if (usedUp) {
        noteCapHit(env, ctx, user, "allocation");
        return json(429, { error: ALLOCATION_USED_UP });
      }
      return json(reply.status === 429 ? 429 : 502, { error: `Workers AI returned HTTP ${reply.status}` });
    }

    let clientBody = reply.body;
    if (held.length > 0) {
      if (reply.body) {
        // One copy streams to the user; the other is read to its end for the `usage` frame.
        const [toClient, toLedger] = reply.body.tee();
        clientBody = toClient;
        const settling = settleFromStream(held, model, toLedger, estimate);
        if (ctx) ctx.waitUntil(settling);
      } else {
        await release();
      }
    }
    return new Response(clientBody, {
      status: 200,
      headers: {
        "content-type": reply.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
        "x-localcortex-model": model,
        ...(switched ? { "x-localcortex-switched": switched } : {}),
      },
    });
  };
}

const handle = createHandler();
export default { fetch: (request: Request, env: Env, ctx: WaitUntil) => handle(request, env, ctx) };
