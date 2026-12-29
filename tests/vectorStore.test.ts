import { describe, test, expect, beforeAll, afterAll, vi } from "vitest";
import { QdrantClient } from "@qdrant/js-client-rest";
import {
  ensureCollection,
  upsertChunks,
  searchSimilar,
  hybridSearch,
  deleteByDocumentId,
  countByDocumentId,
  documentIdCounts,
  type ChunkPoint,
} from "../src/retrieval/vectorStore.js";
import { sparseVectorFor } from "../src/retrieval/sparse.js";
import { qdrantUp } from "./helpers/stack.js";
import { randomUUID } from "node:crypto";

const QDRANT_URL = process.env.QDRANT_URL!;
const TEST_COLLECTION = `test-vectorstore-${process.pid}`;
const DIM = Number(process.env.OLLAMA_EMBED_DIM ?? 768);
const EMPTY_SPARSE = { indices: [], values: [] };
// Qdrant point IDs must be unsigned integers or UUIDs; readable labels are rejected.
const ID = { a: randomUUID(), b: randomUUID(), c: randomUUID(), doomed: [randomUUID(), randomUUID(), randomUUID()], hybrid: randomUUID() };

const client = new QdrantClient({ url: QDRANT_URL, checkCompatibility: false });

beforeAll(async () => {
  if (!qdrantUp) return;
  await client.deleteCollection(TEST_COLLECTION).catch(() => {});
  await ensureCollection(TEST_COLLECTION);
}, 30_000);

afterAll(async () => {
  if (!qdrantUp) return;
  await client.deleteCollection(TEST_COLLECTION).catch(() => {});
});

test.skipIf(!qdrantUp)("uploads that arrive together can all create the collection", async () => {
  const fresh = `${TEST_COLLECTION}-parallel`;
  // A second copy of the module stands in for a second API process.
  vi.resetModules();
  const other = await import("../src/retrieval/vectorStore.js");
  try {
    for (let round = 0; round < 3; round++) {
      await client.deleteCollection(fresh).catch(() => {});
      await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? other.ensureCollection(fresh) : ensureCollection(fresh))));
      const info = await client.getCollection(fresh);
      expect(info.payload_schema).toHaveProperty("spaceId");
    }
  } finally {
    await client.deleteCollection(fresh).catch(() => {});
  }
}, 60_000);

// Build a sparse unit-ish dense vector at the given axis (axis < DIM). All other entries 0.
function vecAt(axis: number): number[] {
  const v = new Array<number>(DIM).fill(0);
  v[axis] = 1;
  return v;
}

// Cosine sim of v1, v2. With our dense unit vectors this is exact.
function cosine(v1: number[], v2: number[]): number {
  let dot = 0, n1 = 0, n2 = 0;
  for (let i = 0; i < v1.length; i++) { dot += v1[i] * v2[i]; n1 += v1[i] * v1[i]; n2 += v2[i] * v2[i]; }
  return dot / (Math.sqrt(n1) * Math.sqrt(n2));
}

describe("vectorStore", () => {
  test.skipIf(!qdrantUp)("upsert + search retrieves the close-by chunk above threshold", async () => {
    const vA = vecAt(0);
    const vB = vecAt(1);
    const vC = (() => { const v = new Array<number>(DIM).fill(0); v[0] = 0.7; v[1] = 0.7; return v; })();
    const chunks: ChunkPoint[] = [
      { id: ID.a, denseVector: vA, sparseVector: EMPTY_SPARSE, payload: { text: "alpha", source: "t.pdf", page: 1, chunkIndex: 0, documentId: "doc1" } },
      { id: ID.b, denseVector: vB, sparseVector: EMPTY_SPARSE, payload: { text: "beta",  source: "t.pdf", page: 1, chunkIndex: 1, documentId: "doc1" } },
      { id: ID.c, denseVector: vC, sparseVector: EMPTY_SPARSE, payload: { text: "gamma", source: "t.pdf", page: 2, chunkIndex: 2, documentId: "doc1" } },
    ];
    await upsertChunks(TEST_COLLECTION, chunks);

    const q = vecAt(0); // identical to vector A
    const hits = await searchSimilar(TEST_COLLECTION, q, { limit: 5, scoreThreshold: 0.9 });

    expect(hits.length).toBeGreaterThanOrEqual(1);
    const top = hits[0];
    expect(top.id).toBe(ID.a);
    expect(top.score).toBeGreaterThanOrEqual(0.99);
    expect(top.payload?.text).toBe("alpha");
    expect(top.payload?.source).toBe("t.pdf");
    expect(top.payload?.page).toBe(1);
    expect(top.payload?.chunkIndex).toBe(0);
  });

  test.skipIf(!qdrantUp)("a collection that doesn't exist yet has no documents", async () => {
    expect((await documentIdCounts(`missing-${randomUUID()}`)).size).toBe(0);
  });

  test.skipIf(!qdrantUp)("documentId filter restricts search to one document", async () => {
    // Same-document expansion in retrieve() relies on this.
    const other = randomUUID();
    await upsertChunks(TEST_COLLECTION, [
      { id: other, denseVector: vecAt(0), sparseVector: EMPTY_SPARSE, payload: { text: "other doc", source: "o.pdf", chunkIndex: 0, documentId: "doc2" } },
    ]);
    const all = await searchSimilar(TEST_COLLECTION, vecAt(0), { limit: 10, scoreThreshold: 0 });
    expect(all.some((h) => h.payload?.documentId === "doc2")).toBe(true);

    const onlyDoc1 = await searchSimilar(TEST_COLLECTION, vecAt(0), { limit: 10, scoreThreshold: 0, documentId: "doc1" });
    expect(onlyDoc1.length).toBeGreaterThan(0);
    expect(onlyDoc1.every((h) => h.payload?.documentId === "doc1")).toBe(true);

    await deleteByDocumentId(TEST_COLLECTION, "doc2");
  });

  test.skipIf(!qdrantUp)("search with unrelated vector + high threshold returns zero results", async () => {
    // Already-upserted chunks have nonzero components only on axes 0 and 1.
    // Anti-vector flips all axes so cosine similarity is <= 0 against all of them.
    const anti = new Array<number>(DIM).fill(0);
    anti[0] = -1;
    anti[1] = -1;
    for (let i = 2; i < DIM; i++) anti[i] = 1;
    // Sanity check: cosine between anti and any of vA/vB/vC is <= 0
    const vA = vecAt(0); const vB = vecAt(1);
    const vC = (() => { const v = new Array<number>(DIM).fill(0); v[0] = 0.7; v[1] = 0.7; return v; })();
    expect(cosine(anti, vA)).toBeLessThanOrEqual(0);
    expect(cosine(anti, vB)).toBeLessThanOrEqual(0);
    expect(cosine(anti, vC)).toBeLessThanOrEqual(0);

    const hits = await searchSimilar(TEST_COLLECTION, anti, { limit: 5, scoreThreshold: 0.9 });
    expect(hits).toHaveLength(0);
  });

  test.skipIf(!qdrantUp)("deleteByDocumentId removes all chunks for that document", async () => {
    // Upsert a separate doomed document.
    const doomed: ChunkPoint[] = [
      { id: ID.doomed[0], denseVector: vecAt(50), sparseVector: EMPTY_SPARSE, payload: { text: "doomed one",  source: "d.pdf", page: 1, chunkIndex: 0, documentId: "doomed" } },
      { id: ID.doomed[1], denseVector: vecAt(51), sparseVector: EMPTY_SPARSE, payload: { text: "doomed two",  source: "d.pdf", page: 2, chunkIndex: 1, documentId: "doomed" } },
      { id: ID.doomed[2], denseVector: vecAt(52), sparseVector: EMPTY_SPARSE, payload: { text: "doomed three", source: "d.pdf", page: 3, chunkIndex: 2, documentId: "doomed" } },
    ];
    await upsertChunks(TEST_COLLECTION, doomed);

    // Sanity: a search matching one doomed chunk finds it.
    const before = await searchSimilar(TEST_COLLECTION, vecAt(50), { limit: 5, scoreThreshold: 0.9 });
    expect(before.some((h) => h.payload?.documentId === "doomed")).toBe(true);

    expect(await countByDocumentId(TEST_COLLECTION, "doomed")).toBe(3);
    await deleteByDocumentId(TEST_COLLECTION, "doomed");
    expect(await countByDocumentId(TEST_COLLECTION, "doomed")).toBe(0);

    const after = await searchSimilar(TEST_COLLECTION, vecAt(50), { limit: 5, scoreThreshold: 0.9 });
    expect(after).toHaveLength(0);
    // Other documents in the collection remain.
    const doc1Hits = await searchSimilar(TEST_COLLECTION, vecAt(0), { limit: 5, scoreThreshold: 0.9 });
    expect(doc1Hits.length).toBeGreaterThanOrEqual(1);
  });

  test.skipIf(!qdrantUp)("a document larger than one Qdrant request (3,500 chunks) is saved in full", async () => {
    // One request with all 3,500 points is ~35 MB of JSON, over Qdrant's 32 MB default
    // body limit; this failed before upserts were batched (JPMorgan/CVS 10-K filings).
    const BIG = "big-doc";
    const text = "x".repeat(500);
    const big: ChunkPoint[] = Array.from({ length: 3500 }, (_, i) => ({
      id: randomUUID(),
      denseVector: Array.from({ length: DIM }, (_, k) => Math.sin(i * 7 + k)),
      sparseVector: EMPTY_SPARSE,
      payload: { text, source: "big.pdf", chunkIndex: i, documentId: BIG },
    }));
    try {
      await upsertChunks(TEST_COLLECTION, big);
      expect(await countByDocumentId(TEST_COLLECTION, BIG)).toBe(3500);
    } finally {
      await deleteByDocumentId(TEST_COLLECTION, BIG);
    }
  }, 120_000);

  describe("hybridSearch", () => {
    const HYBRID_DOC = "hybrid-doc";

    test.skipIf(!qdrantUp)("a chunk matched only by its sparse (exact-keyword) vector is still found", async () => {
      // Dense vectors deliberately far from every existing axis used above, and from
      // the query's dense vector -- if this chunk is found, it's the sparse prefetch
      // (or the fusion of a weak dense signal + a strong sparse one) doing the work,
      // not a dense near-match.
      const denseIrrelevant = vecAt(100);
      const denseQuery = vecAt(200); // orthogonal to denseIrrelevant -- cosine 0
      const sparseVec = sparseVectorFor("zephyrquartz onboarding checklist", 50);
      expect(sparseVec.indices.length).toBeGreaterThan(0);

      await upsertChunks(TEST_COLLECTION, [
        {
          id: ID.hybrid,
          denseVector: denseIrrelevant,
          sparseVector: sparseVec,
          payload: { text: "zephyrquartz onboarding checklist", source: "h.pdf", chunkIndex: 0, documentId: HYBRID_DOC },
        },
      ]);

      const hits = await hybridSearch(
        TEST_COLLECTION,
        denseQuery,
        sparseVectorFor("zephyrquartz onboarding checklist", 50),
        { limit: 5 },
      );

      expect(hits.some((h) => h.payload?.documentId === HYBRID_DOC)).toBe(true);

      await deleteByDocumentId(TEST_COLLECTION, HYBRID_DOC);
    });

    test.skipIf(!qdrantUp)("an empty sparse query (stopwords only) degenerates to dense-only search", async () => {
      const emptySparse = sparseVectorFor("the a an", 50);
      expect(emptySparse.indices).toHaveLength(0);

      const hits = await hybridSearch(TEST_COLLECTION, vecAt(0), emptySparse, { limit: 5 });
      // Should not throw, and should still return dense results (doc1's chunk 'a' at axis 0).
      expect(hits.length).toBeGreaterThanOrEqual(1);
    });
  });
});
