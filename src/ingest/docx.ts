import path from "node:path";
import { Worker } from "node:worker_threads";
import { DocumentReadError } from "../errors.js";
import type { DocxJob, DocxResult } from "./docxWorker.js";

const MAX_HEAP_MB = 1024;
const TIMEOUT_MS = 60_000;

const TOO_LARGE = "The Word file is too large once unpacked. Split it into smaller files, or save it as a PDF.";
const DAMAGED = "The Word file could not be read. It may be damaged or password-protected.";

let last: Promise<unknown> = Promise.resolve();

/**
 * The document as HTML (see docxWorker.ts for the size limits). One file is converted at a
 * time, so several uploads together can't use several times the memory.
 */
export function docxToHtml(filePath: string): Promise<string> {
  const mine = last.then(() => convertInWorker(filePath));
  last = mine.catch(() => {});
  return mine;
}

function convertInWorker(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    // .ts under tsx and vitest, .js in dist/.
    const file = new URL(`./docxWorker${path.extname(new URL(import.meta.url).pathname)}`, import.meta.url);
    const worker = new Worker(file, {
      workerData: { docxFile: filePath } satisfies DocxJob,
      resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
    });
    const timer = setTimeout(() => fail(TOO_LARGE, new Error(`not converted within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
    const stop = () => {
      clearTimeout(timer);
      void worker.terminate();
    };
    const fail = (message: string, cause: unknown) => {
      stop();
      reject(new DocumentReadError(message, { cause }));
    };
    worker.on("message", (result: DocxResult) => {
      if ("html" in result) {
        stop();
        resolve(result.html);
      } else if ("tooLarge" in result) fail(TOO_LARGE, new Error("expands past the size limit"));
      else fail(DAMAGED, new Error(result.error));
    });
    worker.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "ERR_WORKER_OUT_OF_MEMORY" ? TOO_LARGE : DAMAGED, e));
    // Settling twice does nothing; this only matters if the thread ends without a result.
    worker.on("exit", (code) => fail(DAMAGED, new Error(`converter stopped (exit ${code})`)));
  });
}
