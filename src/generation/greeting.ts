// "hi" or "thanks" on its own is not a question about the files. Searching for it finds
// nothing and answers with a refusal, so these get a short fixed reply instead (no model call).

const GREETING = /^(?:hi+|hello+|hey+|heya|namaste|good (?:morning|afternoon|evening))(?: (?:there|everyone|all))?$/;
const THANKS = /^(?:(?:ok|okay|great|perfect) )?(?:thanks|thank you|thankyou|thx|ty|cheers)(?: (?:a lot|so much|very much|again))?$/;

export const GREETING_REPLY = "Hello! Ask me anything about the files in this Space.";
export const THANKS_REPLY = "You're welcome! Ask me if you need anything else from your files.";

/** The fixed reply when the whole message is a greeting or thanks; null for anything else
 * ("hi, how many vacation days do I get?" is a question). */
export function smallTalkReply(message: string): string | null {
  const words = message.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (GREETING.test(words)) return GREETING_REPLY;
  if (THANKS.test(words)) return THANKS_REPLY;
  return null;
}
