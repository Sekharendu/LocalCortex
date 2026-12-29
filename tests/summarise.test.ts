import { describe, test, expect } from "vitest";
import {
  detectSummaryIntent,
  matchDocuments,
  toAvailableDocuments,
  resolveClarificationReply,
  decideSummary,
  listedCandidates,
  clarificationMessage,
  groupChunks,
  planCalls,
  NO_DOCUMENTS_MESSAGE,
  WHICH_ONE_LINE,
  type AvailableDocument,
} from "../src/summarise.js";

const docs: AvailableDocument[] = toAvailableDocuments([
  { documentId: "p", source: "Pfizer_2023_10K.pdf", text: "UNITED STATES SECURITIES AND EXCHANGE COMMISSION\nForm 10-K" },
  { documentId: "h", source: "eval-corpus.txt", text: "# Employee Handbook (Sample)\n\n## Vacation Policy\n..." },
  { documentId: "s", source: "sample.txt", text: "# Sample Text Document\n\nThis is a plain-text fixture." },
  { documentId: "r", source: "resume.pdf", text: "Sekharendu Dey\nSoftware engineer" },
  { documentId: "sec", source: "it-security-policy.txt", text: "# IT Security Policy\n..." },
  { documentId: "eh", source: "employee-handbook.txt", text: "# Acme Employee Handbook\n..." },
  { documentId: "d1", source: "eval-corpus.docx", text: "Employee Handbook (Sample)\n..." },
]);
const byId = (id: string) => docs.find((d) => d.documentId === id)!;

describe("detectSummaryIntent", () => {
  test.each([
    "summarise the Pfizer report",
    "Summarize resume.pdf",
    "Can you summarise the handbook?",
    "please summarize the security policy in 3 bullet points",
    "give me an overview of the handbook",
    "Give me a short summary of the Pfizer 10-K",
    "I need a summary of the handbook",
    "Can I get a quick overview of sample.txt?",
    "tl;dr resume.pdf",
    "TLDR the handbook",
    "summary of the handbook",
    "Overview: Pfizer_2023_10K.pdf",
    "What's the summary of the security policy?",
    "sum up the employee handbook",
    "summarise",
  ])("strong: %s", (q) => expect(detectSummaryIntent(q)).toBe("strong"));

  test.each(["what is resume.pdf about?", "What's the Pfizer report about", "what does the handbook cover?"])(
    "weak: %s",
    (q) => expect(detectSummaryIntent(q)).toBe("weak"),
  );

  test.each([
    "what does the handbook say about vacation?",
    "How many vacation days do I get per year?",
    "What is the vacation policy about remote work?",
    "How do I write a summary report for my manager?",
    "Does the handbook give an overview of benefits?",
    "Is there a summary section in the Pfizer report?",
    "What are the key points of the security policy?",
    "Summarise what the handbook says about vacation",
    "Give me a summary of the handbook's rules about remote work",
    "Tell me about Sekharendu Dey",
    "What is the capital of France?",
    "Who wrote the summary?",
    "What was Pfizer's revenue in 2023?",
  ])("not a summary: %s", (q) => expect(detectSummaryIntent(q)).toBeNull());
});

describe("matchDocuments", () => {
  test("single clear matches", () => {
    expect(matchDocuments("summarise the Pfizer report", docs)).toMatchObject({ status: "resolved", doc: byId("p") });
    expect(matchDocuments("summarise PFIZER", docs)).toMatchObject({ status: "resolved", doc: byId("p") });
    expect(matchDocuments("what is resume.pdf about?", docs)).toMatchObject({ status: "resolved", doc: byId("r") });
    expect(matchDocuments("summarise the security policy", docs)).toMatchObject({ status: "resolved", doc: byId("sec") });
    // name match beats a title-only match ("Employee Handbook (Sample)")
    expect(matchDocuments("summarise the sample", docs)).toMatchObject({ status: "resolved", doc: byId("s") });
    expect(matchDocuments("summarise the employee handbook", docs)).toMatchObject({ status: "resolved", doc: byId("eh") });
    // the extension word breaks a tie between two copies of the same file
    expect(matchDocuments("summarise the eval corpus docx", docs)).toMatchObject({ status: "resolved", doc: byId("d1") });
  });
  test("ambiguous", () => {
    const m = matchDocuments("summarise the eval corpus", docs);
    expect(m.status).toBe("ambiguous");
    if (m.status === "ambiguous") expect(m.candidates.map((d) => d.documentId).sort()).toEqual(["d1", "h"]);
    // Two files titled "Employee Handbook", neither named so.
    expect(matchDocuments("summarise the handbook", docs.filter((d) => d.documentId !== "eh")).status).toBe("ambiguous");
  });
  test("a file named after the word wins over files only titled so", () => {
    for (const q of ["summarise the handbook", "Summarise what the handbook says"]) {
      expect(matchDocuments(q, docs)).toMatchObject({ status: "resolved", doc: { documentId: "eh" } });
    }
  });
  test("none and partial", () => {
    expect(matchDocuments("summarise the Moderna filing", docs).status).toBe("none");
    expect(matchDocuments("summarise it", docs)).toMatchObject({ status: "none", terms: { specific: [] } });
    const m = matchDocuments("summarise the vacation policy", docs);
    expect(m.status).toBe("partial");
    if (m.status === "partial") expect(m.candidates[0]!.documentId).toBe("sec");
  });
  test("format words are not document words", () => {
    expect(matchDocuments("summarise resume in 3 bullet points", docs)).toMatchObject({ status: "resolved", doc: byId("r") });
  });
});

describe("toAvailableDocuments", () => {
  test("titles, sort order and duplicate names", () => {
    const list = toAvailableDocuments([
      { documentId: "b", source: "dir/B.docx", text: "Long first line that is clearly prose and not a title at all, it goes on and on for a while longer than a hundred chars" },
      { documentId: "a", source: "A.pdf", text: "x", section: "Annual Report › Intro" },
      { documentId: "a2", source: "A.pdf", text: "y" },
    ]);
    expect(list.map((d) => d.name)).toEqual(["A.pdf", "A.pdf (copy 2)", "B.docx"]);
    expect(list[0]!.title).toBe("Annual Report");
    expect(list[2]!.title.split(" ").length).toBe(8);
  });
});

describe("clarification reply", () => {
  const listed = ["eval-corpus.docx", "eval-corpus.txt", "sample.txt"];
  const history = [
    { role: "user" as const, content: "summarise the sample stuff" },
    { role: "assistant" as const, content: clarificationMessage(listed.map((n) => docs.find((d) => d.name === n)!)) },
  ];
  test("the clarification lists numbered names and is recognised", () => {
    expect(history[1]!.content).toContain(WHICH_ONE_LINE);
    expect(history[1]!.content).toContain("2. eval-corpus.txt");
    expect(listedCandidates(history)).toEqual(listed);
    expect(listedCandidates([...history, { role: "user", content: "x" }])).toBeNull();
    expect(listedCandidates([{ role: "assistant", content: "Fifteen days." }])).toBeNull();
  });
  test.each([
    ["the second one", "h"],
    ["2", "h"],
    ["#3", "s"],
    ["number 1", "d1"],
    ["first", "d1"],
    ["the last one", "s"],
    ["one", "d1"],
    ["sample.txt", "s"],
    ["the sample one", "s"],
    ["the word one", "d1"],
    ["Pfizer", "p"], // not listed, but a clear name among all documents
    ["summarise resume.pdf instead", "r"],
  ])("%s -> %s", (reply, id) => {
    const r = resolveClarificationReply(reply, listed, docs);
    expect(r).toMatchObject({ status: "resolved", doc: byId(id) });
  });
  test("ambiguous and non-replies", () => {
    expect(resolveClarificationReply("the eval corpus", listed, docs).status).toBe("ambiguous");
    expect(resolveClarificationReply("the txt", listed, docs).status).toBe("ambiguous");
    expect(resolveClarificationReply("How many vacation days do I get?", listed, docs).status).toBe("none");
    expect(resolveClarificationReply("7", listed, docs).status).toBe("none");
  });
  test("decideSummary uses the reply, and falls back to normal answering", () => {
    expect(decideSummary("the second one", history, docs)).toEqual({ kind: "summary", doc: byId("h") });
    expect(decideSummary("How many vacation days do I get?", history, docs)).toBeNull();
  });
});

describe("decideSummary", () => {
  test.each(["Give me a recap of how many vacation days I get", "Summarise when the office is closed", "Give me a summary of whether parking is paid"])(
    "a question inside a summary request is answered, not matched to a file: %s", (q) => {
      expect(decideSummary(q, [], docs)).toBeNull();
      expect(decideSummary(q, [], [])).toBeNull();
    });
  test("the same file uploaded twice: the newest copy, without asking", () => {
    const copies = toAvailableDocuments([
      { documentId: "old", source: "eval-corpus.docx", text: "Employee Handbook" },
      { documentId: "new", source: "eval-corpus.docx", text: "Employee Handbook" },
    ]).map((d) => ({ ...d, ingestedAt: d.documentId === "new" ? "2026-12-02T00:00:00Z" : "2026-12-01T00:00:00Z" }));
    expect(decideSummary("Summarise eval-corpus.docx", [], copies)).toMatchObject({ kind: "summary", doc: { documentId: "new", name: "eval-corpus.docx" } });
    expect(decideSummary("Summarise the employee handbook", [], copies)).toMatchObject({ kind: "summary", doc: { documentId: "new" } });
  });
  test("clear match, ambiguous, no match, no documents", () => {
    expect(decideSummary("summarise the Pfizer report", [], docs)).toEqual({ kind: "summary", doc: byId("p") });
    const amb = decideSummary("summarise the eval corpus", [], docs);
    expect(amb?.kind).toBe("message");
    if (amb?.kind === "message") expect(amb.text).toMatch(/1\. .*handbook|eval-corpus/);
    const none = decideSummary("summarise the Moderna report", [], docs);
    expect(none?.kind).toBe("message");
    if (none?.kind === "message") {
      expect(none.text).toContain('couldn\'t find a document called "moderna report"');
      expect(none.text.match(/^\d+\. /gm)).toHaveLength(docs.length);
    }
    expect(decideSummary("summarise the handbook", [], [])).toEqual({ kind: "message", text: NO_DOCUMENTS_MESSAGE });
    expect(decideSummary("How many vacation days?", [], docs)).toBeNull();
  });
  test.each(["Summarise the vacation rules", "Give me a summary of the parking rules", "summarise the vacation policy"])(
    "a topic that names no document is an ordinary question: %s", (q) => {
      expect(decideSummary(q, [], docs)).toBeNull();
    });
  test.each(['Summarise "Vacation Rules"', "Summarise vacation-rules.pdf", "Summarise the vacation rules document"])(
    "a missing document is still reported: %s", (q) => {
      expect(decideSummary(q, [], docs)).toMatchObject({ kind: "message", text: expect.stringContaining("couldn't find a document called") });
    });
  test.each(["Summarise this Space", "Summarise everything", "Give me a summary of all my documents", "Summarise all the files in this Space in 5 bullet points", "summarise every document please"])(
    "a request for everything lists the documents: %s", (q) => {
      const plan = decideSummary(q, [], docs);
      expect(plan).toMatchObject({ kind: "message", text: expect.stringContaining("one document at a time") });
      expect(listedCandidates([{ role: "user", content: q }, { role: "assistant", content: (plan as { text: string }).text }])).toHaveLength(docs.length);
      expect(decideSummary(q, [], [byId("r")])).toEqual({ kind: "summary", doc: byId("r") });
    });
  test("weak intent only when a document is named", () => {
    expect(decideSummary("what is resume.pdf about?", [], docs)).toEqual({ kind: "summary", doc: byId("r") });
    expect(decideSummary("what is the vacation policy about?", [], docs)).toBeNull();
    expect(decideSummary("what is this about?", [], docs)).toBeNull();
    expect(decideSummary("what is resume.pdf about?", [], [])).toBeNull();
  });
  test("no target: one document is summarised, several are listed (capped at 10)", () => {
    expect(decideSummary("summarise it", [], [byId("r")])).toEqual({ kind: "summary", doc: byId("r") });
    const many = toAvailableDocuments(Array.from({ length: 14 }, (_, i) => ({ documentId: `x${i}`, source: `doc${String(i).padStart(2, "0")}.txt`, text: "t" })));
    const plan = decideSummary("summarise", [], many);
    expect(plan?.kind).toBe("message");
    if (plan?.kind === "message") {
      expect(plan.text.match(/^\d+\. /gm)).toHaveLength(10);
      expect(plan.text).toContain("4 more");
    }
  });
});

describe("splitting long documents", () => {
  const count = (t: string) => t.split(/\s+/).filter(Boolean).length; // 1 token per word
  const chunk = (i: number, page?: number) => ({ text: `w${i} `.repeat(10).trim(), ...(page ? { page } : {}) });

  test("groups are consecutive, in reading order, and fit the budget", () => {
    const chunks = Array.from({ length: 10 }, (_, i) => chunk(i, Math.floor(i / 3) + 1));
    const groups = groupChunks(chunks, 35, count);
    expect(groups.map((g) => g.indices)).toEqual([[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]]);
    expect(groups.flatMap((g) => g.indices)).toEqual([...Array(10).keys()]);
    for (const g of groups) expect(count(g.text)).toBeLessThanOrEqual(35);
    expect(groups[1]).toMatchObject({ firstPage: 2, lastPage: 2 });
    expect(groups[0]!.text.startsWith("w0")).toBe(true);
  });
  test("a chunk over budget forms its own group", () => {
    const groups = groupChunks([chunk(0), { text: "big ".repeat(50) }, chunk(2)], 20, count);
    expect(groups.map((g) => g.indices)).toEqual([[0], [1], [2]]);
  });
  test("short document: one whole call", () => {
    const plan = planCalls("a.txt", [chunk(0), chunk(1)], "summarise a.txt", 12, count, 5000);
    expect(plan).toMatchObject({ mode: "whole", used: 1 });
    expect(plan.coverageNote).toBeUndefined();
  });
  test("long document: two stages; capped at maxCalls with a coverage note", () => {
    const chunks = Array.from({ length: 800 }, (_, i) => ({ text: `w${i} `.repeat(100).trim(), page: i + 1 }));
    const plan = planCalls("big.pdf", chunks, "summarise big.pdf", 12, count, 5000);
    expect(plan.mode).toBe("two-stage");
    expect(plan.groups.length).toBeGreaterThan(11);
    expect(plan.used).toBe(11); // 11 partial calls + 1 combine = 12
    expect(plan.coverageNote).toMatch(/too long to summarise in full.*first \d+% of it \(up to page \d+\)/);
    const small = planCalls("mid.pdf", chunks.slice(0, 60), "summarise mid.pdf", 12, count, 5000);
    expect(small.mode).toBe("two-stage");
    expect(small.used).toBe(small.groups.length);
    expect(small.coverageNote).toBeUndefined();
  });
});

describe("a Space with many documents that share a title", () => {
  const space = toAvailableDocuments([
    ...Array.from({ length: 12 }, (_, i) => ({ documentId: `c${i + 1}`, source: `chapter${String(i + 1).padStart(2, "0")}.md`, text: "# Handbook\nText" })),
    { documentId: "h", source: "handbook.txt", text: "Welcome to the company." },
  ]);
  const asked = (question: string, docs = space) => {
    const plan = decideSummary(question, [], docs);
    return plan?.kind === "message" ? plan.text : "";
  };
  const history = [{ role: "assistant" as const, content: asked("Summarise this space") }];

  test.each(["handbook.txt", "Summarise handbook.txt", "HANDBOOK.TXT please", "handbook"])("replying %s picks the file the list left out", (reply) => {
    expect(history[0]!.content).not.toContain("handbook.txt");
    expect(decideSummary(reply, history, space)).toMatchObject({ kind: "summary", doc: { documentId: "h" } });
  });
  test("a listed name and an unlisted chapter are picked too", () => {
    expect(decideSummary("chapter02.md", history, space)).toMatchObject({ doc: { documentId: "c2" } });
    expect(decideSummary("chapter12.md", history, space)).toMatchObject({ doc: { documentId: "c12" } });
  });
  test("the longest name wins over a shorter one inside it", () => {
    const docs = toAvailableDocuments([{ documentId: "n", source: "notes.txt", text: "a" }, { documentId: "m", source: "my notes.txt", text: "b" }]);
    const list = [{ role: "assistant" as const, content: asked("Summarise this space", docs) }];
    for (const past of [[], list]) {
      expect(decideSummary("Summarise my notes.txt", past, docs)).toMatchObject({ doc: { documentId: "m" } });
      expect(decideSummary("Summarise notes.txt", past, docs)).toMatchObject({ doc: { documentId: "n" } });
    }
  });
  test("a listed copy can be picked by its shown name", () => {
    const docs = toAvailableDocuments([{ documentId: "1", source: "a.md", text: "x" }, { documentId: "2", source: "a.md", text: "x" }]);
    const list = [{ role: "assistant" as const, content: asked("Summarise this space", docs) }];
    expect(decideSummary("a.md (copy 2)", list, docs)).toMatchObject({ doc: { documentId: "2" } });
    expect(decideSummary("a.md", list, docs)).toMatchObject({ doc: { documentId: "1" } });
  });

  test.each([
    "Summarise the uploaded files",
    "Summarise my uploads",
    "Give me a summary of all the documents I uploaded",
    "Summarise the files I've uploaded so far",
    "Summarise everything I uploaded",
    "Summarise everything in here",
    "Summarise all the files in here please",
    "Summarise all uploaded documents in this space, please",
    "Summarise my uploaded files in 3 bullet points",
  ])("%s means every document", (question) => {
    expect(asked(question)).toBe(asked("Summarise this space"));
    expect(decideSummary(question, [], [space[0]!])).toMatchObject({ kind: "summary" });
  });
  test.each(["Summarise the rules for uploaded files", "Summarise the upload limits"])("%s stays an ordinary question", (question) => {
    expect(decideSummary(question, [], space)).toBeNull();
  });
});
