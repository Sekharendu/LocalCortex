import type { Citation } from "../types.js";

// The server reports a failure after streaming has started as a trailing footer, since
// the status code is already sent. Split it off so it shows as an error, not answer text.
const FOOTER_RE = /\n\n\[generation error: ([\s\S]*)\]$/;
const FOOTER_START = "\n\n[generation error: ";

/** Hold a possible error footer until EOF, including a marker split across reads. */
export function streamingAnswerText(text: string): string {
  const footer = text.lastIndexOf(FOOTER_START);
  if (footer !== -1) return text.slice(0, footer);
  for (let length = FOOTER_START.length - 1; length > 0; length--) {
    if (text.endsWith(FOOTER_START.slice(0, length))) return text.slice(0, -length);
  }
  return text;
}

export function splitErrorFooter(text: string): { text: string; error: string | null } {
  const m = FOOTER_RE.exec(text);
  return m ? { text: text.slice(0, m.index), error: m[1] } : { text, error: null };
}

// The server's answer errors carry a hint in brackets ("… returned HTTP 429 (…)"). For the
// refusals a user can act on, show the plain sentence instead of the HTTP details.
const FRIENDLY_ERRORS: [RegExp, string][] = [
  [/free Cloudflare answer allowance is used up/i, "Today's free answer allowance is used up for everyone. Answers resume once it frees up, within 24 hours."],
  [/24-hour usage limit is used up/i, "Your 24-hour usage limit is used up. Usage in the sidebar shows when it frees up."],
  [/Cloudflare is busy/i, "Cloudflare is busy right now. Try again shortly."],
];

export function friendlyError(text: string): string {
  return FRIENDLY_ERRORS.find(([re]) => re.test(text))?.[1] ?? text;
}

export function citationLabel(c: Citation): string {
  const name = c.source.split(/[\\/]/).pop() || c.source;
  return c.page !== undefined ? `${name} · p.${c.page}` : name;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}
