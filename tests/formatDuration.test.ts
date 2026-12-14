import { describe, expect, it } from "vitest";
import { formatDuration } from "../web/src/lib/format.js";

describe("formatDuration", () => {
  it("shows whole seconds under a minute", () => {
    expect(formatDuration(41_000)).toBe("41s");
    expect(formatDuration(41_999)).toBe("41s");
    expect(formatDuration(0)).toBe("0s");
  });

  it("shows minutes and seconds from one minute on", () => {
    expect(formatDuration(60_000)).toBe("1m 0s");
    expect(formatDuration(125_000)).toBe("2m 5s");
  });

  it("keeps counting minutes past an hour (slow local answers)", () => {
    expect(formatDuration(61 * 60_000)).toBe("61m 0s");
  });
});
