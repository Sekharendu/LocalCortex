import { expect, test } from "vitest";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { removeOldUploads } from "../src/uploads.js";

test("only uploads older than a day are removed", async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "uploads-test-"));
  try {
    const now = Date.now();
    for (const [name, hours] of [["old.pdf", 25], ["recent.pdf", 23]] as const) {
      await fs.writeFile(path.join(dir, name), "x");
      const at = new Date(now - hours * 3_600_000);
      await fs.utimes(path.join(dir, name), at, at);
    }
    expect(await removeOldUploads(dir, now)).toBe(1);
    expect(await fs.readdir(dir)).toEqual(["recent.pdf"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a missing folder is nothing to clean", async () => {
  expect(await removeOldUploads(path.join(tmpdir(), "no-such-uploads-folder"))).toBe(0);
});
