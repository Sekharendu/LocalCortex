import { describe, expect, it } from "vitest";
import { friendlyError } from "../web/src/lib/format.js";

describe("friendlyError", () => {
  it.each([
    ["Cloudflare proxy returned HTTP 429 (your 24-hour usage limit is used up)", /usage meter under the message box/],
    ["Cloudflare proxy returned HTTP 401 (sign in again)", /Sign out and sign in again/],
    ["Cloudflare proxy returned HTTP 403 (not allowed)", /Google or GitHub/],
    ["Cloudflare proxy returned HTTP 502", /answer service isn't responding/],
    ["Cloudflare proxy unreachable at http://127.0.0.1:8790", /answer service isn't responding/],
    ["Failed to reach Ollama embed endpoint at http://localhost:11434/api/embed", /Ollama/],
    ["Failed to search collection 'rag'", /Qdrant/],
    ["Failed hybrid search on 'rag'", /Qdrant/],
    ["database unreachable (is Postgres running?)", /Postgres/],
  ])("%s", (raw, plain) => {
    expect(friendlyError(raw)).toMatch(plain);
    expect(friendlyError(raw)).not.toMatch(/HTTP|http:/);
  });

  it("shows an error it doesn't know as it is", () => {
    expect(friendlyError("Something new")).toBe("Something new");
  });
});
