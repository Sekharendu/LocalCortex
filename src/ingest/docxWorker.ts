import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import JSZip from "jszip";
import mammoth from "mammoth";

/**
 * Turns one Word file into HTML, in a thread of its own (started by docx.ts). A .docx is a zip, so
 * a few KB can expand without limit, and the XML parser needs about 1.5 KB of memory per element
 * and blocks while it runs. Here the thread's memory limit stops it instead of the API.
 *
 * Import nothing from this project here: the same file is started by tsx, by plain Node
 * (vitest) and from dist/, and only package and node: imports resolve in all three.
 */

const MB = 1024 * 1024;
const MAX_XML_BYTES = 30 * MB;
const MAX_TOTAL_BYTES = 200 * MB;

export interface DocxJob { docxFile: string }
export type DocxResult = { html: string } | { tooLarge: true } | { error: string };

/** jszip's streaming reader: in the library, but missing from its types. */
interface ByteStream {
  on(event: "data", fn: (chunk: Uint8Array) => void): ByteStream;
  on(event: "error", fn: (e: Error) => void): ByteStream;
  on(event: "end", fn: () => void): ByteStream;
  resume(): void;
  pause(): void;
}

/** Decompresses `entry` without keeping it, adding up real bytes; false once `onBytes` says stop. */
function countBytes(entry: JSZip.JSZipObject, onBytes: (n: number) => boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const stream = (entry as unknown as { internalStream(type: "uint8array"): ByteStream }).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        if (onBytes(chunk.length)) return;
        stream.pause();
        resolve(false);
      })
      .on("error", reject)
      .on("end", () => resolve(true));
    stream.resume();
  });
}

/** Whether the archive expands past the limits. The sizes it declares can lie, so they aren't used. */
async function expandsTooFar(buffer: Buffer): Promise<boolean> {
  const zip = await JSZip.loadAsync(buffer);
  let total = 0;
  let xml = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const isXml = /\.(xml|rels)$/i.test(entry.name);
    const within = await countBytes(entry, (n) => {
      total += n;
      if (isXml) xml += n;
      return total <= MAX_TOTAL_BYTES && xml <= MAX_XML_BYTES;
    });
    if (!within) return true;
  }
  return false;
}

async function convert(file: string): Promise<DocxResult> {
  const buffer = await readFile(file);
  if (await expandsTooFar(buffer)) return { tooLarge: true };
  // Only the text is kept, so images aren't read (mammoth would inline them as base64).
  const convertImage = mammoth.images.imgElement(async () => ({ src: "" }));
  return { html: (await mammoth.convertToHtml({ buffer }, { convertImage })).value };
}

const job = workerData as DocxJob | null;
// Only when started by docx.ts, not when something else imports this file in a thread.
if (parentPort && job?.docxFile) {
  const port = parentPort;
  convert(job.docxFile)
    .catch((e): DocxResult => ({ error: e instanceof Error ? e.message : String(e) }))
    .then((result) => port.postMessage(result));
}
