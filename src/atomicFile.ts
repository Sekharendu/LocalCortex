import fs from "node:fs/promises";

/** What Windows answers while another handle has the file open: a reader, a virus
 * scanner, the search indexer. It clears by itself, usually within milliseconds. */
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_FOR_MS = 5000;

/** Run a file operation again while Windows says the file is in use. Elsewhere these
 * codes mean a real permission problem, so they are thrown at once. */
export async function retryWhileBusy<T>(operation: () => Promise<T>, { platform = process.platform, retryForMs = RETRY_FOR_MS } = {}): Promise<T> {
  const deadline = Date.now() + retryForMs;
  for (let wait = 5; ; wait = Math.min(wait * 2, 200)) {
    try {
      return await operation();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (platform !== "win32" || !BUSY.has(code) || Date.now() >= deadline) throw e;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** Put a finished temp file in place of `file` in one step. */
export const replaceFile = (tmp: string, file: string): Promise<void> => retryWhileBusy(() => fs.rename(tmp, file));

export const readTextFile = (file: string): Promise<string> => retryWhileBusy(() => fs.readFile(file, "utf8"));
