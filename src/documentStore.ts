import fs from "node:fs/promises";
import { readTextFile, replaceFile } from "./atomicFile.js";
import path from "node:path";
import { DocumentStoreDamagedError } from "./errors.js";

const DOC_STORE_PATH = process.env.DOC_STORE_PATH ?? "./data/documents.json";

export interface DocumentRecord {
  id: string;
  source: string;
  ingestedAt: string;
  chunkCount: number;
  /** Qdrant collection holding the document's chunks. Missing on records written before
   * this field existed; scripts/reconcile-documents.ts fills it in. */
  collection?: string;
  /** Space the document belongs to. Missing on records from before Spaces (and on
   * evaluation collections); the server assigns default-collection ones to General. */
  spaceId?: string;
}

/**
 * Minimal Document Store: a JSON file backed on-disk record of every ingested document.
 * Kept separate from the Qdrant vector store per the architecture -- Qdrant answers
 * "which chunks are similar to this query?" and the Document Store answers "which
 * documents have we ingested, when, with how many chunks?"
 *
 * Concurrency: a module-level Promise chain serializes writes so a batch ingest never
 * interleaves two read-modify-write cycles and corrupts the file. This is deliberately
 * single-process; cross-process locking is out of scope.
 *
 * Writes are atomic via temp-file + rename so a crash mid-write cannot leave a
 * truncated document store.
 */

let writeChain: Promise<unknown> = Promise.resolve();

type StoreShape = Record<string, DocumentRecord>;

//if path exists then reads the file and returns the data, if not then reutrns an {}
const BACKUP_PATH = `${DOC_STORE_PATH}.bak`;

type Loaded = { state: "ok"; store: StoreShape } | { state: "missing" } | { state: "damaged" };

/** Reads a store file. Only a file that isn't there counts as missing; I/O errors are thrown as they are. */
async function load(file: string): Promise<Loaded> {
  let raw: string;
  try {
    raw = await readTextFile(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { state: "missing" };
    throw e;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const isStore =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) &&
      Object.values(parsed).every((r) => typeof (r as DocumentRecord | null)?.id === "string");
    return isStore ? { state: "ok", store: parsed as StoreShape } : { state: "damaged" };
  } catch {
    return { state: "damaged" };
  }
}

/** The store, recovered from the backup if the file is damaged or gone. Call only inside `serialize`. */
async function readStore(): Promise<StoreShape> {
  const main = await load(DOC_STORE_PATH);
  if (main.state === "ok") return main.store;
  const backup = await load(BACKUP_PATH);
  if (main.state === "missing" && backup.state === "missing") return {}; // a new install
  if (backup.state !== "ok") throw new DocumentStoreDamagedError(DOC_STORE_PATH);
  const aside = main.state === "damaged" ? await setAside(DOC_STORE_PATH) : null;
  await writeAtomic(DOC_STORE_PATH, JSON.stringify(backup.store, null, 2));
  const problem = aside ? `was damaged (kept as ${aside})` : "was missing";
  console.warn(`[documents] ${DOC_STORE_PATH} ${problem}; recovered ${Object.keys(backup.store).length} record(s) from the backup.`);
  return backup.store;
}

/** The store for a read, which waits for writes only when the file has to be recovered. */
async function readOnly(): Promise<StoreShape> {
  const main = await load(DOC_STORE_PATH);
  if (main.state === "ok") return main.store;
  return serialize(readStore);
}

/** Copies a damaged file next to itself, so it can still be looked at. Returns the copy's path. */
async function setAside(file: string): Promise<string> {
  const aside = `${file}.damaged-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  await fs.copyFile(file, aside);
  return aside;
}

/** Replaces a file in one step, flushed to disk first: a power cut leaves the old or the new content. */
async function writeAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  const handle = await fs.open(tmp, "w");
  try {
    await handle.writeFile(content, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await replaceFile(tmp, file);
}

async function writeStoreAtomic(data: StoreShape): Promise<void> {
  await fs.mkdir(path.dirname(DOC_STORE_PATH), { recursive: true });
  const content = JSON.stringify(data, null, 2);
  await writeAtomic(DOC_STORE_PATH, content);
  await writeBackup(content);
}

/** The records are already saved when this runs, so a failed backup is only logged. */
async function writeBackup(content: string): Promise<void> {
  try {
    await writeAtomic(BACKUP_PATH, content);
  } catch (e) {
    console.warn(`[documents] could not write ${BACKUP_PATH}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Makes the first backup of a store written before backups existed. Run at startup. */
export async function ensureDocumentBackup(): Promise<void> {
  return serialize(async () => {
    const main = await load(DOC_STORE_PATH);
    if (main.state !== "ok" || (await load(BACKUP_PATH)).state !== "missing") return;
    await writeBackup(JSON.stringify(main.store, null, 2));
  });
}

/** Starts an empty store in place of a damaged one, which is kept aside (reconcile-documents.ts --rebuild). */
export async function startEmptyStore(): Promise<void> {
  return serialize(async () => {
    if ((await load(DOC_STORE_PATH)).state === "damaged") await setAside(DOC_STORE_PATH);
    if ((await load(BACKUP_PATH)).state === "damaged") await setAside(BACKUP_PATH);
    await writeStoreAtomic({});
  });
}

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const run = writeChain.then(work, work);// 1st time writeChain is a resolved promise, from the next time it is a promise that waits for the completeiton of the previous work
  // by doing this we are letting requests to change the document.json file only whern the prev request done editing the file
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function addDocument(record: DocumentRecord): Promise<void> {
  return serialize(async () => {
    const store = await readStore();
    store[record.id] = record;
    await writeStoreAtomic(store);
  });
}

export async function getDocument(id: string): Promise<DocumentRecord | null> {
  // Read is not serialized -- concurrent reads are safe; we only need serialization
  // around read-modify-write cycles (the writes).
  const store = await readOnly();
  return store[id] ?? null;
}

export async function listDocuments(): Promise<DocumentRecord[]> {
  const store = await readOnly();
  return Object.values(store);
}

export async function deleteDocument(id: string): Promise<DocumentRecord | null> {
  return serialize(async () => {
    const store = await readStore();
    const removed = store[id] ?? null;
    if (removed) {
      delete store[id];
      await writeStoreAtomic(store);
    }
    return removed;
  });
}
/** Applies `change` to every record in one serialized write; returns the records it changed. */
export async function updateDocuments(change: (r: DocumentRecord) => DocumentRecord | null): Promise<DocumentRecord[]> {
  return serialize(async () => {
    const store = await readStore();
    const changed: DocumentRecord[] = [];
    for (const [id, r] of Object.entries(store)) {
      const next = change(r);
      if (next) { store[id] = next; changed.push(next); }
    }
    if (changed.length) await writeStoreAtomic(store);
    return changed;
  });
}

/** Removes every record matching `match` in one serialized write; returns the removed records. */
export async function deleteDocumentsWhere(match: (r: DocumentRecord) => boolean): Promise<DocumentRecord[]> {
  return serialize(async () => {
    const store = await readStore();
    const removed = Object.values(store).filter(match);
    for (const r of removed) delete store[r.id];
    if (removed.length) await writeStoreAtomic(store);
    return removed;
  });
}

/** Puts records back (rollback of deleteDocumentsWhere). */
export async function restoreDocuments(records: DocumentRecord[]): Promise<void> {
  if (!records.length) return;
  return serialize(async () => {
    const store = await readStore();
    for (const r of records) store[r.id] = r;
    await writeStoreAtomic(store);
  });
}
