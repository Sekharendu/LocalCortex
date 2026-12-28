import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Nothing here should get as far as being stored; if it does, it must not reach a real store.
const ensureCollection = vi.fn();
const upsertChunks = vi.fn();
vi.mock("../src/retrieval/vectorStore.js", () => ({ ensureCollection, upsertChunks, deleteByDocumentId: vi.fn() }));

const { ingestDocument } = await import("../src/ingest/pipeline.js");

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "unreadable-"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(async () => {
  expect(ensureCollection).not.toHaveBeenCalled();
  expect(upsertChunks).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

async function ingest(name: string, content: string) {
  const file = path.join(dir, name);
  await writeFile(file, content);
  return ingestDocument(file, { originalName: name, collection: "never-written" });
}

describe("files with nothing to index", () => {
  test.each([["empty.txt", ""], ["blank.md", " \n\n\t \n"], ["marks.md", "#\n\n##\n\n---\n"]])(
    "%s fails with a message about the file, without scanning advice",
    async (name, content) => {
      const result = await ingest(name, content);
      expect(result).toMatchObject({ success: false, badFile: true, error: expect.stringContaining("no text") });
      if (!result.success) expect(result.error).not.toContain("OCR");
    },
  );

  test.each(["broken.pdf", "broken.docx"])("%s fails without showing where it was stored", async (name) => {
    const result = await ingest(name, "not really this kind of file");
    expect(result).toMatchObject({ success: false, stage: "load", badFile: true });
    if (!result.success) expect(result.error).not.toContain(path.basename(dir));
  });
});
