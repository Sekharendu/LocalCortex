import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const MAX_INGEST_BYTES = Number(process.env.MAX_INGEST_BYTES ?? 50 * 1024 * 1024); // 50 MB

/** Uploads wait here while they are indexed. The app's own folder, so clean-up never touches other files. */
export const UPLOAD_DIR = path.join(tmpdir(), "localcortex-uploads");

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Deletes uploads left behind by a crash (a finished ingest deletes its own). Returns how many. */
export async function removeOldUploads(dir = UPLOAD_DIR, now = Date.now()): Promise<number> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  let removed = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      if (now - (await fs.stat(file)).mtimeMs <= MAX_AGE_MS) continue;
      await fs.unlink(file);
      removed++;
    } catch {
      // In use or already gone; the next start tries again.
    }
  }
  return removed;
}
