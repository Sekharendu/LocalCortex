import { QdrantClient } from "@qdrant/js-client-rest";
import { CollectionError, DocumentCatalogTooLargeError } from "../errors.js";
import { embedConfig } from "../config.js";
import type { ChunkPayload } from "../types.js";
import { describeCauses, retryRead } from "./retryRead.js";
import type { SparseVector } from "./sparse.js";

const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";

const client = new QdrantClient({ url: QDRANT_URL, checkCompatibility: false });

/** The error callers see names the operation; the reason only goes to the server log. */
function failed(message: string, cause: unknown): CollectionError {
  console.error(`[qdrant] ${message}: ${describeCauses(cause)}`);
  return new CollectionError(message, { cause });
}

/** Undefined is unrestricted; an empty allowlist deliberately matches nothing. A Space
 * id limits the search to that Space's chunks (payload.spaceId). */
function documentFilter(ids: string[] | undefined, spaceId?: string) {
  const must: Record<string, unknown>[] = [];
  if (ids !== undefined) must.push({ key: "documentId", match: { any: ids } });
  if (spaceId !== undefined) must.push({ key: "spaceId", match: { value: spaceId } });
  return must.length ? { filter: { must } } : {};
}

/** Most documents documentHeaders reads; with HEADER_CHARS this bounds its memory. */
export const MAX_CATALOG_DOCUMENTS = 50_000;
/** Identity checks read the first 1,600 characters plus the few lines under the title. */
const HEADER_CHARS = 4000;

/** Request-local, payload-only catalog. Above the ceiling it throws
 * DocumentCatalogTooLargeError rather than return a partial list, because a name missing
 * from a partial list would look like a document that doesn't exist. */
export async function documentHeaders(collection: string, spaceId?: string): Promise<ChunkPayload[]> {
  const out: ChunkPayload[] = [];
  let offset: string | number | null | undefined;
  try {
    do {
      const page = await retryRead(() => client.scroll(collection, {
        limit: 512, offset,
        filter: { must: [{ key: "chunkIndex", match: { value: 0 } }, ...(spaceId !== undefined ? [{ key: "spaceId", match: { value: spaceId } }] : [])] },
        with_payload: ["documentId", "source", "text", "section", "chunkIndex", "spaceId"], with_vector: false,
      }));
      for (const point of page.points) {
        if (point.payload) {
          const payload = point.payload as unknown as ChunkPayload;
          if (out.length >= MAX_CATALOG_DOCUMENTS) throw new DocumentCatalogTooLargeError(MAX_CATALOG_DOCUMENTS);
          out.push({
            ...payload,
            text: payload.text.slice(0, HEADER_CHARS),
            ...(payload.section !== undefined ? { section: payload.section.slice(0, HEADER_CHARS) } : {}),
          });
        }
      }
      offset = page.next_page_offset as typeof offset;
    } while (offset !== null && offset !== undefined);
    return out;
  } catch (e) {
    if (e instanceof DocumentCatalogTooLargeError) throw e;
    throw failed(`Failed to read document scope catalog '${collection}'`, e);
  }
}

/** Named-vector field names used on every point -- dense (Ollama embedding) and sparse
 * (BM25-ish, see sparse.ts). Named vectors (rather than a single unnamed default) are
 * what let one Qdrant point carry both and one query fuse across them. */
export const DENSE_VECTOR_NAME = "dense";
export const SPARSE_VECTOR_NAME = "sparse";

/** A chunk ready to be upserted into a Qdrant collection. */
export interface ChunkPoint {
  id: string;
  denseVector: number[];
  sparseVector: SparseVector;
  payload: ChunkPayload;
}

/** A search hit returned by searchSimilar / hybridSearch. */
export interface SearchMatch {
  id: string | number;
  score: number;
  payload: ChunkPayload | null;
}

export interface SearchOptions {
  limit?: number;
  scoreThreshold?: number;
  /** Only search chunks of this document. */
  documentId?: string;
  documentIds?: string[];
  /** Only search chunks of this Space. */
  spaceId?: string;
}

export interface HybridSearchOptions {
  documentIds?: string[];
  spaceId?: string;
  limit?: number;
  /** Candidates each of the dense/sparse prefetches ranks before fusion. Defaults to
   * max(20, limit * 4) -- Qdrant recommends prefetching meaningfully more than the
   * final limit so RRF has enough candidates from each side to actually fuse. */
  prefetchLimit?: number;
  /** Relative RRF weight for [dense, sparse] when both prefetches are present. Defaults
   * to [2, 1] -- dense alone was already reliable on this corpus; weighting sparse down
   * makes it act as a tie-breaker / rescue signal rather than an equal vote that can
   * outrank a correct dense top-1 result purely on sparse noise (see the hybrid-search
   * hardening plan's Tier 2 -- observed regression on `paraphrase-no-overlap` questions
   * before this was added). Only applies to "rrf" -- Qdrant's DBSF takes no weights. */
  weights?: [number, number];
  /** "rrf" fuses by rank position only, discarding how confident each side was.
   * "dbsf" (distribution-based score fusion) normalizes each prefetch's scores and sums
   * the magnitudes, so a narrow dense lead or a weak one-word sparse match is weighed
   * as such instead of as a flat "rank 1 vs rank 2". */
  fusion?: "rrf" | "dbsf";
}

/**
 * Create the Qdrant collection if it does not already exist. Idempotent and safe to
 * call on every boot. Two named vectors per point: `dense` (size OLLAMA_EMBED_DIM,
 * Cosine distance -- matching nomic-embed-text) and `sparse` (BM25-ish term-frequency
 * vectors from sparse.ts, with Qdrant's `idf` modifier applying the IDF half of BM25
 * automatically from collection-wide term statistics it tracks itself).
 *
 * Note: if filter performance on `documentId` becomes an issue at scale, add a
 * payload keyword index here:
 *   `client.createPayloadIndex(name, { field_name: "documentId", field_schema: "keyword" })`
 * Skipped for now as a premature optimization; Qdrant filters without an index too.
 */
export function ensureCollection(name: string): Promise<void> {
  // Uploads that arrive together share one creation instead of racing for it.
  let pending = creating.get(name);
  if (!pending) {
    pending = createIfMissing(name).finally(() => creating.delete(name));
    creating.set(name, pending);
  }
  return pending;
}

const creating = new Map<string, Promise<void>>();

async function createIfMissing(name: string): Promise<void> {
  try {
    if ((await client.collectionExists(name)).exists) return;
    try {
      await client.createCollection(name, {
        vectors: { [DENSE_VECTOR_NAME]: { size: embedConfig.dim, distance: "Cosine" } },
        sparse_vectors: { [SPARSE_VECTOR_NAME]: { modifier: "idf" } },
      });
    } catch (e) {
      // Another process may have created it since the check.
      if (!(await client.collectionExists(name)).exists) throw e;
    }
    await ensureSpaceIndex(name);
  } catch (e) {
    throw failed(`Failed to ensure collection '${name}'`, e);
  }
}

/**
 * Upsert an array of chunked points into a collection. Blocks until indexing is
 * committed (wait: true) so the chunks are searchable the moment this returns.
 * Validates every dense vector's dimension against OLLAMA_EMBED_DIM as a cross-layer
 * integrity gate -- catches a silent model-swap mismatch before garbage is written.
 * Sparse vectors are variable-length by nature (one entry per distinct term) so there's
 * no analogous dimension to check.
 */
export async function upsertChunks(collection: string, chunks: ChunkPoint[]): Promise<void> {
  if (chunks.length === 0) return;
  for (const c of chunks) {
    if (!Array.isArray(c.denseVector) || c.denseVector.length !== embedConfig.dim) {
      const got = Array.isArray(c.denseVector) ? c.denseVector.length : typeof c.denseVector;
      throw new CollectionError(
        `Vector size mismatch in upsert: chunk chunkIndex=${c.payload.chunkIndex} ` +
          `documentId=${c.payload.documentId} has dim ${got}, expected ${embedConfig.dim}. ` +
          `If you changed OLLAMA_EMBED_MODEL, also set OLLAMA_EMBED_DIM to match.`,
      );
    }
  }
  const points = chunks.map((c) => ({
    id: c.id,
    vector: {
      [DENSE_VECTOR_NAME]: c.denseVector,
      [SPARSE_VECTOR_NAME]: c.sparseVector,
    },
    payload: c.payload as unknown as Record<string, unknown>,
  }));
  // Batched: Qdrant refuses request bodies over 32 MB by default, and one 768-dim point with
  // its sparse vector and text is ~9-10 KB of JSON, so a single request failed above ~3,100
  // chunks (300-page filings). If a later batch fails, the batches already written are deleted
  // (best effort) so a failed ingest never leaves a half-saved document behind.
  let written = 0;
  try {
    for (let i = 0; i < points.length; i += UPSERT_BATCH_SIZE) {
      const batch = points.slice(i, i + UPSERT_BATCH_SIZE);
      await client.upsert(collection, { points: batch, wait: true });
      written += batch.length;
    }
  } catch (e) {
    if (written > 0) {
      const ids = points.slice(0, written).map((p) => p.id);
      await client.delete(collection, { points: ids, wait: true }).catch(() => undefined);
    }
    throw failed(`Failed to upsert ${points.length} chunks into '${collection}'`, e);
  }
}

/** Points per Qdrant upsert request; 256 points is ~2.5 MB of JSON, far under the 32 MB limit. */
export const UPSERT_BATCH_SIZE = 256;

/**
 * Dense-only search: nearest neighbors of `queryVector` on the `dense` named vector,
 * filtered server-side by `scoreThreshold` and capped at `limit`. The threshold is
 * applied inside Qdrant (not post-filtered by the caller) which short-circuits the HNSW
 * traversal below the threshold -- cheaper than client-side filtering. Kept alongside
 * hybridSearch so callers (and the eval script) can reproduce pure-dense retrieval for
 * comparison -- see retriever.ts's `mode` option.
 */
export async function searchSimilar(
  collection: string,
  queryVector: number[],
  { limit = 5, scoreThreshold = 0.7, documentId, documentIds, spaceId }: SearchOptions = {},
): Promise<SearchMatch[]> {
  if (!Array.isArray(queryVector) || queryVector.length !== embedConfig.dim) {
    const got = Array.isArray(queryVector) ? queryVector.length : typeof queryVector;
    throw new CollectionError(
      `queryVector dim ${got} does not match collection size ${embedConfig.dim}. ` +
        `If you changed OLLAMA_EMBED_MODEL, also set OLLAMA_EMBED_DIM.`,
    );
  }
  let hits;
  try {
    hits = await retryRead(() => client.query(collection, {
      query: queryVector,
      using: DENSE_VECTOR_NAME,
      limit,
      score_threshold: scoreThreshold,// passing the threshold to the qdrant server-> to ignore the graph nodes and skip distance computations that falls below threshold.
      // Other opt was to bring all the relevant datas in the client side then filtering, but that will be less computatievely optimise. cuz we fetch all, bring all from server to client then throw the irrelevant ones off.
      with_payload: true,
      ...(documentFilter(documentId ? (documentIds === undefined ? [documentId] : documentIds.filter(id => id === documentId)) : documentIds, spaceId)),
    }));
  } catch (e) {
    throw failed(`Failed to search '${collection}'`, e);
  }
  return hits.points.map((h) => ({
    id: h.id as string | number,
    score: h.score,
    payload: (h.payload as unknown as ChunkPayload | null | undefined) ?? null,
  }));
}

/**
 * Hybrid search: one Qdrant call that prefetches candidates from both the `dense` and
 * `sparse` named vectors, then fuses the two rankings server-side with Reciprocal Rank
 * Fusion. RRF uses Qdrant's default k=2 (we don't set k) with weights [dense, sparse] =
 * [2, 1] by default. Each list adds 1 / ((pos + 1) / weight + k - 1), pos 0-based, so a
 * weight scales the rank position rather than the score: dense #3 counts like #1.5.
 * Verified on Qdrant 1.18.2 (plain rrf: 1st + 3rd = 1/2 + 1/4 = 0.75).
 *
 * No score_threshold here -- RRF-fused scores are reciprocal-rank based, not cosine
 * similarities, so the existing threshold default (tuned for dense cosine scores) does
 * not carry over meaningfully. Hybrid mode is topK-only for v1; a hybrid-appropriate
 * threshold can be calibrated later once real RRF score distributions have been
 * observed from actual eval runs.
 *
 * If the sparse vector has no terms (e.g. a stopword-only query), the sparse prefetch
 * is skipped and this degenerates to a plain dense search -- an empty sparse query is a
 * realistic input, not an error condition.
 */
export async function hybridSearch(
  collection: string,
  denseVector: number[],
  sparseVector: SparseVector,
  { limit = 5, prefetchLimit, weights, fusion = "rrf", documentIds, spaceId }: HybridSearchOptions = {},
): Promise<SearchMatch[]> {
  if (!Array.isArray(denseVector) || denseVector.length !== embedConfig.dim) {
    const got = Array.isArray(denseVector) ? denseVector.length : typeof denseVector;
    throw new CollectionError(
      `queryVector dim ${got} does not match collection size ${embedConfig.dim}. ` +
        `If you changed OLLAMA_EMBED_MODEL, also set OLLAMA_EMBED_DIM.`,
    );
  }
  const effectivePrefetchLimit = prefetchLimit ?? Math.max(20, limit * 4);

  const filter = documentFilter(documentIds, spaceId);
  const prefetch = [
    { query: denseVector as number[] | SparseVector, using: DENSE_VECTOR_NAME, limit: effectivePrefetchLimit, ...filter },
  ];
  if (sparseVector.indices.length > 0) {
    prefetch.push({ query: sparseVector, using: SPARSE_VECTOR_NAME, limit: effectivePrefetchLimit, ...filter });
  }
  // Weights only make sense when there are two prefetches to weigh against each other;
  // a lone dense prefetch (sparse query was empty) just needs plain unweighted fusion.
  const fusionQuery =
    fusion === "dbsf"
      ? { fusion: "dbsf" as const }
      : prefetch.length > 1
        ? { rrf: { weights: weights ?? [2, 1] } }
        : { fusion: "rrf" as const };

  let hits;
  try {
    hits = await retryRead(() => client.query(collection, {
      prefetch,
      ...filter,
      query: fusionQuery,
      limit,
      with_payload: true,
    }));
  } catch (e) {
    throw failed(`Failed hybrid search on '${collection}'`, e);
  }
  return hits.points.map((h) => ({
    id: h.id as string | number,
    score: h.score,
    payload: (h.payload as unknown as ChunkPayload | null | undefined) ?? null,
  }));
}

/**
 * Delete every point in the collection whose payload.documentId matches the given
 * id. Blocks until the delete is committed (wait: true) so a follow-up re-ingest of
 * the same documentId does not race the tombstone. A point carries both its dense and
 * sparse vectors, so deleting it removes both together -- no separate sparse-index sync
 * to worry about.
 */
export async function deleteByDocumentId(collection: string, documentId: string): Promise<void> {
  try {
    await client.delete(collection, {
      filter: {
        must: [{ key: "documentId", match: { value: documentId } }],
      },
      wait: true,
    });
  } catch (e) {
    throw failed(`Failed to delete documentId='${documentId}' from '${collection}'`, e);
  }
}

/** Number of points (chunks) in the collection that belong to `documentId`. */
export async function countByDocumentId(collection: string, documentId: string): Promise<number> {
  try {
    const { count } = await retryRead(() => client.count(collection, {
      filter: { must: [{ key: "documentId", match: { value: documentId } }] },
      exact: true,
    }));
    return count;
  } catch (e) {
    throw failed(`Failed to count documentId='${documentId}' in '${collection}'`, e);
  }
}

/** Every chunk payload of `documentId`, in reading order (chunkIndex). */
export async function chunksByDocumentId(collection: string, documentId: string): Promise<ChunkPayload[]> {
  const out: ChunkPayload[] = [];
  try {
    let offset: string | number | null | undefined = undefined;
    do {
      const page: Awaited<ReturnType<typeof client.scroll>> = await retryRead(() => client.scroll(collection, {
        limit: 256,
        offset,
        filter: { must: [{ key: "documentId", match: { value: documentId } }] },
        with_payload: true,
        with_vector: false,
      }));
      for (const p of page.points) if (p.payload) out.push(p.payload as unknown as ChunkPayload);
      offset = page.next_page_offset as string | number | null | undefined;
    } while (offset !== null && offset !== undefined);
  } catch (e) {
    throw failed(`Failed to read documentId='${documentId}' from '${collection}'`, e);
  }
  return out.sort((a, b) => a.chunkIndex - b.chunkIndex);
}

export async function listCollections(): Promise<string[]> {
  try {
    return (await retryRead(() => client.getCollections())).collections.map((c) => c.name);
  } catch (e) {
    throw failed("Failed to list collections", e);
  }
}

/** Every distinct payload.documentId in the collection, with its point count (scrolls all points). */
export async function documentIdCounts(collection: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  try {
    // A fresh install has no collection until the first upload.
    if (!(await retryRead(() => client.collectionExists(collection))).exists) return counts;
    let offset: string | number | null | undefined = undefined;
    do {
      const page: Awaited<ReturnType<typeof client.scroll>> = await retryRead(() => client.scroll(collection, {
        limit: 256,
        offset,
        with_payload: ["documentId"],
        with_vector: false,
      }));
      for (const p of page.points) {
        const id = (p.payload as { documentId?: unknown } | null)?.documentId;
        if (typeof id === "string") counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      offset = page.next_page_offset as string | number | null | undefined;
    } while (offset !== null && offset !== undefined);
  } catch (e) {
    throw failed(`Failed to scan documentIds in '${collection}'`, e);
  }
  return counts;
}

/** Keyword index on payload.spaceId (tenant-style filtering). Idempotent; no-op without the collection. */
export async function ensureSpaceIndex(collection: string): Promise<void> {
  try {
    if (!(await client.collectionExists(collection)).exists) return;
    await client.createPayloadIndex(collection, { field_name: "spaceId", field_schema: "keyword", wait: true });
  } catch (e) {
    throw failed(`Failed to index spaceId in '${collection}'`, e);
  }
}

/** Tags every point that has no spaceId yet with `spaceId` (pre-Space data). Returns how many. */
export async function assignUnscopedPoints(collection: string, spaceId: string): Promise<number> {
  const filter = { must: [{ is_empty: { key: "spaceId" } }] };
  try {
    if (!(await client.collectionExists(collection)).exists) return 0;
    const { count } = await client.count(collection, { filter, exact: true });
    if (count > 0) await client.setPayload(collection, { payload: { spaceId }, filter, wait: true });
    return count;
  } catch (e) {
    throw failed(`Failed to assign unscoped points in '${collection}'`, e);
  }
}

/** Number of points that have no spaceId yet. */
export async function countUnscopedPoints(collection: string): Promise<number> {
  try {
    if (!(await retryRead(() => client.collectionExists(collection))).exists) return 0;
    const { count } = await retryRead(() => client.count(collection, { filter: { must: [{ is_empty: { key: "spaceId" } }] }, exact: true }));
    return count;
  } catch (e) {
    throw failed(`Failed to count unscoped points in '${collection}'`, e);
  }
}

/** Deletes every chunk of a Space. */
export async function deleteBySpaceId(collection: string, spaceId: string): Promise<void> {
  try {
    if (!(await client.collectionExists(collection)).exists) return;
    await client.delete(collection, { filter: { must: [{ key: "spaceId", match: { value: spaceId } }] }, wait: true });
  } catch (e) {
    throw failed(`Failed to delete spaceId='${spaceId}' from '${collection}'`, e);
  }
}
