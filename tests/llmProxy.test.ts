import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchProxyUsage, generate } from "../src/generation/llm.js";
import { runAs } from "../src/auth.js";
import { answerModel } from "../src/generation/models.js";

// Answering through the LocalCortex Worker: no Cloudflare secret here, the signed-in
// user's access token goes along instead. fetch is mocked; nothing leaves the machine.
const PROXY = "https://proxy.example.workers.dev";
const user = { id: "11111111-2222-4333-8444-555555555555", email: null, accessToken: "user-access-token" };
const okBody = () => new Response(JSON.stringify({ result: { response: "Answer." }, success: true }), { headers: { "content-type": "application/json" } });

const saved = { ...process.env };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.CLOUDFLARE_PROXY_URL = `${PROXY}/`;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  fetchMock = vi.fn(async () => okBody());
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...saved };
});

describe("generation through the LocalCortex proxy", () => {
  test("sends the signed-in user's token to the proxy's /ai/run path", async () => {
    const answer = await runAs(user, () => generate("Question?"));
    expect(answer).toBe("Answer.");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${PROXY}/ai/run/${answerModel().id}`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer user-access-token");
  });

  test("refuses without a signed-in user, and never calls out", async () => {
    await expect(generate("Question?")).rejects.toThrow(/signed-in user/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("refuses a plain-http proxy that isn't localhost", async () => {
    process.env.CLOUDFLARE_PROXY_URL = "http://proxy.example";
    await expect(runAs(user, () => generate("Question?"))).rejects.toThrow(/https/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    [401, "{}", /sign in again/],
    [429, JSON.stringify({ error: "usage limit reached", usage: { used: 401 } }), /24-hour usage limit is used up/],
    [429, JSON.stringify({ error: "Workers AI returned HTTP 429" }), /Cloudflare is busy/],
    [429, JSON.stringify({ error: "cloudflare daily allocation used up" }), /free Cloudflare answer allowance is used up/],
  ])("HTTP %i from the proxy explains itself", async (status, body, message) => {
    fetchMock.mockImplementation(async () => new Response(body, { status }));
    await expect(runAs(user, () => generate("Question?"))).rejects.toThrow(message);
  });

  test("reads the user's usage from the proxy with their token", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ enabled: true, limit: 400, used: 12 })));
    expect(await fetchProxyUsage("user-access-token")).toEqual({ enabled: true, limit: 400, used: 12 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${PROXY}/usage`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer user-access-token");
    delete process.env.CLOUDFLARE_PROXY_URL;
    expect(await fetchProxyUsage("user-access-token")).toBeNull();
  });

  test("direct Cloudflare: error 4006 says the daily allowance is used up, without echoing the body", async () => {
    delete process.env.CLOUDFLARE_PROXY_URL;
    process.env.CLOUDFLARE_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
    process.env.CLOUDFLARE_API_TOKEN = "test-token";
    const body = JSON.stringify({ success: false, errors: [{ code: 4006, message: "daily free allocation used, account 0123456789abcdef0123456789abcdef" }] });
    fetchMock.mockImplementation(async () => new Response(body, { status: 429 }));
    const err = (await generate("Question?").then(() => new Error("no error"), (e: unknown) => e)) as Error;
    expect(err.message).toMatch(/free Cloudflare answer allowance is used up/);
    expect(err.message).not.toContain("0123456789abcdef");
  });

  test("without a proxy, the direct Cloudflare setup is still required", async () => {
    delete process.env.CLOUDFLARE_PROXY_URL;
    await expect(runAs(user, () => generate("Question?"))).rejects.toThrow(/CLOUDFLARE_PROXY_URL, or CLOUDFLARE_ACCOUNT_ID/);
  });
});
