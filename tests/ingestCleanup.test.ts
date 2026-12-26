import { afterEach, beforeEach, expect, test, vi } from "vitest";

const upsertChunks = vi.fn();
const deleteByDocumentId = vi.fn();
const addDocument = vi.fn();
const deleteDocument = vi.fn();
const recordChunks = vi.fn();

vi.mock("../src/retrieval/vectorStore.js", () => ({ ensureCollection: vi.fn(async () => {}), upsertChunks, deleteByDocumentId }));
vi.mock("../src/retrieval/embedder.js", () => ({ embedBatch: vi.fn(async (texts: string[]) => texts.map(() => [0])) }));
vi.mock("../src/retrieval/sparseStats.js", () => ({ getAvgDocLength: vi.fn(async () => 1), recordChunks }));
vi.mock("../src/documentStore.js", () => ({ addDocument, deleteDocument }));

const { ingestDocument } = await import("../src/ingest/pipeline.js");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const f of [upsertChunks, deleteByDocumentId, addDocument, deleteDocument, recordChunks]) f.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ingest = () => ingestDocument("data/sample.txt", { collection: "c" });

test("a successful ingest cleans nothing", async () => {
  expect((await ingest()).success).toBe(true);
  expect(deleteByDocumentId).not.toHaveBeenCalled();
});

test("a failed upsert removes the chunks that were stored", async () => {
  upsertChunks.mockRejectedValue(new Error("qdrant down"));
  const result = await ingest();
  expect(result).toMatchObject({ success: false, stage: "upsert", error: "qdrant down" });
  expect(deleteByDocumentId).toHaveBeenCalledWith("c", result.documentId);
});

test("a failed record removes the chunks and the record", async () => {
  recordChunks.mockRejectedValue(new Error("disk full"));
  const result = await ingest();
  expect(result).toMatchObject({ success: false, stage: "persist" });
  expect(deleteByDocumentId).toHaveBeenCalledWith("c", result.documentId);
  expect(deleteDocument).toHaveBeenCalledWith(result.documentId);
});

test("cleanup is retried until the store is back", async () => {
  upsertChunks.mockRejectedValue(new Error("qdrant down"));
  deleteByDocumentId.mockRejectedValueOnce(new Error("down")).mockRejectedValueOnce(new Error("down"));
  await ingest();
  expect(deleteByDocumentId).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(deleteByDocumentId).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(deleteByDocumentId).toHaveBeenCalledTimes(3);
});

test("cleanup gives up in the end and logs the document id", async () => {
  upsertChunks.mockRejectedValue(new Error("qdrant down"));
  deleteByDocumentId.mockRejectedValue(new Error("down"));
  const { documentId } = await ingest();
  await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain(documentId);
});
