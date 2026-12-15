import { afterEach, describe, expect, test, vi } from "vitest";
import { generate, generateStream } from "../src/generation/llm.js";
import { ANSWER_MODELS } from "../src/generation/models.js";
import { GenerationError } from "../src/errors.js";

function ndjson(lines: object[], splitAt = 7): Response {
  const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
  const bytes = new TextEncoder().encode(text);
  // Split mid-object to exercise the NDJSON buffering.
  const body = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(bytes.slice(0, splitAt)); c.enqueue(bytes.slice(splitAt)); c.close(); },
  });
  return new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("local llama3 answer model (Ollama)", () => {
  test("is offered next to the Cloudflare models", () => {
    expect(ANSWER_MODELS.llama3.provider).toBe("ollama");
    expect(ANSWER_MODELS.llama3.label).toMatch(/Llama 3/);
  });

  test("generate posts to Ollama /api/generate without Cloudflare credentials", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ response: " Twenty days. ", done: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(generate("Q?", { model: "llama3", system: "sys", maxTokens: 64, temperature: 0 })).resolves.toBe("Twenty days.");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/generate$/);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: ANSWER_MODELS.llama3.id, system: "sys", prompt: "Q?", stream: false });
    expect(body.options).toMatchObject({ num_predict: 64, temperature: 0, num_ctx: 8192 });
  });

  test("generateStream yields Ollama NDJSON tokens until done", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ndjson([{ response: "Hel" }, { response: "lo" }, { response: "", done: true }])));
    const out: string[] = [];
    for await (const t of generateStream("Q?", undefined, { model: "llama3" })) out.push(t);
    expect(out.join("")).toBe("Hello");
  });

  test("a stream that stops before done is an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ndjson([{ response: "Hel" }])));
    const run = async () => { for await (const _ of generateStream("Q?", undefined, { model: "llama3" })) { /* drain */ } };
    await expect(run()).rejects.toThrow(/ended before completion/);
  });

  test("a missing model says how to pull it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    await expect(generate("Q?", { model: "llama3" })).rejects.toThrow(/ollama pull/);
  });

  test("Ollama being down is a GenerationError naming Ollama", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const err = await generate("Q?", { model: "llama3" }).catch((e) => e);
    expect(err).toBeInstanceOf(GenerationError);
    expect(err.message).toMatch(/Ollama/);
  });
});

describe("local stream timeout", () => {
  test("restarts on every token, so a slow but steady answer completes", async () => {
    vi.stubEnv("OLLAMA_GEN_TIMEOUT_MS", "");
    vi.useFakeTimers();
    try {
      const enc = new TextEncoder();
      const frames = ["{\"response\":\"a\"}\n", "{\"response\":\"b\"}\n", "{\"response\":\"\",\"done\":true}\n"];
      vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
        let i = 0;
        const body = new ReadableStream<Uint8Array>({
          async pull(c) {
            // Each frame arrives 400s after the last: 1200s total, above the 600s timeout.
            await new Promise((r) => setTimeout(r, 400_000));
            if (init.signal?.aborted) { c.error(new Error("aborted")); return; }
            if (i < frames.length) c.enqueue(enc.encode(frames[i++])); else c.close();
          },
        });
        return new Response(body, { status: 200 });
      }));
      const out: string[] = [];
      const run = (async () => { for await (const t of generateStream("Q?", undefined, { model: "llama3" })) out.push(t); })();
      for (let k = 0; k < 4; k++) await vi.advanceTimersByTimeAsync(400_000);
      await run;
      expect(out.join("")).toBe("ab");
    } finally {
      vi.useRealTimers();
    }
  });
});
