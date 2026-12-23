// Node keeps Qdrant connections open and reuses them. If Qdrant closes an idle one just as
// the next request goes out, that request fails with a reset although Qdrant is healthy.
// Reads change nothing, so asking again is safe; writes don't go through here.

/** The error and everything it was caused by, outermost first (bounded: causes can loop). */
export function causeChain(err: unknown): unknown[] {
  const chain: unknown[] = [];
  for (let e = err; e != null && chain.length < 8; e = (e as { cause?: unknown }).cause) chain.push(e);
  return chain;
}

/** "fetch failed <- read ECONNRESET (ECONNRESET)": for the server log, never for users. */
export function describeCauses(err: unknown): string {
  return causeChain(err)
    .map((e) => {
      const { message, code } = e as { message?: unknown; code?: unknown };
      return `${typeof message === "string" ? message : String(e)}${typeof code === "string" ? ` (${code})` : ""}`;
    })
    .join(" <- ");
}

// Reset by the other side, closed under undici, or written to after closing. Not ECONNREFUSED
// (Qdrant is down: fail fast) and not timeouts (a retry would double the wait).
const DROPPED_CODES = new Set<unknown>(["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"]);

/** True when a connection that was already open got dropped, so an immediate retry on a new
 * connection should work. False when Qdrant is down, slow, or answered with an error. */
export function isDroppedConnection(err: unknown): boolean {
  return causeChain(err).some((e) => DROPPED_CODES.has((e as { code?: unknown }).code));
}

/** Run a Qdrant read, repeating it once if its connection was dropped. */
export async function retryRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!isDroppedConnection(e)) throw e;
    console.warn(`[qdrant] connection dropped, retrying once: ${describeCauses(e)}`);
    return read();
  }
}
