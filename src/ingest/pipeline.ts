import { randomUUID } from "node:crypto";
import path from "node:path";
import { DocumentReadError } from "../errors.js";
import { removeFailedIngest } from "./cleanup.js";
import { loadDocument } from "./loader.js";
import {
  chunkHeadings,
  chunkText,
  contextHeader,
  documentTitle,
  hasHeadingStructure,
  type ChunkStrategy,
} from "./chunker.js";
import { embedBatch } from "../retrieval/embedder.js";
import { ensureCollection, upsertChunks, type ChunkPoint } from "../retrieval/vectorStore.js";
import { sparseVectorFor, type SparseVector } from "../retrieval/sparse.js";
import { getAvgDocLength, recordChunks } from "../retrieval/sparseStats.js";
import { describeCauses } from "../retrieval/retryRead.js";
import { addDocument } from "../documentStore.js";
import { ingestConfig } from "../config.js";
import type { Chunk } from "../types.js";

const DEFAULT_COLLECTION = process.env.QDRANT_COLLECTION ?? "rag";
const NO_TEXT_PDF_MESSAGE = "No readable text found in this file. Scanned PDFs need text recognition (OCR) first.";
const NO_TEXT_MESSAGE = "There is no text in this file.";
const DEFAULT_MAX_SIZE = 500;
const DEFAULT_SIZE = 500;
const DEFAULT_OVERLAP_PERCENT = 15;
const DEFAULT_SIMILARITY_THRESHOLD = 0.75;
const DEFAULT_EMBED_CONCURRENCY = 4;

export interface IngestOptions {
  strategy?: ChunkStrategy;
  size?: number;            // fixed only
  overlapPercent?: number;  // fixed only
  maxSize?: number;         // recursive only
  similarityThreshold?: number; // semantic only
  collection?: string;
  concurrency?: number;     // embedBatch
  originalName?: string;    // original filename (used in citations + document record)
  /** Space the document belongs to: stored on every chunk (payload.spaceId) and the record. */
  spaceId?: string;
  /** Embed "Title › Section" above each chunk's text; stored as payload.section.
   * Defaults to ingestConfig.contextHeaders ("auto": only when the document has fewer
   * than 2 markdown headings of its own). Pass true/false to force it either way. */
  contextHeaders?: boolean;
  /** Recursive only: no "#"-only or heading-only chunks (see chunkRecursive). Defaults
   * to true -- it's a bug fix, not a variant, so there's no reason to run without it
   * except reproducing pre-fix comparison numbers. */
  fixHeadingSplit?: boolean;
}

export type IngestResult =
  | {
      success: true;
      documentId: string;
      chunkCount: number;
      /** Set only when some pages of a PDF had no text to index. */
      unreadablePages?: { count: number; total: number };
    }
  | {
      success: false;
      documentId: string;
      error: string;
      /** What was thrown, when something was. `error` can hold internal details; the API words its own. */
      cause?: unknown;
      stage: "load" | "chunk" | "embed" | "upsert" | "persist";
      /** The file itself is the problem (damaged, protected, too big, no text), not the server. */
      badFile?: true;
    };

function log(msg: string): void {
  // eslint-disable-next-line no-console
  console.log(`[ingest] ${msg}`);
}

/**
 * Wire loader -> chunker -> embedder -> vectorStore into one ingest flow.
 *
 * Document identity: a fresh documentId (randomUUID) is minted per call. Re-ingesting
 * the same file creates a NEW record and a NEW set of points (non-idempotent). The
 * DELETE route pairs deleteDocument(id) with vectorStore.deleteByDocumentId to clean
 * both leaves.
 *
 * Per-page chunking: each LoadedDocument (one per page for PDFs) is chunked
 * independently -- this preserves accurate page attribution on every chunk's payload
 * (the whole point of using pdfjs-dist for extraction). chunkIndex is re-numbered
 * globally across the document so it stays unique within the document.
 *
 * Error handling: every stage is wrapped. A failure short-circuits to a discriminated
 * failure result with the stage name and error message. A batch caller can loop this
 * function across many files and one bad file never crashes the loop.
 */
export async function ingestDocument(
  filePath: string,
  options: IngestOptions = {},
): Promise<IngestResult> {
  const documentId = randomUUID();
  const collection = options.collection ?? DEFAULT_COLLECTION;
  const strategy: ChunkStrategy = options.strategy ?? "recursive";
  const sourceName = options.originalName ?? path.basename(filePath);

  // Stage 1: load
  let loadResult;
  try {
    loadResult = await loadDocument(filePath);
  } catch (e) {
    // The message is for the user; the parser's own reason only goes to the log.
    console.error(`[ingest] could not read '${sourceName}': ${describeCauses(e)}`);
    return {
      success: false,
      documentId,
      error: e instanceof Error ? e.message : String(e),
      cause: e,
      stage: "load",
      ...(e instanceof DocumentReadError ? { badFile: true as const } : {}),
    };
  }
  log(
    `extracted ${loadResult.text.length} characters` +
      (loadResult.pages ? ` (${loadResult.pages} pages)` : ""),
  );

  // Stage 2: chunk (per loaded page; renumber globally across the document)
  let chunks: (Chunk & { page?: number; section?: string })[] = [];
  let fullText = "";
  let title = "";
  try {
    const chunkOptions =
      strategy === "fixed"
        ? { size: options.size ?? DEFAULT_SIZE, overlapPercent: options.overlapPercent ?? DEFAULT_OVERLAP_PERCENT }
        : strategy === "semantic"
          ? { similarityThreshold: options.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD }
          : {
              maxSize: options.maxSize ?? DEFAULT_MAX_SIZE,
              fixHeadingSplit: options.fixHeadingSplit ?? true,
            };

    const pageTexts = loadResult.documents.map((d) => d.pageContent);
    title = documentTitle(pageTexts[0] ?? "", path.parse(sourceName).name);
    fullText = pageTexts.join("\n\n");
    // Resolve whether this document gets a "Title › Section" prefix: an explicit
    // true/false wins; otherwise ingestConfig.contextHeaders ("auto" by default) decides
    // per-document from its own structure -- a document with its own headings (the
    // handbook, most .md files) gets none, one without (a resume, plain-text) gets one.
    const contextHeaders =
      options.contextHeaders ??
      (ingestConfig.contextHeaders === "1"
        ? true
        : ingestConfig.contextHeaders === "0"
          ? false
          : !hasHeadingStructure(fullText));
    log(`context headers: ${contextHeaders ? "on" : "off"} (${ingestConfig.contextHeaders})`);
    let carry: string[] = []; // headings in effect at the end of the previous page
    let globalIndex = 0;
    for (const [p, doc] of loadResult.documents.entries()) {
      const text = pageTexts[p];
      const pageChunks = await chunkText(text, strategy, chunkOptions);
      const found = contextHeaders ? chunkHeadings(text, pageChunks.map((c) => c.text), carry) : null;
      for (const [i, c] of pageChunks.entries()) {
        const section = found ? contextHeader(title, found.headings[i]) : undefined;
        chunks.push({ text: c.text, chunkIndex: globalIndex++, page: doc.metadata.page, section });
      }
      carry = found?.carry ?? carry;
    }
  } catch (e) {
    return {
      success: false,
      documentId,
      error: e instanceof Error ? e.message : String(e),
      cause: e,
      stage: "chunk",
    };
  }
  log(`created ${chunks.length} chunks`);
  // Only "#" marks, dashes or page numbers' dots leave nothing to search for either.
  if (chunks.length === 0 || !/[\p{L}\p{N}]/u.test(fullText)) {
    const error = path.extname(sourceName).toLowerCase() === ".pdf" ? NO_TEXT_PDF_MESSAGE : NO_TEXT_MESSAGE;
    return { success: false, documentId, stage: "chunk", badFile: true, error };
  }

  // Stage 3: embed (dense via Ollama; sparse is pure/local -- no network call)
  let vectors: number[][];
  let sparseVectors: SparseVector[];
  // With a header, the embedded text names the document and section, so a chunk that never
  // mentions them ("SKILLS ... Python, SQL") still matches a question that does.
  const embedTexts = chunks.map((c) => (c.section ? `${c.section}\n\n${c.text}` : c.text));
  try {
    vectors = await embedBatch(embedTexts, options.concurrency ?? DEFAULT_EMBED_CONCURRENCY);
    const avgDocLength = await getAvgDocLength();
    sparseVectors = embedTexts.map((t) => sparseVectorFor(t, avgDocLength));
  } catch (e) {
    return {
      success: false,
      documentId,
      error: e instanceof Error ? e.message : String(e),
      cause: e,
      stage: "embed",
    };
  }
  log(`embedded ${vectors.length}/${chunks.length} chunks`);

  // Stage 4: upsert to Qdrant
  const chunkPoints: ChunkPoint[] = chunks.map((c, i) => ({
    id: randomUUID(),
    denseVector: vectors[i],
    sparseVector: sparseVectors[i],
    payload: {
      text: c.text,
      source: sourceName,
      page: c.page,
      chunkIndex: c.chunkIndex,
      documentId,
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      ...(c.section ? { section: c.section } : {}),
    },
  }));
  let storing = false;
  try {
    await ensureCollection(collection);
    storing = true;
    await upsertChunks(collection, chunkPoints);
  } catch (e) {
    if (storing) await removeFailedIngest(collection, documentId);
    return {
      success: false,
      documentId,
      error: e instanceof Error ? e.message : String(e),
      cause: e,
      stage: "upsert",
    };
  }
  log(`upserted ${chunkPoints.length} chunks to Qdrant ('${collection}')`);

  // Stage 5: persist document record + sparse corpus stats (BM25 avgDocLength input)
  try {
    await addDocument({
      id: documentId,
      source: sourceName,
      ingestedAt: new Date().toISOString(),
      chunkCount: chunks.length,
      collection,
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    });
    await recordChunks(chunks.map((c) => c.text));
  } catch (e) {
    await removeFailedIngest(collection, documentId);
    return {
      success: false,
      documentId,
      error: e instanceof Error ? e.message : String(e),
      cause: e,
      stage: "persist",
    };
  }
  log(`persisted document record (id=${documentId})`);

  const { pages, unreadablePages } = loadResult;
  return {
    success: true,
    documentId,
    chunkCount: chunks.length,
    ...(pages && unreadablePages ? { unreadablePages: { count: unreadablePages, total: pages } } : {}),
  };
}