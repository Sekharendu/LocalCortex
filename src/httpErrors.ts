import { MulterError } from "multer";
import { SignInUnavailableError } from "./auth.js";
import { isDatabaseUnavailable } from "./db.js";
import {
  CollectionError,
  DocumentCatalogTooLargeError,
  DocumentReadError,
  DocumentStoreDamagedError,
  EmbeddingError,
  GenerationError,
  RerankingError,
  UnsupportedFileTypeError,
} from "./errors.js";
import { describeCauses } from "./retrieval/retryRead.js";
import { MAX_INGEST_BYTES } from "./uploads.js";

/** An upload form that could not be read (cut off, or not a valid form). */
class BadUploadError extends Error {}

/**
 * Marks the form parser's plain errors ("Unexpected end of form") as the sender's mistake.
 * Errors with a code (a full disk, multer's own limits) and our own keep their meaning.
 */
export function badUpload(err: unknown): unknown {
  if (!(err instanceof Error) || err instanceof UnsupportedFileTypeError) return err;
  if (typeof (err as { code?: unknown }).code === "string") return err;
  return new BadUploadError("unreadable upload", { cause: err });
}

/** The status and message for an error a route didn't handle, or null when it's unexpected (a 500). */
export function errorResponse(err: unknown): { status: number; error: string } | null {
  if (isDatabaseUnavailable(err)) {
    return { status: 503, error: "database unreachable -- is the postgres container running? (docker compose up -d postgres)" };
  }
  if (err instanceof SignInUnavailableError) {
    return { status: 503, error: "sign-in can't be checked right now (Google's keys are unreachable); try again shortly" };
  }
  if (err instanceof DocumentStoreDamagedError) {
    return {
      status: 503,
      error:
        "the document list is damaged and has no usable backup. Stop the API and rebuild the list from the indexed files: " +
        "npx tsx scripts/reconcile-documents.ts --rebuild --apply (in Docker: docker compose --profile app run --rm api " +
        "npx tsx scripts/reconcile-documents.ts --rebuild --apply)",
    };
  }
  return badRequest(err);
}

/** Requests that are wrong in themselves: a 4xx with our own words, never the parser's or the database's. */
function badRequest(err: unknown): { status: number; error: string } | null {
  if (err instanceof UnsupportedFileTypeError) return { status: 400, error: err.message };
  if (err instanceof BadUploadError) {
    return { status: 400, error: "the upload could not be read; it may have been cut off. Try again" };
  }
  if (err instanceof MulterError) {
    return err.code === "LIMIT_FILE_SIZE"
      ? { status: 413, error: `upload too large (max ${MAX_INGEST_BYTES} bytes)` }
      : { status: 400, error: "send exactly one file, in the multipart field 'file'" };
  }
  const { type, code, status } = (err ?? {}) as { type?: unknown; code?: unknown; status?: unknown };
  if (type === "entity.too.large") return { status: 413, error: "request body is too large" };
  if (type === "charset.unsupported" || type === "encoding.unsupported") {
    return { status: 415, error: "unsupported text encoding (send the body as UTF-8)" };
  }
  if (type === "entity.parse.failed") return { status: 400, error: "request body is not valid JSON" };
  // Marked as compressed, but it isn't, or it was cut off (zlib codes; the body parser adds the 400).
  if (typeof code === "string" && code.startsWith("Z_") && status === 400) {
    return { status: 400, error: "the request body could not be decompressed" };
  }
  if (err instanceof URIError) return { status: 400, error: "the address contains an invalid % sequence" };
  // Postgres can't store a NUL character in text (22021) or JSON (22P05).
  if (code === "22021" || code === "22P05") return { status: 400, error: "text can't contain NUL characters" };
  // Anything else the body parser or router blames on the request (cut-off body, wrong length).
  if (typeof type === "string" && typeof status === "number" && status >= 400 && status < 500) {
    return { status, error: "the request could not be read" };
  }
  return null;
}

/**
 * An error as text for the log. Never log the error object itself: database errors carry the
 * connection, and everything reachable from it is printed too.
 */
export function errorText(err: unknown): string {
  return err instanceof Error ? (err.stack ?? err.message) : String(err);
}

/** Plain words for the generation errors a user can act on; the first match wins. */
const GENERATION_MESSAGES: [RegExp, string][] = [
  [/CLOUDFLARE_PROXY_URL/, "The answer service isn't set up. Check CLOUDFLARE_PROXY_URL in the server's settings, then restart the API."],
  [/answer allowance is used up/, "Today's free answer allowance is used up for everyone. Answers resume once it frees up, within 24 hours."],
  // The web app recognises "24-hour usage limit is used up" and points at its usage meter.
  [/24-hour usage limit is used up/, "Your 24-hour usage limit is used up. It frees up within 24 hours."],
  [/returned HTTP 429/, "The answer service is busy right now. Try again shortly."],
  [/returned HTTP 401|needs a signed-in user/, "Your sign-in wasn't accepted. Sign out and sign in again."],
  [/returned HTTP 403/, "Answers need an account signed in with Google or GitHub."],
  [/returned HTTP 5\d\d|proxy unreachable|inference error/, "The answer service isn't responding. Try again in a minute."],
  [/timed out/, "The answer took too long and was stopped. Try again."],
  [/failed while sending or reading|stream ended/, "The connection dropped while answering. Try again."],
];

/** What to tell the user about a known failure, or null when it's unexpected. */
function knownFailure(err: unknown): string | null {
  const response = errorResponse(err);
  if (response) return response.error;
  if (err instanceof DocumentReadError) return err.message;
  if (err instanceof EmbeddingError) {
    return "The local search model (Ollama) isn't working. Check that Ollama is running and has the embedding model, then try again.";
  }
  if (err instanceof DocumentCatalogTooLargeError) {
    return `This Space has more than ${err.limit} files, too many to look one up by name. Ask without naming a file.`;
  }
  if (err instanceof CollectionError) return "The file index (Qdrant) isn't working. Check that Qdrant is running, then try again.";
  if (err instanceof RerankingError) return "The search results couldn't be ranked. Try again.";
  if (err instanceof GenerationError) {
    return GENERATION_MESSAGES.find(([re]) => re.test(err.message))?.[1] ?? "The answer model's reply couldn't be used. Try again.";
  }
  return null;
}

/**
 * Logs a failure in full and returns the words for the user. Internal messages name addresses,
 * file paths and settings, so they only go to the log.
 * `where` starts the log line, e.g. "[answer] /query".
 */
export function reportFailure(where: string, err: unknown): string {
  const known = knownFailure(err);
  console.error(`${where}: ${known === null ? errorText(err) : describeCauses(err)}`);
  return known ?? "Something went wrong on the server. The API log has the details.";
}
