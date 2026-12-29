import { describe, test, expect } from "vitest";
import { UsageLedger, WINDOW_MS, estimateCost, lastUsage, neuronCost } from "../worker/src/usage.js";
import { memorySql } from "./helpers/memorySql.js";

const GEMMA = "@cf/google/gemma-4-26b-a4b-it";
const T0 = Date.parse("2026-11-25T10:00:00Z");
const HOUR = 60 * 60 * 1000;

describe("premium questions (Gemma and GLM)", () => {
  const ask = (l: UsageLedger, at: number, question: string, poolOpen = true) => l.admit(at, { question, limit: 3, poolOpen });

  test("three a day, then the user is switched until the oldest leaves the window", () => {
    const l = new UsageLedger(memorySql());
    expect([1, 2, 3, 4].map((n) => ask(l, T0 + n, `q${n}`))).toEqual([null, null, null, "user"]);
    // The switched question doesn't use one up.
    expect(l.premium(T0 + 5, 3)).toEqual({ limit: 3, used: 3, nextFreeAt: new Date(T0 + 1 + WINDOW_MS).toISOString() });
    expect(ask(l, T0 + 1 + WINDOW_MS, "q5")).toBeNull();
  });

  test("every call of one question counts once and gets the same model", () => {
    const l = new UsageLedger(memorySql());
    expect([ask(l, T0, "q1"), ask(l, T0 + 1, "q1"), ask(l, T0 + 2, "q1", false)]).toEqual([null, null, null]);
    expect(l.premium(T0 + 3, 3).used).toBe(1);
    expect(ask(l, T0 + 4, "q2", false)).toBe("everyone");
    expect(ask(l, T0 + 5, "q2")).toBe("everyone");
    expect(l.premium(T0 + 6, 3).used).toBe(1);
  });

  test("a question whose call never ran is given back", () => {
    const l = new UsageLedger(memorySql());
    ask(l, T0, "q1");
    l.forget("q1");
    expect(l.premium(T0, 3)).toEqual({ limit: 3, used: 0, nextFreeAt: null });
  });
});

describe("usage ledger (rolling 24 hours)", () => {
  test("costs follow the published rates", () => {
    expect(neuronCost(GEMMA, 1_000_000, 0)).toBe(9091);
    expect(neuronCost(GEMMA, 2000, 500)).toBeCloseTo(18.182 + 13.6365, 3);
    expect(estimateCost(GEMMA, 3000, 1024)).toBeCloseTo(neuronCost(GEMMA, 1000, 1024), 6);
  });

  test("reserves, settles to the real cost and sums the window", () => {
    let n = 0;
    const l = new UsageLedger(memorySql(), () => `id${++n}`);
    expect(l.reserve(T0, GEMMA, 60, 400)).toEqual({ ok: true, id: "id1" });
    expect(l.summary(T0, 400).used).toBe(60);
    l.settle("id1", 31.24);
    const s = l.summary(T0 + HOUR, 400);
    expect(s).toMatchObject({ limit: 400, used: 31.2, remaining: 368.8, calls: 1, windowHours: 24, byModel: { [GEMMA]: 31.2 } });
    expect(s.nextFreeAt).toBe(new Date(T0 + WINDOW_MS).toISOString());
  });

  test("refuses at the limit and frees up as calls leave the window", () => {
    const l = new UsageLedger(memorySql());
    expect(l.reserve(T0, GEMMA, 250, 400).ok).toBe(true);
    // Under the limit when asked, so allowed: a call can overshoot by its own cost, once.
    expect(l.reserve(T0 + 2 * HOUR, GEMMA, 200, 400).ok).toBe(true);
    const refused = l.reserve(T0 + 3 * HOUR, GEMMA, 10, 400);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.summary).toMatchObject({ used: 450, remaining: 0, calls: 2 });
      expect(refused.summary.nextFreeAt).toBe(new Date(T0 + WINDOW_MS).toISOString());
      expect(refused.summary.clearAt).toBe(new Date(T0 + 2 * HOUR + WINDOW_MS).toISOString());
    }
    // 24 h after the first call it drops out: 200 used, room again.
    expect(l.reserve(T0 + WINDOW_MS, GEMMA, 10, 400).ok).toBe(true);
    expect(l.summary(T0 + WINDOW_MS, 400).used).toBe(210);
    expect(l.summary(T0 + 3 * WINDOW_MS, 400)).toMatchObject({ used: 0, calls: 0, nextFreeAt: null, clearAt: null });
  });

  test("pending reservations count, so calls sent together can't all pass", () => {
    const l = new UsageLedger(memorySql());
    const results = Array.from({ length: 10 }, () => l.reserve(T0, GEMMA, 60, 200));
    expect(results.filter((r) => r.ok)).toHaveLength(4); // 0, 60, 120, 180 are under 200; 240 is not
  });

  test("cancel drops a reservation that never ran", () => {
    const l = new UsageLedger(memorySql(), () => "x");
    l.reserve(T0, GEMMA, 60, 400);
    l.cancel("x");
    expect(l.summary(T0, 400).used).toBe(0);
  });

  test("finds the usage frame in SSE and in JSON replies", () => {
    const sse = 'data: {"response":"Hel"}\n\ndata: {"response":"lo","usage":{"prompt_tokens":2000,"completion_tokens":40,"total_tokens":2040}}\n\ndata: [DONE]\n\n';
    expect(lastUsage(sse)).toEqual({ prompt_tokens: 2000, completion_tokens: 40 });
    expect(lastUsage('{"result":{"response":"x","usage":{"prompt_tokens":5,"completion_tokens":1}},"success":true}')).toEqual({ prompt_tokens: 5, completion_tokens: 1 });
    expect(lastUsage('data: {"response":"no usage"}\n\n')).toBeNull();
  });
});
