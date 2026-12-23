import { afterEach, describe, expect, test, vi } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { blendRerank, pairIds, loadLocalReranker, rerankLocal, scoreLocal } from "../src/retrieval/localReranker.js";
import { rerankConfig } from "../src/config.js";

const chunk = (i: number) => ({ text: `passage ${i}`, source: "doc.pdf", score: 0.7, chunkIndex: i });

describe("blendRerank", () => {
  test("0.5/(60+reranker rank) + 0.5/(60+search rank), top k, ties keep search order", () => {
    // Two candidates, reranker reverses them: both score 0.5/61 + 0.5/62 -> search order wins.
    const out = blendRerank([0, 1].map(chunk), [0, 5], 2);
    expect(out.map((c) => c.chunkIndex)).toEqual([0, 1]);
    expect(out[0].rerankScore).toBeCloseTo(0.5 / 62 + 0.5 / 61, 12);
    expect(blendRerank([0, 1, 2].map(chunk), [3, 2, 1], 1)).toHaveLength(1);
  });
  test("a strong reranker vote lifts a lower search hit", () => {
    const cands = [0, 1, 2, 3, 4].map(chunk);
    const out = blendRerank(cands, [1, 0, 0, 0, 9], 5);
    // 0: 0.5/62+0.5/61, 1: 0.5/63+0.5/62, 4: 0.5/61+0.5/65, 2: 0.5/64+0.5/63 -> 4 jumps 2 and 3.
    expect(out.map((c) => c.chunkIndex)).toEqual([0, 1, 4, 2, 3]);
    expect(out[0]).toMatchObject({ text: "passage 0", score: 0.7 });
  });
  test("rejects a score count mismatch", () => {
    expect(() => blendRerank([chunk(0)], [], 1)).toThrow("wrong number");
  });
});

test("pairIds keeps the query and the final </s>, cutting only the passage", () => {
  const ids = pairIds([10, 11], Array.from({ length: 600 }, (_, i) => 100 + i));
  expect(ids).toHaveLength(512);
  expect(ids.slice(0, 5)).toEqual([0, 10, 11, 2, 2]);
  expect(ids.at(-1)).toBe(2);
  expect(pairIds([10], [7])).toEqual([0, 10, 2, 2, 7, 2]);
});

describe("fallback", () => {
  const dir = rerankConfig.modelDir;
  afterEach(() => { rerankConfig.modelDir = dir; vi.restoreAllMocks(); });
  test("a missing model keeps the search order and logs once per question", async () => {
    rerankConfig.modelDir = path.join("does", "not", "exist");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cands = [0, 1, 2].map(chunk);
    const out = await rerankLocal("q", cands, 2);
    expect(out).toEqual(cands.slice(0, 2));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("using search order"));
  });
  test("an aborted question rejects instead of falling back", async () => {
    rerankConfig.modelDir = path.join("does", "not", "exist");
    const ac = new AbortController(); ac.abort();
    await expect(rerankLocal("q", [chunk(0)], 1, ac.signal)).rejects.toThrow();
  });
});

const modelPresent = existsSync(path.join(path.resolve(rerankConfig.modelDir), "onnx", "model_int8.onnx"));
test.skipIf(!modelPresent)("live: the relevant passage scores far above an unrelated one", async () => {
  const [good, bad] = await scoreLocal("How many vacation days do employees get?", [
    "Full-time employees receive 20 days of paid vacation per year.",
    "The cafeteria serves lunch from noon to 2 pm.",
  ]);
  expect(good).toBeGreaterThan(bad + 3);
}, 120_000);

describe.skipIf(!modelPresent)("live: the reranker process", () => {
  const passages = Array.from({ length: 20 }, (_, i) => `Policy ${i}. ${"Employees keep their unused days until March. ".repeat(12)}`);

  test("scoring leaves the API process free", async () => {
    await loadLocalReranker();
    let last = performance.now(), worst = 0;
    const timer = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 10);
    await scoreLocal("Do unused days carry over?", passages);
    clearInterval(timer);
    expect(worst).toBeLessThan(250);
  }, 120_000);

  test("cancelling stops between batches and the next question still works", async () => {
    const ac = new AbortController();
    const run = scoreLocal("q", passages, ac.signal);
    setTimeout(() => ac.abort(), 50);
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(await scoreLocal("q", ["still here"])).toHaveLength(1);
  }, 120_000);

  test("a killed process falls back to search order, then restarts", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const worker = await loadLocalReranker();
    const cands = [0, 1, 2].map(chunk);
    const run = rerankLocal("q", cands, 2);
    setTimeout(() => void worker.kill("SIGKILL"), 5);
    expect(await run).toEqual(cands.slice(0, 2));
    expect(await scoreLocal("q", ["back again"])).toHaveLength(1);
    expect(await loadLocalReranker()).not.toBe(worker);
    vi.restoreAllMocks();
  }, 120_000);
});
