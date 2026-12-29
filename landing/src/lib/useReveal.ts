import { useEffect, useState } from "react";
import { reducedMotion } from "./glyphs";

// Same pacing as the app's streaming reveal (web/src/lib/answerReveal.ts).
const FRAME_MS = 40;
const CHARACTERS_PER_SECOND = 60;

/**
 * The visible start of `text`, growing at the app's reading pace while `on` is true.
 * Reduced motion shows it whole at once. Calls `onDone` when the whole text is visible.
 */
export function useReveal(text: string, on: boolean, onDone?: () => void) {
  const [count, setCount] = useState(() => (on && !reducedMotion() ? 0 : text.length));

  useEffect(() => {
    if (!on) return;
    if (reducedMotion()) {
      setCount(text.length);
      onDone?.();
      return;
    }
    const start = performance.now();
    setCount(0);
    const timer = setInterval(() => {
      const next = Math.min(text.length, Math.round(((performance.now() - start) * CHARACTERS_PER_SECOND) / 1000));
      setCount(next);
      if (next === text.length) {
        clearInterval(timer);
        onDone?.();
      }
    }, FRAME_MS);
    return () => clearInterval(timer);
    // onDone is read when the reveal ends; a new function each render must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, on]);

  // Never cut a UTF-16 surrogate pair in half.
  const end = (text.codePointAt(count - 1) ?? 0) > 0xffff ? count + 1 : count;
  return text.slice(0, end);
}
