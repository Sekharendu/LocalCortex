/** Checks and formatting for HTTP input and output, shared by the routes and the MCP server. */

/** Longer questions leave no room for document text in the model's window. */
export const MAX_QUESTION_CHARS = 8_000;
export const MAX_TOP_K = 50;

/** Why `value` can't be used as a question, or null when it can. */
export function questionProblem(value: unknown, field: string): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return `${field} is required and must be a non-empty string`;
  if (value.length > MAX_QUESTION_CHARS) {
    return `${field} is too long (${value.length.toLocaleString("en-US")} characters, the limit is ${MAX_QUESTION_CHARS.toLocaleString("en-US")})`;
  }
  // Postgres can't store it.
  if (value.includes("\0")) return `${field} contains a NUL character`;
  return null;
}

/** Why the search options can't be used, or null when they can (missing ones are fine). */
export function searchOptionProblem(options: { topK?: unknown; scoreThreshold?: unknown }): string | null {
  const { topK, scoreThreshold } = options;
  if (topK !== undefined && !(Number.isInteger(topK) && (topK as number) >= 1 && (topK as number) <= MAX_TOP_K)) {
    return `topK must be a whole number from 1 to ${MAX_TOP_K}`;
  }
  if (scoreThreshold !== undefined && !(typeof scoreThreshold === "number" && scoreThreshold >= 0 && scoreThreshold <= 1)) {
    return "scoreThreshold must be a number from 0 to 1";
  }
  return null;
}

/** JSON that is safe in a header: Node refuses characters outside Latin-1, so they are escaped. */
export function headerJson(value: unknown): string {
  return JSON.stringify(value).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The start of `text`, at most `max` long, without cutting an emoji or accented letter in half. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = 0;
  // Segment only the start: a title may be cut from a whole message.
  for (const { index, segment } of graphemes.segment(text.slice(0, max + 64))) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
}
