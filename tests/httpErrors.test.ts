import { describe, expect, test } from "vitest";
import { SignInUnavailableError } from "../src/auth.js";
import { MulterError } from "multer";
import { badUpload, errorResponse } from "../src/httpErrors.js";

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
