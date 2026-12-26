import { deleteDocument } from "../documentStore.js";
import { deleteByDocumentId } from "../retrieval/vectorStore.js";

/** Waits between attempts, about 45 minutes in all: Qdrant is often what failed, and may be down for a while. */
const RETRY_DELAYS_MS = [5, 15, 30, 60, 120, 300, 600, 600, 900].map((s) => s * 1000);

/**
 * Removes what a failed ingest stored, so text the user was told wasn't added can't be found.
 * Tries once before returning, then keeps trying in the background.
 */
export async function removeFailedIngest(collection: string, documentId: string): Promise<void> {
  await attempt(collection, documentId, 0);
}

async function attempt(collection: string, documentId: string, tries: number): Promise<void> {
  try {
    await deleteByDocumentId(collection, documentId);
    await deleteDocument(documentId);
    if (tries > 0) console.warn(`[ingest] removed what was left of failed document ${documentId}`);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (tries >= RETRY_DELAYS_MS.length) {
      console.error(`[ingest] could not remove what a failed upload left in '${collection}' (documentId ${documentId}): ${reason}`);
      return;
    }
    if (tries === 0) console.warn(`[ingest] could not clean up failed document ${documentId} yet, will retry: ${reason}`);
    setTimeout(() => void attempt(collection, documentId, tries + 1), RETRY_DELAYS_MS[tries]).unref();
  }
}
