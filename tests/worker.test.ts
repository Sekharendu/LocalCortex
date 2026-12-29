import { describe, test, expect, beforeAll, vi } from "vitest";
import { ALLOWED_MODELS, Demand, UserUsage, createHandler, type Env, type WaitUntil } from "../worker/src/index.js";
import type { DurableObjectNamespaceLike } from "../worker/src/usage.js";
import { ANSWER_MODELS } from "../src/generation/models.js";
import { testSigner, TEST_PROJECT_ID } from "./helpers/tokens.js";
import { memorySql } from "./helpers/memorySql.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed response bodies, checked by expect
type Json = Record<string, any>;

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const SSE_WITH_USAGE =
  'data: {"response":"Hello"}\n\ndata: {"response":"","usage":{"prompt_tokens":2000,"completion_tokens":500,"total_tokens":2500}}\n\ndata: [DONE]\n\n';

/** A USAGE binding that runs the real Durable Object class, one per user, over in-memory SQLite. */
function fakeUsageNamespace(): { USAGE: DurableObjectNamespaceLike } {
  const objects = new Map<string, UserUsage>();
  return {
    USAGE: {
      idFromName: (name) => name,
      get: (id) => {
        const key = String(id);
        if (!objects.has(key)) objects.set(key, new UserUsage({ storage: { sql: memorySql() } }));
        const obj = objects.get(key)!;
        return { fetch: (input, init) => obj.fetch(new Request(input, init)) };
      },
    },
  };
}

/** A DEMAND binding running the real Durable Object class over in-memory SQLite. */
function fakeDemandNamespace(): { DEMAND: DurableObjectNamespaceLike } {
  let obj: Demand | undefined;
  return {
    DEMAND: {
      idFromName: (name) => name,
      get: () => {
        obj ??= new Demand({ storage: { sql: memorySql() } });
        return { fetch: (input, init) => obj!.fetch(new Request(input, init)) };
      },
    },
  };
}

/** A stand-in for the Workers execution context that lets a test wait for background work. */
function waiter(): WaitUntil & { done(): Promise<void> } {
  const pending: Promise<unknown>[] = [];
  return { waitUntil: (p) => { pending.push(p); }, done: async () => { await Promise.all(pending); } };
}

function env(extra: Partial<Env> = {}): Env {
  return {
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
    CLOUDFLARE_API_TOKEN: "upstream-secret",
    FIREBASE_PROJECT_ID: TEST_PROJECT_ID,
    ...extra,
  };
}

let signer: Awaited<ReturnType<typeof testSigner>>;
beforeAll(async () => { signer = await testSigner(); });

function setup(
  reply: () => Response = () => new Response('data: {"response":"hi"}\n\n', { headers: { "content-type": "text/event-stream" } }),
  clock = { t: Date.parse("2026-11-25T10:00:00Z") },
) {
  const upstream = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => reply());
  const handle = createHandler({ jwks: signer.jwks, fetchUpstream: upstream as unknown as typeof fetch, now: () => new Date(clock.t) });
  return { handle, upstream };
}

function usageReq(handle: ReturnType<typeof createHandler>, e: Env, token?: string) {
  return handle(new Request("https://proxy.example/usage", { headers: token ? { authorization: `Bearer ${token}` } : {} }), e);
}

async function call(
  handle: ReturnType<typeof createHandler>,
  e: Env,
  opts: { token?: string; body?: unknown; model?: string; method?: string; question?: string } = {},
  ctx?: WaitUntil,
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.question) headers["x-localcortex-question"] = opts.question;
  return handle(
    new Request(`https://proxy.example/ai/run/${opts.model ?? MODEL}`, {
      method: opts.method ?? "POST",
      headers,
      body: opts.method === "GET" ? undefined : JSON.stringify(opts.body ?? { messages: [{ role: "user", content: "hi" }], max_tokens: 512 }),
    }),
    e,
    ctx,
  );
}

describe("answer proxy Worker", () => {
  test("its model allowlist matches the app's answer models", () => {
    expect([...ALLOWED_MODELS].sort()).toEqual(Object.values(ANSWER_MODELS).map((m) => m.id).sort());
  });

  test("health is public", async () => {
    const { handle } = setup();
    const res = await handle(new Request("https://proxy.example/health"), env());
    expect(res.status).toBe(200);
  });

  test("forwards a signed-in request with the secret token and streams the reply back", async () => {
    const { handle, upstream } = setup();
    const res = await call(handle, env(), { token: await signer.sign() });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toContain('"response":"hi"');
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`);
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer upstream-secret");
    expect(JSON.parse(String(init?.body))).toEqual({ messages: [{ role: "user", content: "hi" }], max_tokens: 512 });
  });

  test("401 without a token or with a bad one, and nothing is forwarded", async () => {
    const { handle, upstream } = setup();
    expect((await call(handle, env())).status).toBe(401);
    expect((await call(handle, env(), { token: await signer.sign({}, { foreignKey: true }) })).status).toBe(401);
    expect((await call(handle, env(), { token: await signer.sign({ aud: "other-project" }) })).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  test("only the app's answer models are allowed", async () => {
    const { handle, upstream } = setup();
    const res = await call(handle, env(), { token: await signer.sign(), model: "@cf/meta/llama-3.1-70b-instruct" });
    expect(res.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  test("caps max_tokens", async () => {
    const { handle, upstream } = setup();
    await call(handle, env({ MAX_OUTPUT_TOKENS: "600" }), { token: await signer.sign(), body: { messages: [{ role: "user", content: "x" }], max_tokens: 100000 } });
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body)).max_tokens).toBe(600);
  });

  test("rejects bodies that aren't a messages request", async () => {
    const { handle } = setup();
    const token = await signer.sign();
    expect((await call(handle, env(), { token, body: { prompt: "x" } })).status).toBe(400);
    expect((await call(handle, env(), { token, body: [1, 2] })).status).toBe(400);
    expect((await call(handle, env(), { token, body: { messages: [{ role: "user", content: "x".repeat(300_000) }] } })).status).toBe(413);
  });

  describe("neuron budget over a rolling 24 hours", () => {
    // 2000 prompt + 500 output tokens on gemma = 18.182 + 13.6365 = 31.8185 neurons per call.
    const reply = () => new Response(SSE_WITH_USAGE, { headers: { "content-type": "text/event-stream" } });

    test("settles each call to its reported cost and reports it on /usage", async () => {
      const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
      const { handle } = setup(reply, clock);
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE, USER_NEURON_LIMIT: "100" });
      const token = await signer.sign();
      const ctx = waiter();
      const res = await call(handle, e, { token }, ctx);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("Hello");
      await ctx.done();

      const u = (await (await usageReq(handle, e, token)).json()) as Json;
      expect(u).toMatchObject({ enabled: true, limit: 100, used: 31.8, remaining: 68.2, windowHours: 24, calls: 1 });
      expect(u.byModel).toEqual({ [MODEL]: 31.8 });
      expect(u.nextFreeAt).toBe("2026-11-26T10:00:00.000Z");
    });

    test("refuses with 429 once the budget is used, and frees up 24 hours later", async () => {
      const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
      const { handle, upstream } = setup(reply, clock);
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE, USER_NEURON_LIMIT: "60" });
      const token = await signer.sign({ sub: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" });
      for (let i = 0; i < 2; i++) {
        const ctx = waiter();
        expect((await call(handle, e, { token }, ctx)).status).toBe(200);
        await ctx.done();
        clock.t += 60 * 60 * 1000;
      }
      const refused = await call(handle, e, { token });
      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).toBe(String(22 * 60 * 60)); // first call leaves at 10:00 tomorrow
      const body = (await refused.json()) as Json;
      expect(body.error).toBe("usage limit reached");
      expect(body.usage).toMatchObject({ used: 63.6, remaining: 0 });
      expect(upstream).toHaveBeenCalledTimes(2);

      // Someone else has their own budget.
      expect((await call(handle, e, { token: await signer.sign() })).status).toBe(200);

      clock.t = Date.parse("2026-11-26T10:00:00Z");
      expect((await call(handle, e, { token })).status).toBe(200);
    });

    test("a call Workers AI refuses costs nothing", async () => {
      const { handle } = setup(() => new Response("busy", { status: 429 }));
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE });
      const token = await signer.sign();
      expect((await call(handle, e, { token })).status).toBe(429);
      expect(await (await usageReq(handle, e, token)).json()).toMatchObject({ used: 0, calls: 0 });
    });

    test("names the account's used-up daily allocation (4006) without echoing Cloudflare's body", async () => {
      const cfBody = JSON.stringify({
        success: false,
        errors: [{ code: 4006, message: "you have used up your daily free allocation of 10,000 neurons, account abc123" }],
      });
      const { handle } = setup(() => new Response(cfBody, { status: 429 }));
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE });
      const token = await signer.sign();
      const res = await call(handle, e, { token });
      expect(res.status).toBe(429);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: "cloudflare daily allocation used up" });
      expect(text).not.toContain("abc123");
      expect(await (await usageReq(handle, e, token)).json()).toMatchObject({ used: 0, calls: 0 });
    });

    test("a reply without a usage frame keeps its estimate", async () => {
      const { handle } = setup();
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE });
      const token = await signer.sign();
      const ctx = waiter();
      await (await call(handle, e, { token }, ctx)).text();
      await ctx.done();
      const u = (await (await usageReq(handle, e, token)).json()) as Json;
      expect(u.used).toBeGreaterThan(13); // 512 output tokens at gemma's rate alone is ~14
    });

    test("/usage needs a token, and says when the limit is off", async () => {
      const { handle } = setup();
      expect((await usageReq(handle, env({ USAGE: fakeUsageNamespace().USAGE }))).status).toBe(401);
      expect(await (await usageReq(handle, env(), await signer.sign())).json()).toEqual({ enabled: false });
    });

    test("fails closed when the ledger can't be reached", async () => {
      const { handle, upstream } = setup();
      const broken = { idFromName: () => "x", get: () => ({ fetch: async () => new Response("down", { status: 500 }) }) };
      const res = await call(handle, env({ USAGE: broken }), { token: await signer.sign() });
      expect(res.status).toBe(503);
      expect(upstream).not.toHaveBeenCalled();
    });
  });

  test("answers only Google and GitHub sign-ins; other providers get 403 but can still read /usage", async () => {
    const { handle, upstream } = setup();
    const { USAGE } = fakeUsageNamespace();
    const e = env({ USAGE });
    for (const provider of ["password", "anonymous", "custom"]) {
      const token = await signer.sign({ firebase: { sign_in_provider: provider } });
      const res = await call(handle, e, { token });
      expect(res.status).toBe(403);
      expect(((await res.json()) as Json).error).toBe("sign in with Google or GitHub");
      expect((await usageReq(handle, e, token)).status).toBe(200);
    }
    expect((await call(handle, e, { token: await signer.sign({ firebase: {} }) })).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    expect((await call(handle, e, { token: await signer.sign({ firebase: { sign_in_provider: "github.com" } }) })).status).toBe(200);
  });

  describe("global budget across all users", () => {
    const reply = () => new Response(SSE_WITH_USAGE, { headers: { "content-type": "text/event-stream" } });

    test("settles to the measured cost, refuses the next user with the allocation error, and frees their own reservation", async () => {
      const { handle, upstream } = setup(reply);
      const { USAGE } = fakeUsageNamespace();
      // The ledger refuses once the total reaches the limit: one call measures 31.8 neurons.
      const e = env({ USAGE, USER_NEURON_LIMIT: "100", GLOBAL_NEURON_LIMIT: "30" });
      const ctx = waiter();
      expect((await call(handle, e, { token: await signer.sign() }, ctx)).status).toBe(200);
      await ctx.done();

      const second = await signer.sign();
      const refused = await call(handle, e, { token: second });
      expect(refused.status).toBe(429);
      expect(((await refused.json()) as Json).error).toBe("cloudflare daily allocation used up");
      expect(refused.headers.get("retry-after")).toBeTruthy();
      expect(upstream).toHaveBeenCalledTimes(1);
      // The refused user's own budget is untouched: their reservation was cancelled.
      expect(((await (await usageReq(handle, e, second)).json()) as Json).used).toBe(0);
    });

    test("frees up 24 hours later", async () => {
      const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
      const { handle } = setup(reply, clock);
      const { USAGE } = fakeUsageNamespace();
      const e = env({ USAGE, GLOBAL_NEURON_LIMIT: "30" });
      const ctx = waiter();
      await call(handle, e, { token: await signer.sign() }, ctx);
      await ctx.done();
      expect((await call(handle, e, { token: await signer.sign() })).status).toBe(429);
      clock.t = Date.parse("2026-11-26T10:00:01Z");
      expect((await call(handle, e, { token: await signer.sign() })).status).toBe(200);
    });
  });

  test("upstream errors are reported without their body", async () => {
    const { handle } = setup(() => new Response("account details here", { status: 403 }));
    const res = await call(handle, env(), { token: await signer.sign() });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toContain("HTTP 403");
    expect(text).not.toContain("account details");
  });

  test("unconfigured Worker refuses instead of calling out", async () => {
    const { handle, upstream } = setup();
    const res = await call(handle, env({ CLOUDFLARE_API_TOKEN: "" }), { token: await signer.sign() });
    expect(res.status).toBe(500);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe("demand ledger routes", () => {
  const admin = (handle: ReturnType<typeof createHandler>, e: Env, secret?: string) =>
    handle(new Request("https://proxy.example/admin/demand", { headers: secret ? { authorization: `Bearer ${secret}` } : {} }), e);
  const interest = (handle: ReturnType<typeof createHandler>, e: Env, token?: string) =>
    handle(new Request("https://proxy.example/interest", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {} }), e);

  test("/admin/demand needs ADMIN_TOKEN, and is off without one", async () => {
    const { handle } = setup();
    const e = env({ ...fakeDemandNamespace(), ADMIN_TOKEN: "admin-secret" });
    expect((await admin(handle, e)).status).toBe(401);
    expect((await admin(handle, e, "wrong")).status).toBe(401);
    expect((await admin(handle, e, "admin-secret")).status).toBe(200);
    expect((await admin(handle, env(fakeDemandNamespace()), "")).status).toBe(401);
  });

  test("/interest needs a sign-in and counts each user once, with their email", async () => {
    const { handle } = setup();
    const e = env({ ...fakeDemandNamespace(), ADMIN_TOKEN: "s" });
    expect((await interest(handle, e)).status).toBe(401);
    const token = await signer.sign({ sub: "user-one", email: "one@example.test" });
    expect((await interest(handle, e, token)).status).toBe(200);
    expect((await interest(handle, e, token)).status).toBe(200);
    const body = (await (await admin(handle, e, "s")).json()) as Json;
    expect(body.interested).toBe(1);
    expect(body.list).toEqual([{ email: "one@example.test", at: "2026-11-25T10:00:00.000Z" }]);
  });

  test("a refusal at the user's limit is recorded once per user per day", async () => {
    const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
    const { handle } = setup(undefined, clock);
    const e = env({ ...fakeUsageNamespace(), ...fakeDemandNamespace(), USER_NEURON_LIMIT: "1", ADMIN_TOKEN: "s" });
    const token = await signer.sign({ sub: "capped-user" });
    const first = waiter();
    expect((await call(handle, e, { token }, first)).status).toBe(200);
    await first.done();
    for (let i = 0; i < 3; i++) {
      const ctx = waiter();
      expect((await call(handle, e, { token }, ctx)).status).toBe(429);
      await ctx.done();
    }
    const body = (await (await admin(handle, e, "s")).json()) as Json;
    expect(body.capHitUsers7d).toBe(1);
    expect(body.capHitUsers30d).toBe(1);
  });
});

describe("DemandLedger counts", () => {
  test("counts each user once, by window, and only cap-hit users who also asked", async () => {
    const { DemandLedger } = await import("../worker/src/demand.js");
    const ledger = new DemandLedger(memorySql());
    const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
    const now = day("2026-12-21");

    ledger.capHit("asha", "user", day("2026-12-20"));
    ledger.capHit("asha", "user", day("2026-12-21")); // second day: still one user
    ledger.capHit("ben", "allocation", day("2026-12-19"));
    ledger.capHit("chen", "user", day("2026-11-30")); // inside 30 days, outside 7
    ledger.capHit("dev", "user", day("2026-10-01")); // outside 30 days
    ledger.interest("ben", "ben@example.com", day("2026-12-19"));
    ledger.interest("dev", "dev@example.com", day("2026-10-01")); // asked, but hit the cap too long ago
    ledger.interest("eve", "eve@example.com", day("2026-12-20")); // asked without ever hitting the cap

    const s = ledger.summary(now);
    expect(s.capHitUsers7d).toBe(2); // asha, ben
    expect(s.capHitUsers30d).toBe(3); // asha, ben, chen
    expect(s.interested).toBe(3); // ben, dev, eve
    expect(s.interestedAfterCapHit30d).toBe(1); // ben only
    expect(s.list.map((r) => r.email)).toEqual(["eve@example.com", "ben@example.com", "dev@example.com"]);
  });
});

describe("GET /visits", () => {
  const ON = { ANALYTICS_API_TOKEN: "analytics-secret", ANALYTICS_SITE_TAG: "site-tag" };
  const get = (handle: ReturnType<typeof createHandler>, e: Env, method = "GET") =>
    handle(new Request("https://proxy.example/visits", { method }), e);
  const reply = (visits: number) => () =>
    Response.json({ data: { viewer: { accounts: [{ visits: [{ sum: { visits } }] }] } }, errors: null });

  test("returns the 30-day count to the website, using its own token", async () => {
    const { handle, upstream } = setup(reply(1204));
    const res = await get(handle, env(ON));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: true, visits: 1204, days: 30 });
    expect(res.headers.get("access-control-allow-origin")).toBe("https://localcortex.space");
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/graphql");
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer analytics-secret");
    expect(JSON.parse(String(init!.body)).variables).toEqual({
      account: ACCOUNT,
      site: "site-tag",
      from: "2026-10-26T10:00:00.000Z",
      to: "2026-11-25T10:00:00.000Z",
    });
  });

  test("asks Cloudflare at most once an hour", async () => {
    const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
    const { handle, upstream } = setup(reply(600), clock);
    await Promise.all([get(handle, env(ON)), get(handle, env(ON))]);
    clock.t += 59 * 60_000;
    await get(handle, env(ON));
    expect(upstream).toHaveBeenCalledTimes(1);
    clock.t += 2 * 60_000;
    await get(handle, env(ON));
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  test("a failure gives no upstream detail and is retried after five minutes, not on every request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const clock = { t: Date.parse("2026-11-25T10:00:00Z") };
    const { handle, upstream } = setup(() => Response.json({ data: null, errors: [{ message: `no access to ${ACCOUNT}` }] }), clock);
    const res = await get(handle, env(ON));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain(ACCOUNT);
    expect(JSON.stringify(log.mock.calls)).not.toContain(ACCOUNT);
    clock.t += 4 * 60_000;
    await get(handle, env(ON));
    expect(upstream).toHaveBeenCalledTimes(1);
    clock.t += 2 * 60_000;
    await get(handle, env(ON));
    expect(upstream).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  test("no visits yet counts as zero", async () => {
    const { handle } = setup(() => Response.json({ data: { viewer: { accounts: [{ visits: [] }] } } }));
    expect(await (await get(handle, env(ON))).json()).toMatchObject({ visits: 0 });
  });

  test("is off without its secrets, and only answers GET", async () => {
    const { handle, upstream } = setup(reply(1));
    expect(await (await get(handle, env())).json()).toEqual({ enabled: false });
    expect((await get(handle, env(ON), "POST")).status).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe("switching to Granite", () => {
  const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
  const GLM = "@cf/zai-org/glm-4.7-flash";
  const q = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const sse = () => new Response(SSE_WITH_USAGE, { headers: { "content-type": "text/event-stream" } });
  const ranOn = (upstream: ReturnType<typeof setup>["upstream"]) =>
    upstream.mock.calls.map(([url]) => String(url).split("/ai/run/")[1]);
  const premiumOf = async (handle: ReturnType<typeof createHandler>, e: Env, token: string) =>
    ((await (await usageReq(handle, e, token)).json()) as Json).premium as Json;

  test("the fourth Gemma or GLM question is answered by Granite, and the reply says so", async () => {
    const { handle, upstream } = setup(sse);
    const e = env(fakeUsageNamespace());
    const token = await signer.sign();
    const w = waiter();
    const body = { messages: [{ role: "user", content: "hi" }], chat_template_kwargs: { enable_thinking: false } };
    for (const [n, model] of [[1, MODEL], [2, GLM], [3, MODEL]] as const) {
      const res = await call(handle, e, { token, model, question: q(n), body }, w);
      expect(res.headers.get("x-localcortex-model")).toBe(model);
      expect(res.headers.get("x-localcortex-switched")).toBeNull();
      await res.text();
    }
    expect(await premiumOf(handle, e, token)).toMatchObject({ limit: 3, used: 3, switched: "user" });
    const fourth = await call(handle, e, { token, question: q(4), body }, w);
    expect(fourth.headers.get("x-localcortex-model")).toBe(GRANITE);
    expect(fourth.headers.get("x-localcortex-switched")).toBe("user");
    await fourth.text();
    await w.done();
    expect(ranOn(upstream)).toEqual([MODEL, GLM, MODEL, GRANITE]);
    expect(JSON.parse(String(upstream.mock.calls[3][1]?.body))).not.toHaveProperty("chat_template_kwargs");
    // Charged at Granite's rate, and another user still has their own three.
    const usage = (await (await usageReq(handle, e, token)).json()) as Json;
    expect(usage.byModel[GRANITE]).toBeLessThan(usage.byModel[GLM]);
    expect(await premiumOf(handle, e, await signer.sign({ sub: "someone-else", user_id: "someone-else" }))).toMatchObject({ used: 0, switched: null });
  });

  test("four questions at once: exactly one is moved", async () => {
    const { handle, upstream } = setup(sse);
    const e = env(fakeUsageNamespace());
    const token = await signer.sign();
    await Promise.all([1, 2, 3, 4].map(async (n) => (await call(handle, e, { token, question: q(n) })).text()));
    expect(ranOn(upstream).filter((m) => m === GRANITE)).toHaveLength(1);
  });

  test("everyone is moved once the shared pool is used, even with questions left", async () => {
    const { handle } = setup(sse);
    const e = env({ ...fakeUsageNamespace(), PREMIUM_POOL_NEURONS: "20" });
    const w = waiter();
    await (await call(handle, e, { token: await signer.sign(), question: q(1) }, w)).text();
    await w.done();
    const other = await signer.sign({ sub: "someone-else", user_id: "someone-else" });
    expect(await premiumOf(handle, e, other)).toMatchObject({ used: 0, switched: "everyone" });
    const res = await call(handle, e, { token: other, question: q(2) });
    expect(res.headers.get("x-localcortex-switched")).toBe("everyone");
  });

  test("Granite questions and calls with no question id don't count and aren't moved", async () => {
    const { handle, upstream } = setup(sse);
    const e = env(fakeUsageNamespace());
    const token = await signer.sign();
    for (let n = 0; n < 4; n++) await (await call(handle, e, { token })).text();
    await (await call(handle, e, { token, model: GRANITE, question: q(9) })).text();
    await (await call(handle, e, { token, question: "not-a-uuid" })).text();
    expect(ranOn(upstream)).toEqual([MODEL, MODEL, MODEL, MODEL, GRANITE, MODEL]);
    expect(await premiumOf(handle, e, token)).toMatchObject({ used: 0 });
  });

  test("a failed call gives the question back", async () => {
    const { handle } = setup(() => new Response("{}", { status: 500 }));
    const e = env(fakeUsageNamespace());
    const token = await signer.sign();
    await call(handle, e, { token, question: q(1) });
    expect(await premiumOf(handle, e, token)).toMatchObject({ used: 0 });
  });

  test("the yes/no answer is kept once per user and counted for the admin", async () => {
    const { handle } = setup();
    const e = env({ ...fakeDemandNamespace(), ADMIN_TOKEN: "s" });
    const answer = (token: string | undefined, body: string) =>
      handle(new Request("https://proxy.example/want-more", { method: "POST", body, headers: token ? { authorization: `Bearer ${token}` } : {} }), e);
    const token = await signer.sign();
    expect((await answer(undefined, '{"want":true}')).status).toBe(401);
    expect((await answer(token, '{"want":"yes"}')).status).toBe(400);
    expect((await answer(token, "nope")).status).toBe(400);
    expect((await answer(token, '{"want":false}')).status).toBe(200);
    expect((await answer(token, '{"want":true}')).status).toBe(200);
    const res = await handle(new Request("https://proxy.example/admin/demand", { headers: { authorization: "Bearer s" } }), e);
    expect(((await res.json()) as Json).wantMore).toEqual({ yes: 1, no: 0 });
  });
});
