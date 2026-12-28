import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { GenerationError } from "../src/errors.js";

// The API's plain-text answers over real HTTP, with the answer service, login and database replaced.
const { answerQuestionStream, appendMessage, chat } = vi.hoisted(() => {
  process.env.PORT = "0"; // server.ts listens when it's imported: let the system pick a free port
  return {
    answerQuestionStream: vi.fn(),
    appendMessage: vi.fn(async (_id: string, _message: unknown) => ({ id: "m" })),
    chat: { id: "6f1f4e0e-0000-4000-8000-000000000000", title: "t", spaceId: "s", userId: null, messages: [] },
  };
});
vi.mock("../src/hosted.js", () => ({ HOSTED: { proxyUrl: "", firebaseProjectId: "", firebaseApiKey: "" } }));
vi.mock("../src/rag.js", async (original) => ({ ...(await original<object>()), answerQuestionStream }));
vi.mock("../src/uploads.js", async (original) => ({ ...(await original<object>()), removeOldUploads: async () => {} }));
vi.mock("../src/conversationStore.js", async (original) => ({
  ...(await original<object>()),
  getConversation: async () => chat,
  appendMessage,
}));

vi.mock("../src/spaceStore.js", async (original) => ({
  ...(await original<object>()),
  getSpace: async () => ({ id: "s", name: "s", userId: null }),
}));

let server: Server;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { app } = await import("../src/server.js");
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => appendMessage.mockClear());

const ask = (path: string, body: object, accept = "*/*") =>
  fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: accept },
    body: JSON.stringify(body),
  });
const answers = (...tokens: (string | Error)[]) =>
  answerQuestionStream.mockResolvedValue({
    citations: [],
    tokens: (async function* () {
      for (const t of tokens) {
        if (t instanceof Error) throw t;
        yield t;
      }
    })(),
  });
const down = new GenerationError("LocalCortex proxy returned HTTP 503");
const PLAIN = "The answer service isn't responding. Try again in a minute.";

describe.each([
  ["/query", "/query", { question: "q", stream: true }],
  ["a chat", `/conversations/${chat.id}/messages`, { content: "q" }],
])("a plain-text answer from %s", (_name, path, body) => {
  test("is a 503 in plain words when the answer service is down", async () => {
    answers(down);
    const res = await ask(path, body);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: `Failed to answer question: ${PLAIN}` });
  });
  test("ends with the reason when it breaks halfway", async () => {
    answers("Hello", down);
    const res = await ask(path, body);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(`Hello\n\n[generation error: ${PLAIN}]`);
  });
  test("arrives whole", async () => {
    answers("Hello", " world");
    const res = await ask(path, body);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-citations")).toBe("[]");
    expect(await res.text()).toBe("Hello world");
  });
});

test("a chat answer that never started is saved as failed, with the reason", async () => {
  answers(down);
  await (await ask(`/conversations/${chat.id}/messages`, { content: "q" })).text();
  expect(appendMessage.mock.lastCall?.[1]).toMatchObject({ role: "assistant", status: "error", failedReason: PLAIN });
});

test("the web app's stream still reports the failure as an error line", async () => {
  answers(down);
  const res = await ask(`/conversations/${chat.id}/messages`, { content: "q" }, "application/x-ndjson");
  expect(res.status).toBe(200);
  expect(await res.text()).toContain(JSON.stringify({ type: "error", message: `Generation failed: ${PLAIN}` }));
});
