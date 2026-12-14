import { describe, expect, test } from "vitest";
import { cloudflareErrorMessage } from "../src/generation/llm.js";

describe("cloudflareErrorMessage", () => {
  test("429 reads as a rate limit and keeps the status", () => {
    const msg = cloudflareErrorMessage(429);
    expect(msg).toContain("rate limit");
    expect(msg).toContain("HTTP 429");
  });

  test("401 and 403 point at credentials", () => {
    for (const status of [401, 403]) {
      const msg = cloudflareErrorMessage(status);
      expect(msg).toContain(`HTTP ${status}`);
      expect(msg).toContain("credentials");
    }
  });

  test("other statuses keep the plain HTTP message", () => {
    expect(cloudflareErrorMessage(500)).toBe("Cloudflare generation returned HTTP 500");
  });
});
