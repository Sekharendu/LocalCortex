import type { Message } from "../types.js";

const lastQuestionIndex = (messages: Message[]) => messages.map((m) => m.role).lastIndexOf("user");

/**
 * The messages to show while a question is being answered, and the ids of those that came
 * before it. A retry reuses the question already there and drops its failed answer; the
 * server applies the same rule (failedTurn in src/conversationStore.ts).
 */
export function startTurn(messages: Message[], question: Message, retry: boolean): { messages: Message[]; earlierIds: Set<string> } {
  const at = lastQuestionIndex(messages);
  const reuse =
    retry &&
    at >= 0 &&
    messages[at].content === question.content &&
    messages.slice(at + 1).every((m) => m.status !== null);
  return {
    messages: reuse ? messages.slice(0, at + 1) : [...messages, question],
    earlierIds: new Set((reuse ? messages.slice(0, at) : messages).map((m) => m.id)),
  };
}

/**
 * The server's messages, plus the question when it never got that far (the API was down, or
 * the chat was busy). Without it, Retry would send the question before it.
 */
export function withUnsavedQuestion(saved: Message[], question: Message, earlierIds: Set<string>): Message[] {
  const last = saved[lastQuestionIndex(saved)];
  return last && last.content === question.content && !earlierIds.has(last.id) ? saved : [...saved, question];
}
