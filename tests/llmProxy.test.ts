import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchProxyUsage, generate, newQuestionRun, sendProxyWantMore } from "../src/generation/llm.js";
import { runAs } from "../src/auth.js";
import { answerModel } from "../src/generation/models.js";
import { HOSTED } from "../src/hosted.js";

// Answering through the LocalCortex Worker: no Cloudflare secret here, the signed-in
// user's access token goes along instead. fetch is mocked; nothing leaves the machine.
const PROXY = "https://proxy.example.workers.dev";
const user = { id: "11111111-2222-4333-8444-555555555555", email: null, accessToken: "user-access-token" };
const okBody = () => new Response(JSON.stringify({ result: { response: "Answer." }, success: true }), { headers: { "content-type": "application/json" } });

const saved = { ...process.env };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.CLOUDFLARE_PROXY_URL = `${PROXY}/`;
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

  test("sends the question's id and reports the model that really answered", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ response: "Answer." }), {
      headers: { "content-type": "application/json", "x-localcortex-model": answerModel("granite-4.0-micro").id },
    }));
    const question = newQuestionRun();
    await runAs(user, () => generate("Question?", { model: "gemma-4-26b", question }));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-localcortex-question"]).toBe(question.id);
    expect(question.answeredBy).toBe("granite-4.0-micro");
  });

  test("leaves the answering model unknown when the proxy doesn't name one", async () => {
    const question = newQuestionRun();
    await runAs(user, () => generate("Question?", { question }));
    expect(question.answeredBy).toBeUndefined();
  });

  test("sends only the yes or no to the proxy's /want-more", async () => {
    expect(await sendProxyWantMore("user-access-token", true)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${PROXY}/want-more`);
    expect(init.body).toBe('{"want":true}');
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
    [403, JSON.stringify({ error: "sign in with Google or GitHub" }), /Google or GitHub/],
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
  });

  test("with CLOUDFLARE_PROXY_URL unset or empty, the hosted Worker is used", async () => {
    for (const value of [undefined, ""]) {
      if (value === undefined) delete process.env.CLOUDFLARE_PROXY_URL;
      else process.env.CLOUDFLARE_PROXY_URL = value;
      fetchMock.mockClear();
      await runAs(user, () => generate("Question?"));
      const [url] = fetchMock.mock.calls[0] as [string];
      expect(url).toBe(`${HOSTED.proxyUrl.replace(/\/+$/, "")}/ai/run/${answerModel().id}`);
      expect(url.startsWith("https://")).toBe(true);
    }
  });
});
