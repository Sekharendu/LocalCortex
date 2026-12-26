import { beforeEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({ scroll: vi.fn() }));
vi.mock("@qdrant/js-client-rest", () => ({ QdrantClient: class { scroll = mocks.scroll; } }));
import { documentHeaders, MAX_CATALOG_DOCUMENTS } from "../src/retrieval/vectorStore.js";
import { DocumentCatalogTooLargeError } from "../src/errors.js";
import { planSummary } from "../src/summarise.js";

/** A collection of `total` documents, served in pages of whatever size is asked for. */
function collection(total: number, text = "Title\nbody") {
  mocks.scroll.mockImplementation(async (_c: string, o: { limit: number; offset?: number }) => {
    const from = o.offset ?? 0;
    const to = Math.min(total, from + o.limit);
    return {
      points: Array.from({ length: to - from }, (_, i) => ({ payload: { documentId: `d${from + i}`, source: `f${from + i}.txt`, text, chunkIndex: 0 } })),
      next_page_offset: to < total ? to : null,
    };
  });
}
beforeEach(() => vi.clearAllMocks());

test("a Space with more than 4,096 documents can be listed", async () => {
  collection(5000);
  expect(await documentHeaders("rag")).toHaveLength(5000);
});
test("long headers are shortened, not refused", async () => {
  collection(1, "Title\n" + "x".repeat(100_000));
  const [header] = await documentHeaders("rag");
  expect(header!.text.length).toBeLessThanOrEqual(4000);
  expect(header!.text.startsWith("Title\n")).toBe(true);
});
test("above the ceiling: a distinct error, and summarise explains itself", async () => {
  collection(MAX_CATALOG_DOCUMENTS + 1);
  await expect(documentHeaders("rag")).rejects.toBeInstanceOf(DocumentCatalogTooLargeError);
  const plan = await planSummary("Summarise f1.txt", [], { collection: "rag" });
  expect(plan).toMatchObject({ kind: "message", text: expect.stringContaining("too many documents") });
});
