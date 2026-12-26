import { describe, expect, test } from "vitest";
import { startTurn, withUnsavedQuestion } from "../web/src/lib/turn.js";
import type { Message } from "../web/src/types.js";

const msg = (id: string, role: Message["role"], content: string, status: Message["status"] = null): Message => ({
  id, role, content, status, citations: null, model: null, failedReason: null, createdAt: "2026-01-01T00:00:00Z",
});
const ids = (messages: Message[]) => messages.map((m) => m.id);
const done = [msg("1", "user", "a"), msg("2", "assistant", "A")];
const failed = [...done, msg("3", "user", "b"), msg("4", "assistant", "", "error")];

describe("startTurn", () => {
  test("a new question goes at the end", () => {
    expect(ids(startTurn(done, msg("new", "user", "b"), false).messages)).toEqual(["1", "2", "new"]);
  });
  test("a retry drops the failed answer and adds no second question", () => {
    expect(ids(startTurn(failed, msg("new", "user", "b"), true).messages)).toEqual(["1", "2", "3"]);
  });
  test("a retry never drops a complete answer", () => {
    expect(ids(startTurn(done, msg("new", "user", "a"), true).messages)).toEqual(["1", "2", "new"]);
  });
});

describe("withUnsavedQuestion", () => {
  test("keeps a question the server never saved, even one asked before", () => {
    const question = msg("new", "user", "a");
    const { earlierIds } = startTurn(done, question, false);
    expect(ids(withUnsavedQuestion(done, question, earlierIds))).toEqual(["1", "2", "new"]);
  });
  test("adds nothing when the server has the question, new or retried", () => {
    const question = msg("new", "user", "b");
    expect(ids(withUnsavedQuestion(failed, question, startTurn(done, question, false).earlierIds))).toEqual(ids(failed));
    expect(ids(withUnsavedQuestion(failed, question, startTurn(failed, question, true).earlierIds))).toEqual(ids(failed));
  });
});
