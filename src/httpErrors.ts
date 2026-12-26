import { MulterError } from "multer";
import { SignInUnavailableError } from "./auth.js";
import { isDatabaseUnavailable } from "./db.js";
import { DocumentStoreDamagedError, UnsupportedFileTypeError } from "./errors.js";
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
