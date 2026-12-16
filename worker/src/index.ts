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
 * It checks the token against Google's public keys for the Firebase project, allows only the answer
 * models LocalCortex offers, caps the output length, keeps each user inside a neuron budget over a
 * rolling 24 hours (usage.ts), and passes the request body through to Workers AI, streaming the
 * reply back.
 *
 *   GET /usage             Authorization: Bearer <Firebase ID token>
 *
 * returns that user's budget: used, remaining, and when the oldest call drops out of the window.
 */
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import { estimateCost, lastUsage, neuronCost, usageClient, type DurableObjectNamespaceLike, type UsageClient } from "./usage.js";

export { UserUsage } from "./usage.js";

/** Must match the model ids in src/generation/models.ts (a test checks this). */
export const ALLOWED_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
  "@cf/ibm-granite/granite-4.0-h-micro",
] as const;

export interface Env {
  CLOUDFLARE_ACCOUNT_ID: string;
  /** Secret: `npx wrangler secret put CLOUDFLARE_API_TOKEN`. Needs Workers AI: Read. */
  CLOUDFLARE_API_TOKEN: string;
  /** The Firebase project ID (Firebase console → Project settings). */
  FIREBASE_PROJECT_ID: string;
  /** Neurons per user in any 24 hours. Default 400 (the free 10,000 a day shared by 25 users). */
  USER_NEURON_LIMIT?: string;
  /** Highest max_tokens a request may ask for. Default 1024. */
  MAX_OUTPUT_TOKENS?: string;
  /** Durable Object namespace of per-user ledgers (class UserUsage); without it there is no limit. */
  USAGE?: DurableObjectNamespaceLike;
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
}

const MAX_BODY_BYTES = 256 * 1024;
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const MAX_UID_LENGTH = 128;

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

export function createHandler(deps: HandlerDeps = {}) {
  const upstream = deps.fetchUpstream ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? (() => new Date());
  // jose caches the remote key set for the isolate's lifetime.
  const keys: JWTVerifyGetKey = deps.jwks ? createLocalJWKSet(deps.jwks) : createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  const ledger = deps.usage ?? ((env: Env, user: string) => (env.USAGE ? usageClient(env.USAGE, user) : null));
  const limitOf = (env: Env) => positiveInt(env.USER_NEURON_LIMIT, 400);

  async function userId(request: Request, env: Env): Promise<string | null> {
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
      return typeof sub === "string" && sub.length > 0 && sub.length <= MAX_UID_LENGTH ? sub : null;
    } catch {
      return null;
    }
  }

  /** Reads the reply's second copy to its end, then settles the reservation to the reported cost. */
  async function settleFromStream(usage: UsageClient, id: string, model: string, stream: ReadableStream<Uint8Array>, fallback: number) {
    let text = "";
    try {
      const decoder = new TextDecoder();
      for await (const part of stream as unknown as AsyncIterable<Uint8Array>) text += decoder.decode(part, { stream: true });
    } catch {
      // The client went away mid-answer (upstream cancelled): use any usage that arrived, else the estimate.
    }
    const u = lastUsage(text);
    const neurons = u ? neuronCost(model, u.prompt_tokens, u.completion_tokens) : fallback;
    await usage.settle(id, Number.isFinite(neurons) ? neurons : fallback).catch((err: unknown) => {
      console.error(`[usage] settle failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  return async function handle(request: Request, env: Env, ctx?: WaitUntil): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json(200, { ok: true });

    if (url.pathname === "/usage") {
      if (request.method !== "GET") return json(405, { error: "method not allowed" }, { allow: "GET" });
      if (!env.FIREBASE_PROJECT_ID) return json(500, { error: "proxy is not configured" });
      const user = await userId(request, env);
      if (!user) return json(401, { error: "sign in required" });
      const usage = ledger(env, user);
      if (!usage) return json(200, { enabled: false }, { "cache-control": "no-store" });
      try {
        return json(200, { enabled: true, ...(await usage.summary(limitOf(env), now().getTime())) }, { "cache-control": "no-store" });
      } catch {
        return json(503, { error: "usage is unavailable right now" });
      }
    }

    const route = /^\/ai\/run\/(.+)$/.exec(url.pathname);
    if (!route) return json(404, { error: "not found" });
    if (request.method !== "POST") return json(405, { error: "method not allowed" }, { allow: "POST" });
    if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN || !env.FIREBASE_PROJECT_ID) {
      return json(500, { error: "proxy is not configured" });
    }

    const model = decodeURIComponent(route[1]);
    if (!(ALLOWED_MODELS as readonly string[]).includes(model)) return json(400, { error: "model not allowed" });

    const user = await userId(request, env);
    if (!user) return json(401, { error: "sign in required" });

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
    const asked = typeof body.max_tokens === "number" && body.max_tokens > 0 ? Math.floor(body.max_tokens) : cap;
    const maxTokens = Math.min(asked, cap);
    body.max_tokens = maxTokens;
    const outbound = JSON.stringify(body);

    // Reserve the call's estimated cost before sending it; refuse once the 24-hour budget is used.
    // The Durable Object serializes a user's requests, so parallel questions can't both slip past.
    const usage = ledger(env, user);
    const estimate = estimateCost(model, new TextEncoder().encode(outbound).byteLength, maxTokens);
    let reservation: string | null = null;
    if (usage) {
      let result;
      try {
        result = await usage.reserve(model, estimate, limitOf(env), now().getTime());
      } catch {
        return json(503, { error: "usage check unavailable, try again shortly" });
      }
      if (!result.ok) {
        return json(429, { error: "usage limit reached", usage: result.summary }, { "retry-after": retryAfter(result.summary.nextFreeAt, now()) });
      }
      reservation = result.id;
    }
    const release = async () => {
      if (usage && reservation) await usage.cancel(reservation).catch(() => {});
    };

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
      if (usedUp) return json(429, { error: ALLOCATION_USED_UP });
      return json(reply.status === 429 ? 429 : 502, { error: `Workers AI returned HTTP ${reply.status}` });
    }

    let clientBody = reply.body;
    if (usage && reservation) {
      if (reply.body) {
        // One copy streams to the user; the other is read to its end for the `usage` frame.
        const [toClient, toLedger] = reply.body.tee();
        clientBody = toClient;
        const settling = settleFromStream(usage, reservation, model, toLedger, estimate);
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
      },
    });
  };
}

const handle = createHandler();
export default { fetch: (request: Request, env: Env, ctx: WaitUntil) => handle(request, env, ctx) };
