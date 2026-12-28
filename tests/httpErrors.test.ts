import { describe, expect, test, vi } from "vitest";
import { SignInUnavailableError } from "../src/auth.js";
import { MulterError } from "multer";
import { badUpload, errorResponse, reportFailure } from "../src/httpErrors.js";
import {
  CollectionError,
  DocumentCatalogTooLargeError,
  DocumentReadError,
  DocumentStoreDamagedError,
  EmbeddingError,
  GenerationError,
  RerankingError,
} from "../src/errors.js";
import { friendlyError } from "../web/src/lib/format.js";

describe("errorResponse", () => {
  test("a restarting database is a 503 that doesn't show the driver's message", () => {
    const res = errorResponse(Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" }));
    expect(res).toMatchObject({ status: 503, error: expect.stringContaining("database") });
    expect(res?.error).not.toContain("administrator");
  });
  test("being unable to check sign-ins is a 503, so the web app keeps the session", () => {
    expect(errorResponse(new SignInUnavailableError("fetch failed"))).toMatchObject({ status: 503, error: expect.stringContaining("sign-in") });
  });
  test("an unknown error has no mapping", () => {
    expect(errorResponse(new Error("boom"))).toBeNull();
  });
});

describe("bad requests are 4xx, not 500", () => {
  const http = (status: number, type: string) => Object.assign(new Error("raw parser text"), { status, type });
  test.each([
    [http(413, "entity.too.large"), 413, "too large"],
    [http(415, "charset.unsupported"), 415, "encoding"],
    [http(400, "entity.parse.failed"), 400, "not valid JSON"],
    [Object.assign(new URIError("Failed to decode param '%'"), { status: 400 }), 400, "address"],
    [new MulterError("LIMIT_UNEXPECTED_FILE", "other"), 400, "'file'"],
    [new MulterError("LIMIT_FILE_SIZE"), 413, "too large"],
    [badUpload(new Error("Unexpected end of form")), 400, "upload"],
    [Object.assign(new Error("raw parser text"), { status: 400, code: "Z_DATA_ERROR" }), 400, "decompressed"],
    [Object.assign(new Error('invalid byte sequence for encoding "UTF8": 0x00'), { code: "22021", severity: "ERROR" }), 400, "NUL"],
  ])("%s", (err, status, text) => {
    const res = errorResponse(err);
    expect(res).toMatchObject({ status, error: expect.stringContaining(text) });
    expect(res?.error).not.toMatch(/raw parser|byte sequence/);
  });
  test("a full disk during an upload stays a server error", () => {
    expect(errorResponse(badUpload(Object.assign(new Error("no space left"), { code: "ENOSPC" })))).toBeNull();
  });
});

describe("reportFailure", () => {
  const report = (err: unknown) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      return { text: reportFailure("[test]", err), logged: String(log.mock.calls[0]?.[0]) };
    } finally {
      log.mockRestore();
    }
  };
  test.each([
    [new EmbeddingError("Ollama at http://secret-host:11434/api/embed returned HTTP 500"), "Ollama is running"],
    [new CollectionError("Collection 'secret-host' expects 768 (EMBED_DIM)"), "Qdrant is running"],
    [new DocumentCatalogTooLargeError(10_000), "too many"],
    [new RerankingError("secret-host"), "ranked"],
    [new DocumentStoreDamagedError("C:/secret-host/documents.json"), "document"],
    [new GenerationError("Cloudflare returned an invalid completion"), "couldn't be used"],
    [new Error("ENOENT: C:/secret-host/x"), "Something went wrong"],
  ])("%s gets plain words, and the details go to the log", (err, words) => {
    const { text, logged } = report(err);
    expect(text).toContain(words);
    expect(text).not.toMatch(/secret-host|http:|HTTP|EMBED_DIM/);
    expect(logged).toContain((err as Error).message);
  });
  test("a file that can't be read keeps its own message", () => {
    expect(report(new DocumentReadError("This PDF is password-protected.")).text).toBe("This PDF is password-protected.");
  });
  test.each([
    ["LocalCortex proxy returned HTTP 503", /isn't responding/, /isn't responding/],
    ["LocalCortex proxy unreachable", /isn't responding/, /isn't responding/],
    ["LocalCortex proxy returned HTTP 401 (sign in again)", /sign in again/, /sign in again/],
    ["LocalCortex proxy returned HTTP 403 (answers need a Google or GitHub sign-in)", /Google or GitHub/, /Google or GitHub/],
    ["LocalCortex proxy returned HTTP 429 (your 24-hour usage limit is used up; the usage meter shows when)", /24-hour usage limit/, /usage meter/],
    ["LocalCortex proxy returned HTTP 429 (today's free Cloudflare answer allowance is used up for everyone)", /for everyone/, /for everyone/],
    ["LocalCortex proxy returned HTTP 429 (Cloudflare is busy; try again shortly)", /busy/, /busy/],
    ["Cloudflare generation timed out", /too long/, /too long/],
    ["Cloudflare generation stream ended before completion", /dropped/, /dropped/],
  ])("%s has no internal words for API clients or in the web app", (raw, api, web) => {
    const { text, logged } = report(new GenerationError(raw));
    expect(text).toMatch(api);
    expect(text).not.toMatch(/proxy|HTTP|Cloudflare/i);
    expect(friendlyError(`Failed to answer question: ${text}`)).toMatch(web);
    expect(logged).toContain(raw);
  });
  test("the web app shows a plain message without the API's prefix", () => {
    const { text } = report(new GenerationError("Cloudflare returned no generated text"));
    expect(friendlyError(`Generation failed: ${text}`)).toBe(text);
  });
});
