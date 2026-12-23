import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ingestDocument } from "../src/ingest/pipeline.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "unreadable-"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

async function ingest(name: string, content: string) {
  const file = path.join(dir, name);
  await writeFile(file, content);
  return ingestDocument(file, { originalName: name, collection: "never-written" });
}

describe("files with nothing to index", () => {
  test.each([["empty.txt", ""], ["blank.md", " \n\n\t \n"]])("%s fails with a message about the file", async (name, content) => {
    const result = await ingest(name, content);
    expect(result).toMatchObject({ success: false, noText: true, error: expect.stringContaining("No readable text") });
  });

  test.each(["broken.pdf", "broken.docx"])("%s fails without showing where it was stored", async (name) => {
    const result = await ingest(name, "not really this kind of file");
    expect(result).toMatchObject({ success: false, stage: "load" });
    if (!result.success) expect(result.error).not.toContain(path.basename(dir));
  });
});
