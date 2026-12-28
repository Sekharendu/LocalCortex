import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { replaceFile, retryWhileBusy } from "../src/atomicFile.js";

let dir: string;
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), "localcortex-atomic-")); });
afterAll(() => rm(dir, { recursive: true, force: true }));

const failing = (code: string, times: number) => {
  let calls = 0;
  return vi.fn(async () => {
    if (calls++ < times) throw Object.assign(new Error(code), { code });
    return "done";
  });
};

describe("retryWhileBusy", () => {
  test.each(["EPERM", "EBUSY", "EACCES"])("%s on Windows is tried again", async (code) => {
    const op = failing(code, 3);
    await expect(retryWhileBusy(op, { platform: "win32" })).resolves.toBe("done");
    expect(op).toHaveBeenCalledTimes(4);
  });
  test("other errors, and other systems, fail at once", async () => {
    const missing = failing("ENOENT", 1);
    await expect(retryWhileBusy(missing, { platform: "win32" })).rejects.toThrow("ENOENT");
    const denied = failing("EPERM", 1);
    await expect(retryWhileBusy(denied, { platform: "linux" })).rejects.toThrow("EPERM");
    expect(missing).toHaveBeenCalledTimes(1);
    expect(denied).toHaveBeenCalledTimes(1);
  });
  test("a file that stays locked still fails in the end", async () => {
    await expect(retryWhileBusy(failing("EPERM", Infinity), { platform: "win32", retryForMs: 30 })).rejects.toThrow("EPERM");
  });
});

test("a file someone is reading is replaced once they let go", async () => {
  const file = path.join(dir, "a.json");
  await writeFile(file, "old");
  await writeFile(`${file}.tmp`, "new");
  const reader = await open(file, "r");
  setTimeout(() => void reader.close(), 100);
  await replaceFile(`${file}.tmp`, file);
  expect(await readFile(file, "utf8")).toBe("new");
});

test("700 parallel uploads count every chunk while searches read the stats", async () => {
  vi.stubEnv("SPARSE_STATS_PATH", path.join(dir, "sparse.json"));
  vi.resetModules();
  const { getAvgDocLength, recordChunks } = await import("../src/retrieval/sparseStats.js");
  let writing = true;
  const readers = Array.from({ length: 8 }, async () => {
    while (writing) expect(await getAvgDocLength()).toBeGreaterThan(0);
  });
  const results = await Promise.allSettled(Array.from({ length: 700 }, () => recordChunks(["three small words"])));
  writing = false;
  await Promise.all(readers);
  vi.unstubAllEnvs();
  expect(results.filter((r) => r.status === "rejected")).toEqual([]);
  expect(JSON.parse(await readFile(path.join(dir, "sparse.json"), "utf8")).totalChunks).toBe(700);
}, 60_000);
