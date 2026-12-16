import { gsap } from "./gsap";

// Glyph ramps shared by every ASCII effect on the page.
export const SCRAMBLE_RAMP = "/\\|_-=+<>[]{}#*:";
export const ODO_RAMP = " .:-=+*#";
export const DENSITY_RAMP = " .,:;-=+*#%@";

export const reducedMotion = () => document.documentElement.classList.contains("rm");

export function randomGlyph(ramp = SCRAMBLE_RAMP) {
  return ramp[(Math.random() * ramp.length) | 0];
}

/**
 * One frame of a left-to-right decode: characters resolve once k passes their slot.
 * k runs 0 → 1 over the effect; spaces stay spaces so word shapes hold.
 */
export function decodeFrame(target: string, k: number) {
  let out = "";
  const len = Math.max(1, target.length);
  for (let i = 0; i < target.length; i++) {
    const ch = target[i];
    if (ch === " " || k > 0.2 + (0.8 * i) / len) out += ch;
    else out += randomGlyph();
  }
  return out;
}

/**
 * Runs a decode as a GSAP tween (one shared ticker, paused with the page) on a setter;
 * glyphs re-roll at most every `step` ms. Returns a cancel function.
 */
export function runDecode(set: (s: string) => void, target: string, ms = 480, step = 50) {
  if (reducedMotion()) {
    set(target);
    return () => {};
  }
  let last = -Infinity;
  const p = { k: 0 };
  const tw = gsap.to(p, {
    k: 1,
    duration: ms / 1000,
    ease: "none",
    onUpdate: () => {
      const now = tw.time() * 1000;
      if (now - last < step) return;
      last = now;
      set(decodeFrame(target, p.k));
    },
    onComplete: () => set(target),
  });
  return () => tw.kill();
}
