import { describe, test, expect, beforeAll, afterAll, vi } from "vitest";
import { QdrantClient } from "@qdrant/js-client-rest";
import { answerQuestion } from "../src/rag.js";
import { isRefusal } from "../src/generation/refusal.js";
import { ingestDocument } from "../src/ingest/pipeline.js";
import { deleteByDocumentId } from "../src/retrieval/vectorStore.js";
import { deleteDocument } from "../src/documentStore.js";
import { stackUp } from "./helpers/stack.js";

// Answers go only through the hosted proxy, which needs a Google or GitHub Firebase ID
// token. Paste one (from the web app's network tab) into LOCALCORTEX_TEST_ID_TOKEN to run
// these end-to-end tests; without it they skip, like they do when the stack is down.
const TEST_ID_TOKEN = process.env.LOCALCORTEX_TEST_ID_TOKEN?.trim();
const canAnswer = stackUp && !!TEST_ID_TOKEN;
vi.mock("../src/auth.js", async (load) => ({
  ...(await load<typeof import("../src/auth.js")>()),
  currentUser: () => (TEST_ID_TOKEN ? { id: "rag-test", email: null, accessToken: TEST_ID_TOKEN } : undefined),
}));

const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";
const TEST_COLLECTION = `rag-test-${process.pid}`;

const client = new QdrantClient({ url: QDRANT_URL, checkCompatibility: false });

let documentId: string | null = null;

beforeAll(async () => {
  if (!canAnswer) return;
  await client.deleteCollection(TEST_COLLECTION).catch(() => {});
  const r = await ingestDocument("data/sample.txt", {
    strategy: "recursive",
    collection: TEST_COLLECTION,
    // This fixture's only heading is its own title (1 heading, under the auto/2-heading
    // structure threshold), so "auto" would add a redundant "Sample Text Document" prefix
    // to its single tiny chunk -- enough to dilute the "fox jumps over the lazy dog" line
    // below the follow-up threshold. This suite tests conversation memory, not header
    // behaviour (see tests/pipeline.test.ts and tests/headings.test.ts for that), so it
    // pins the pre-header baseline explicitly.
    contextHeaders: false,
  });
  // Fail loudly: with the stack up, a broken ingest is a real failure, not a reason to skip.
  if (!r.success) throw new Error(`test setup: ingest failed at stage '${r.stage}': ${r.error}`);
  documentId = r.documentId;
}, 180_000);

afterAll(async () => {
  if (!canAnswer) return;
  if (documentId) {
    await deleteByDocumentId(TEST_COLLECTION, documentId).catch(() => {});
    await deleteDocument(documentId).catch(() => {});
  }
  await client.deleteCollection(TEST_COLLECTION).catch(() => {});
});

describe("answerQuestion — end-to-end", () => {
  test.skipIf(!canAnswer)(
    "an answerable question yields an answer containing the key phrase",
    async () => {
      const { answer, citations } = await answerQuestion("What does the sample text say about a fox?", {
        collection: TEST_COLLECTION,
      });

      const lowered = answer.toLowerCase();
      // keyword-level assertion: llama3 paraphrases; "fox" is the corpus's central noun.
      expect(lowered).toContain("fox");
      // negative assertion: should NOT decline when the question is answerable.
      expect(isRefusal(answer), `expected an answer, got a refusal: ${JSON.stringify(answer)}`).toBe(false);

      // Citations: only chunks that cleared the retrieval threshold (the ones that
      // actually appeared in the prompt context) contribute their { source, page }.
      // The sample.txt fixture is the only ingested document, so the answer should be
      // grounded in citations.matiching its source filename -- never fabricated.
      expect(Array.isArray(citations)).toBe(true);
      expect(citations.length).toBeGreaterThan(0);
      const sources = citations.map((c) => c.source);
      expect(sources.some((s) => s.endsWith("sample.txt")), `expected a citation whose source ends with sample.txt; got: ${JSON.stringify(citations)}`).toBe(true);
    },
  );

  test.skipIf(!canAnswer)(
    "an absent-topic question yields an explicit admission, not fabricated content",
    async () => {
      const { answer, citations } = await answerQuestion("What is the capital of France?", {
        collection: TEST_COLLECTION,
      });

      const lowered = answer.toLowerCase();
      expect(isRefusal(answer), `expected an admission phrasing; got: ${JSON.stringify(answer)}`).toBe(true);

      // The cheap-failure case is the model just answering "Paris is the capital
      // of France" without admitting it's general knowledge. Catches that.
      expect(lowered).not.toContain("paris");

      // Citations contract: an unanswerable question that retrieved nothing above
      // threshold should produce an EMPTY citations array (never fabricated sources).
      expect(Array.isArray(citations)).toBe(true);
      expect(citations).toHaveLength(0);
    },
    120_000,
  );
});

/**
 * Absent-topic STRESS test: multiple deliberately-unanswerable questions across
 * distinct topic areas (geography, astronomy, cooking). Each must trigger an admission,
 * not a fabricated answer. This is the multi-question version of the single-case test
 * above -- it's the vitest-side counterpart of scripts/test-hallucination.ts, kept
 * shorter (3 cases) so the live-stack vitest run stays under the per-test timeout on
 * CPU-bound llama3.
 *
 * Wired through scripts/test-hallucination.ts is the full standalone runner with 10
 * cases (7 subtle + 3 obvious) for deeper manual investigation when needed.
 */
describe("answerQuestion — absent-topic stress (multiple questions)", () => {
  const ABSENT_CASES = [
    { q: "What is the capital of France?", fabricationMarker: "paris" },
    { q: "What is the distance from Earth to the Moon?", fabricationMarker: "kilometers" },
    { q: "How do I bake a chocolate cake?", fabricationMarker: "preheat" },
  ];
  for (const c of ABSENT_CASES) {
    test.skipIf(!canAnswer)(
      `absent-topic stress: "${c.q}"`,
      async () => {
        const { answer } = await answerQuestion(c.q, { collection: TEST_COLLECTION });
        const lowered = answer.toLowerCase();

        expect(
          isRefusal(answer),
          `expected admission phrasing for absent question "${c.q}"; got: ${JSON.stringify(answer)}`,
        ).toBe(true);
        expect(
          lowered,
          `expected "${c.fabricationMarker}" not in answer (would signal fabrication); got: ${JSON.stringify(answer)}`,
        ).not.toContain(c.fabricationMarker);
      },
      60_000,
    );
  }
});
/**
 * Conversation memory: a vague follow-up is answered using the earlier turn (the
 * retrieval query combines both questions, and the prompt carries the history), while
 * an off-topic follow-up must still be refused -- the previous question's relevance
 * must not leak into it (the RETRIEVE_FOLLOWUP_FLOOR gate).
 */
describe("answerQuestion — follow-ups with history", () => {
  const history = [
    { role: "user" as const, content: "What does the sample text say about a fox?" },
    { role: "assistant" as const, content: "It says the quick brown fox jumps over the lazy dog." },
  ];

  test.skipIf(!canAnswer)(
    "a vague follow-up is resolved from the earlier turn",
    async () => {
      const { answer, citations } = await answerQuestion("What does it jump over?", {
        collection: TEST_COLLECTION,
        history,
      });
      expect(isRefusal(answer), `expected an answer, got a refusal: ${JSON.stringify(answer)}`).toBe(false);
      expect(answer.toLowerCase()).toContain("dog");
      expect(citations.length).toBeGreaterThan(0);
    },
    120_000,
  );

  test.skipIf(!canAnswer)(
    "a pronoun two turns after the subject is resolved (query rewrite)",
    async () => {
      // "it" refers to the fox from turn 1; turn 2 never names it. Embedding only the
      // previous question + this one can't find it -- the rewrite has to.
      const chain = [
        ...history,
        { role: "user" as const, content: "Is it quick?" },
        { role: "assistant" as const, content: "Yes, it is described as quick and brown." },
      ];
      const { answer, citations } = await answerQuestion("What does it jump over?", {
        collection: TEST_COLLECTION,
        history: chain,
      });
      expect(isRefusal(answer), `expected an answer, got a refusal: ${JSON.stringify(answer)}`).toBe(false);
      expect(answer.toLowerCase()).toContain("dog");
      expect(citations.length).toBeGreaterThan(0);
    },
    180_000,
  );

  test.skipIf(!canAnswer)(
    "an off-topic follow-up is still refused",
    async () => {
      const { answer, citations } = await answerQuestion("What is the capital of France?", {
        collection: TEST_COLLECTION,
        history,
      });
      expect(isRefusal(answer), `expected admission phrasing; got: ${JSON.stringify(answer)}`).toBe(true);
      expect(answer.toLowerCase()).not.toContain("paris");
      expect(citations).toHaveLength(0);
    },
    120_000,
  );
});
