import { describe, expect, it } from "vitest";
import { GREETING_REPLY, smallTalkReply, THANKS_REPLY } from "../src/generation/greeting.js";

describe("smallTalkReply", () => {
  it.each(["hi", "Hi!", "hiii", "Hello there", "hey 👋", "Good morning.", "Namaste"])("greets back: %s", (message) => {
    expect(smallTalkReply(message)).toBe(GREETING_REPLY);
  });

  it.each(["thanks", "Thank you so much!", "ok thanks", "thx 🙏"])("accepts thanks: %s", (message) => {
    expect(smallTalkReply(message)).toBe(THANKS_REPLY);
  });

  it.each([
    "hi, how many vacation days do I get?",
    "thanks, and what about sick leave?",
    "Who is Hello Kitty?",
    "What does the thank you letter say?",
    "ok",
    "?",
    "",
  ])("leaves everything else to retrieval: %s", (message) => {
    expect(smallTalkReply(message)).toBeNull();
  });
});
