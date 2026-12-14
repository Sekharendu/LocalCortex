import { afterEach, beforeEach, expect, test, vi } from "vitest";
const mock = vi.hoisted(() => ({ retrieve: vi.fn(), scope: vi.fn(), local: vi.fn(), hosted: vi.fn() }));
vi.mock("../src/retrieval/retriever.js", () => ({ retrieve: mock.retrieve }));
vi.mock("../src/retrieval/documentScope.js", () => ({ resolveDocumentScope: mock.scope, scopeQuestion: (q: string) => q }));
vi.mock("../src/retrieval/localReranker.js", () => ({ rerankLocal: mock.local }));
vi.mock("../src/retrieval/reranker.js", () => ({ rerank: mock.hosted }));
import { retrieveForQuestion } from "../src/rag.js";
import { rerankConfig, contextConfig } from "../src/config.js";

const scope = { status: "resolved", documentIds: ["d"] };
const chunks = [{ text: "t", source: "d.pdf", score: 0.7, documentId: "d", chunkIndex: 0 }];
const saved = { ...rerankConfig, expand: contextConfig.expand };
beforeEach(() => {
  vi.clearAllMocks(); rerankConfig.enabled = true; rerankConfig.backend = "local"; contextConfig.expand = false;
  mock.scope.mockResolvedValue(scope); mock.retrieve.mockResolvedValue(chunks);
  mock.local.mockImplementation(async (_q, cs) => cs);
});
afterEach(() => { Object.assign(rerankConfig, { backend: saved.backend, enabled: saved.enabled }); contextConfig.expand = saved.expand; });

test("local: search top 20, blend to top 10, hosted reranker untouched", async () => {
  await retrieveForQuestion("PTO?");
  expect(mock.retrieve.mock.calls[0][1].topK).toBe(20);
  expect(mock.local).toHaveBeenCalledWith("PTO paid vacation time off?", chunks, 10, undefined);
  expect(mock.hosted).not.toHaveBeenCalled();
});
test("local: an explicit topK is kept as the final k", async () => {
  await retrieveForQuestion("PTO?", { topK: 4 });
  expect(mock.retrieve.mock.calls[0][1].topK).toBe(20);
  expect(mock.local.mock.calls[0][2]).toBe(4);
});
test("off: no reranking and the normal k", async () => {
  rerankConfig.backend = "off"; rerankConfig.enabled = false;
  await retrieveForQuestion("PTO?");
  expect(mock.retrieve.mock.calls[0][1].topK).toBe(15);
  expect(mock.local).not.toHaveBeenCalled();
});
test("no candidates: the reranker is never called (refusal path unchanged)", async () => {
  mock.retrieve.mockResolvedValue([]);
  expect((await retrieveForQuestion("capital of France?")).chunks).toEqual([]);
  expect(mock.local).not.toHaveBeenCalled();
});
