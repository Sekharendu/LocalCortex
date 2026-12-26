import { afterAll, describe, expect, test } from "vitest";
import { appendMessage, createConversation, deleteConversation, failedTurn, getConversation } from "../src/conversationStore.js";
import { createSpace, deleteSpace } from "../src/spaceStore.js";
import { pool } from "../src/db.js";
import { postgresUp } from "./helpers/stack.js";

const user = (id: string, content: string) => ({ id, role: "user" as const, content, status: null });
const answer = (id: string, status: "error" | "interrupted" | null) => ({ id, role: "assistant" as const, content: "", status });

afterAll(() => pool.end());

describe("failedTurn", () => {
  test("finds the question to reuse and the failed answers to replace", () => {
    const messages = [user("1", "a"), answer("2", null), user("3", "b"), answer("4", "error")];
    expect(failedTurn(messages, "b")).toEqual({ questionIndex: 2, failedIds: ["4"] });
  });
  test("a question saved without any answer is reused", () => {
    expect(failedTurn([user("1", "a")], "a")).toEqual({ questionIndex: 0, failedIds: [] });
  });
  test("never reuses a question that has a complete answer", () => {
    expect(failedTurn([user("1", "a"), answer("2", null)], "a")).toBeNull();
  });
  test("a question that never reached the server is new", () => {
    expect(failedTurn([user("1", "a"), answer("2", "error")], "b")).toBeNull();
    expect(failedTurn([], "b")).toBeNull();
  });
});

test.skipIf(!postgresUp)("saving the new answer removes the failed one", async () => {
  const space = await createSpace("retry test");
  const chat = await createConversation("retry test", space.id);
  try {
    await appendMessage(chat.id, { role: "user", content: "q" });
    const failed = await appendMessage(chat.id, { role: "assistant", content: "", status: "error" });
    await appendMessage(chat.id, { role: "assistant", content: "done" }, [failed.id]);
    expect((await getConversation(chat.id))?.messages.map((m) => m.content)).toEqual(["q", "done"]);
  } finally {
    await deleteConversation(chat.id);
    await deleteSpace(space.id, async () => {});
  }
});
