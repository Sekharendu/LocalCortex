import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryRead } from "../src/retrieval/retryRead.js";

/** What undici throws: a generic "fetch failed" whose cause holds the real code. */
function fetchFailed(code: string): Error {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
}

describe("retryRead", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("asks again once when the connection was dropped", async () => {
    const read = vi.fn().mockRejectedValueOnce(fetchFailed("ECONNRESET")).mockResolvedValue("rows");
    await expect(retryRead(read)).resolves.toBe("rows");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("gives up after the second drop", async () => {
    const read = vi.fn().mockRejectedValue(fetchFailed("ECONNRESET"));
    await expect(retryRead(read)).rejects.toThrow("fetch failed");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("does not ask again when Qdrant is down", async () => {
    const read = vi.fn().mockRejectedValue(fetchFailed("ECONNREFUSED"));
    await expect(retryRead(read)).rejects.toThrow("fetch failed");
    expect(read).toHaveBeenCalledTimes(1);
  });
});
