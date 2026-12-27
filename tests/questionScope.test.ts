import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ChunkPayload } from "../src/types.js";

/** Which document, and which earlier question, a message is taken to refer to. Every
 * question here is one that was wrongly answered "not in your documents". */
const mock = vi.hoisted(() => ({ retrieve: vi.fn(), headers: vi.fn(), local: vi.fn(), rewrite: vi.fn() }));
vi.mock("../src/retrieval/retriever.js", () => ({ retrieve: mock.retrieve }));
vi.mock("../src/retrieval/vectorStore.js", async (original) => ({ ...(await original<object>()), documentHeaders: mock.headers }));
vi.mock("../src/retrieval/localReranker.js", () => ({ rerankLocal: mock.local }));
vi.mock("../src/generation/rewrite.js", async (original) => ({ ...(await original<object>()), rewriteFollowUp: mock.rewrite }));
import { resolveDocumentScope, resolveFromHeaders, shouldInheritScope } from "../src/retrieval/documentScope.js";
import { answerQuestion, answerQuestionStream, retrieveForQuestion } from "../src/rag.js";
import { isRefusal } from "../src/generation/refusal.js";
import { contextConfig, rerankConfig } from "../src/config.js";
import { DocumentCatalogTooLargeError } from "../src/errors.js";

const header = (id: string, source: string, text = "plain notes about the office."): ChunkPayload => ({ documentId: id, source, text, chunkIndex: 0 });
const handbook = header("hb", "eval-corpus.docx", "# Employee Handbook (Sample)\n\n## Vacation Policy\nTwenty days.");
const lab = header("lab", "lab.txt", "Lab opening hours are nine to five.");
const hit = { text: "Twenty days.", source: "eval-corpus.docx", score: 0.7, documentId: "hb", chunkIndex: 1 };
const saved = { enabled: rerankConfig.enabled, backend: rerankConfig.backend, expand: contextConfig.expand };

beforeEach(() => {
  vi.clearAllMocks();
  rerankConfig.enabled = true; rerankConfig.backend = "local"; contextConfig.expand = false;
  mock.headers.mockResolvedValue([handbook, lab]);
  mock.retrieve.mockResolvedValue([hit]);
  mock.local.mockImplementation(async (_q, chunks) => chunks);
  mock.rewrite.mockResolvedValue(null);
});
afterEach(() => { rerankConfig.enabled = saved.enabled; rerankConfig.backend = saved.backend; contextConfig.expand = saved.expand; });

describe("guessed document names", () => {
  test.each([
    "What does the Vacation Policy say about vacation days?",
    "According to the Employee Benefits Handbook, how many vacation days do employees get?",
    "What is config.txt used for?",
  ])("an unmatched guess searches everything: %s", (question) => {
    const scope = resolveFromHeaders(question, [handbook, lab]);
    expect(scope.status).toBe("unrestricted");
    expect(scope.documentIds).toBeUndefined();
  });
  test("a quoted name that isn't there still says so", () => {
    expect(resolveFromHeaders('What does "config.txt" say?', [handbook, lab])).toMatchObject({ status: "missing", documentIds: [] });
  });
  test("a guess that matches keeps its limit when another guess doesn't", () => {
    expect(resolveFromHeaders("What does lab.txt say about config.txt?", [handbook, lab]).documentIds).toEqual(["lab"]);
  });
  test("a guess whose version conflicts still fails closed", () => {
    const v1 = header("v1", "b.pdf", "AsterLab Retention Bulletin\nVersion 1\nKept 29 days.");
    expect(resolveFromHeaders("In the AsterLab Retention Bulletin version 3, how long?", [v1])).toMatchObject({ status: "missing", documentIds: [] });
  });
  test("an unquoted file name with spaces is read from the real list", () => {
    const rows = [header("mine", "my notes.txt"), header("other", "notes.txt")];
    expect(resolveFromHeaders("What does my notes.txt say about parking?", rows).documentIds).toEqual(["mine"]);
    expect(resolveFromHeaders("What does notes.txt say about parking?", rows).documentIds).toEqual(["other"]);
  });
});

describe("the same file uploaded twice", () => {
  const copies = [handbook, { ...handbook, documentId: "hb2" }];
  test("both copies are searched", () => {
    expect(resolveFromHeaders("What does eval-corpus.docx say about vacation days?", copies)).toMatchObject({ status: "resolved", documentIds: ["hb", "hb2"] });
  });
  test("two real versions stay ambiguous", () => {
    const rows = [1, 2].map(v => header(`v${v}`, "bulletin.pdf", `AsterLab Retention Bulletin\nVersion ${v}\nKept.`));
    expect(resolveFromHeaders("What does bulletin.pdf say?", rows)).toMatchObject({ status: "ambiguous", documentIds: [] });
    expect(resolveFromHeaders("What does bulletin.pdf version 2 say?", rows).documentIds).toEqual(["v2"]);
  });
});

describe("standalone questions and follow-ups", () => {
  const history = [{ role: "user" as const, content: "Tell me about the lab. " + "x".repeat(5000) }, { role: "assistant" as const, content: "It opens at nine." }];
  test("a standalone question is searched and reranked alone", async () => {
    await retrieveForQuestion("How many vacation days do employees get?", { history });
    expect(mock.rewrite).not.toHaveBeenCalled();
    expect(mock.retrieve).toHaveBeenCalledTimes(1);
    expect(mock.retrieve.mock.calls[0]![0]).toBe("How many vacation days do employees get?");
    expect(mock.retrieve.mock.calls[0]![1].previousQuestion).toBeUndefined();
    expect(mock.local.mock.calls[0]![0]).not.toContain("lab");
  });
  test("a referring question still falls back to the previous one", async () => {
    await retrieveForQuestion("And when does it close?", { history });
    expect(mock.retrieve.mock.calls[0]![1].previousQuestion).toBe(history[0]!.content);
  });
});

describe("whether a question keeps the earlier file", () => {
  test.each([
    "What does it say about overtime?",
    "Tell me more about that",
    "And after five years?",
    "What about contractors?",
    "Is it paid, and how many days do I get?",
    "Thanks, and is it paid?",
    "What are the salary and benefits in it?",
    "How many vacation days are there, and does this file mention overtime?",
  ])("follow-up: %s", question => expect(shouldInheritScope(question)).toBe(true));

  test.each([
    "How many vacation days do employees get?",
    "How many vacation days do employees get, and is it paid?",
    "Who approves parental leave, and when do they reply?",
  ])("stands alone: %s", question => expect(shouldInheritScope(question)).toBe(false));
});

describe("a file inherited from an earlier question", () => {
  const history = [{ role: "user" as const, content: "What does lab.txt say about opening hours?" }];
  const question = "How many vacation days do employees get, and is it paid?";
  test("is a preference: nothing in it, so the whole Space is searched", async () => {
    mock.retrieve.mockImplementation(async (_q, o) => (o.documentScope.documentIds ? [] : [hit]));
    const result = await retrieveForQuestion(question, { history });
    expect(result.chunks).toEqual([hit]);
    expect(mock.retrieve.mock.calls.at(-1)![1].documentScope.status).toBe("unrestricted");
  });
  test("is kept when it has the answer", async () => {
    await retrieveForQuestion("And when does it close?", { history });
    expect(mock.retrieve).toHaveBeenCalledTimes(1);
    expect(mock.retrieve.mock.calls[0]![1].documentScope.documentIds).toEqual(["lab"]);
  });
  test("a file named in this very question is never widened", async () => {
    mock.retrieve.mockResolvedValue([]);
    expect((await retrieveForQuestion("How many vacation days are in lab.txt?", { history })).chunks).toEqual([]);
    for (const [, options] of mock.retrieve.mock.calls) expect(options.documentScope.documentIds).toEqual(["lab"]);
  });
});

describe("a named file with nothing above the relevance gate", () => {
  const labHit = { ...hit, source: "lab.txt", documentId: "lab", score: 0.4 };
  const belowGate = async (_q: string, o: { scoreThreshold?: number }) => (o.scoreThreshold === 0 ? [labHit] : []);
  const titled = header("hb", "book.docx", "Employee Handbook\n\nTwenty days.");
  test.each([
    "What does lab.txt say?",
    'What does "lab.txt" say?',
  ])("named by its file name, its own best chunks are read: %s", async (question) => {
    mock.retrieve.mockImplementation(belowGate);
    expect((await retrieveForQuestion(question)).chunks).toEqual([labHit]);
    expect(mock.retrieve.mock.calls.at(-1)![1]).toMatchObject({ scoreThreshold: 0, documentScope: { documentIds: ["lab"] } });
  });
  test("so are those of a quoted title", async () => {
    mock.headers.mockResolvedValue([titled, lab]);
    mock.retrieve.mockImplementation(belowGate);
    await retrieveForQuestion('What does the document "Employee Handbook" say?');
    expect(mock.retrieve.mock.calls.at(-1)![1]).toMatchObject({ scoreThreshold: 0, documentScope: { documentIds: ["hb"] } });
  });
  test("a looser match searches everything, gate included", async () => {
    mock.headers.mockResolvedValue([titled, lab]);
    mock.retrieve.mockResolvedValue([]);
    await retrieveForQuestion("What does the Employee Handbook say about parking?");
    expect(mock.retrieve).toHaveBeenCalledTimes(2);
    expect(mock.retrieve.mock.calls[1]![1].documentScope.documentIds).toBeUndefined();
    expect(mock.retrieve.mock.calls[1]![1].scoreThreshold).toBeUndefined();
  });
  test("a loose name with a version never reads another version", async () => {
    mock.headers.mockResolvedValue([header("v1", "b.pdf", "AsterLab Retention Bulletin\nVersion 1\nKept 29 days.")]);
    mock.retrieve.mockResolvedValue([]);
    await retrieveForQuestion("In the AsterLab Retention Bulletin version 1, how long?");
    expect(mock.retrieve).toHaveBeenCalledTimes(1);
  });
  test("a caller's own threshold is kept", async () => {
    mock.retrieve.mockResolvedValue([]);
    await retrieveForQuestion("What does lab.txt say?", { scoreThreshold: 0.7 });
    expect(mock.retrieve).toHaveBeenCalledTimes(1);
  });
});

describe("a named file that isn't there", () => {
  test("everything is searched, and only an empty search says so", async () => {
    expect((await retrieveForQuestion("How many vacation days are in missing.pdf?")).chunks).toEqual([hit]);
    mock.retrieve.mockResolvedValue([]);
    const { answer, citations } = await answerQuestion("What does missing.pdf say?");
    expect(answer).toContain('a file called "missing.pdf"');
    expect(citations).toEqual([]);
    expect(isRefusal(answer)).toBe(true);
  });
  test("the streamed answer says the same", async () => {
    mock.retrieve.mockResolvedValue([]);
    let text = "";
    for await (const t of (await answerQuestionStream('What does "missing.pdf" say?')).tokens) text += t;
    expect(text).toContain('a file called "missing.pdf"');
    expect(mock.retrieve).not.toHaveBeenCalled();
  });
  test("a quoted title that matches nothing searches everything", () => {
    expect(resolveFromHeaders('What does the document "Vacation Policy" say?', [handbook, lab])).toEqual({ status: "unrestricted", references: [] });
  });
});

test("a Space over the catalog ceiling is searched whole, with a warning", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  mock.headers.mockRejectedValue(new DocumentCatalogTooLargeError(50_000));
  expect((await resolveDocumentScope("What does lab.txt say?", "rag")).status).toBe("unrestricted");
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
