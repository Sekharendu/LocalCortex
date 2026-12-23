import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { buildArt, type Art } from "../lib/asciiArt";
import { DENSITY_RAMP, SCRAMBLE_RAMP, reducedMotion } from "../lib/glyphs";

export type AsciiCell = { x: number; y: number; ch: string; lum: number; star: boolean };
export type AsciiHandle = { snapshot: () => { cells: AsciiCell[]; font: string; cellH: number } };

type Theme = { ink: string; accent: string; accent2: string; dim: number };
const THEMES: Record<"paper" | "dark", Theme> = {
  paper: { ink: "18,19,22", accent: "138,106,34", accent2: "90,92,140", dim: 0.08 },
  dark: { ink: "236,237,240", accent: "251,230,180", accent2: "223,225,255", dim: 0.1 },
};

type Pulse = { c: number; r: number; t0: number; passage: number };

/**
 * ASCII rendering of the hero picture. Intro: a shock front spreads from the star's head and
 * reveals the picture. Idle: the tail streams. Pointer: every move, click or tap sends a pulse from the pointer
 * that lights the nearest line of text on the page, a question finding its passage.
 */
export function AsciiCanvas({
  theme = "paper",
  fontSize = 13,
  intro = true,
  className,
  handle,
}: {
  theme?: "paper" | "dark";
  fontSize?: number;
  intro?: boolean;
  className?: string;
  handle?: Ref<AsciiHandle>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ art: Art | null; cw: number; ch: number; font: string; t0: number; skip: boolean; pulses: Pulse[]; lit: Map<number, number>; lastPulse: number; visible: boolean }>({
    art: null,
    cw: 8,
    ch: 14,
    font: "",
    t0: 0,
    skip: !intro,
    pulses: [],
    lit: new Map(),
    lastPulse: 0,
    visible: true,
  });

  useImperativeHandle(handle, () => ({
    snapshot: () => {
      const s = state.current;
      const out: AsciiCell[] = [];
      const art = s.art;
      if (!art) return { cells: out, font: s.font, cellH: s.ch };
      for (let r = 0; r < art.rows; r++)
        for (let c = 0; c < art.cols; c++) {
          const l = art.lum[r * art.cols + c];
          if (l < 0.07) continue;
          const ch = DENSITY_RAMP[Math.min(DENSITY_RAMP.length - 1, Math.floor(l * DENSITY_RAMP.length))];
          if (ch === " ") continue;
          out.push({ x: c * s.cw, y: r * s.ch + s.ch * 0.8, ch, lum: l, star: art.flow[r * art.cols + c] >= 0 });
        }
      return { cells: out, font: s.font, cellH: s.ch };
    },
  }));

  useEffect(() => {
    const cv = canvasRef.current!;
    const g = cv.getContext("2d")!;
    const th = THEMES[theme];
    const s = state.current;
    const rm = reducedMotion();
    let raf = 0;
    // While the loader covers the page the intro must not run: it would play
    // half-hidden, then again when the sheet lifts.
    let waiting = document.documentElement.classList.contains("ld");

    const measure = () => {
      const rect = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(rect.width * dpr);
      cv.height = Math.round(rect.height * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const fs = rect.width < 480 ? Math.max(9, fontSize - 3) : fontSize;
      s.font = `500 ${fs}px "IBM Plex Mono", monospace`;
      g.font = s.font;
      s.cw = g.measureText("M").width;
      s.ch = fs * 1.22;
      s.art = buildArt(rect.width, rect.height, s.cw, s.ch);
    };

    const draw = (now: number) => {
      const art = s.art;
      if (!art) return;
      const w = cv.width;
      const h = cv.height;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      if (waiting && !s.skip && !rm) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = s.font;
      g.textBaseline = "alphabetic";
      const t = (now - s.t0) / 1000;
      const introDur = 1.7;
      const maxR = Math.hypot(art.cols, art.rows * 1.8);
      const front = s.skip || rm ? Infinity : (Math.min(1, t / introDur) ** 0.8) * maxR;
      s.pulses = s.pulses.filter((p) => now - p.t0 < 1400);

      for (let r = 0; r < art.rows; r++) {
        for (let c = 0; c < art.cols; c++) {
          const i = r * art.cols + c;
          let l = art.lum[i];
          const fl = art.flow[i];
          const d = Math.hypot(c - art.head.c, (r - art.head.r) * 1.8);
          let glyph = "";
          let col = th.ink;
          let alpha = 1;

          if (d > front) continue; // not revealed yet
          const band = front - d;
          if (band < 2.2 && front !== Infinity) {
            // the shock front: a broken ring of scramble glyphs in the accent
            if (Math.random() < 0.55) continue;
            glyph = SCRAMBLE_RAMP[(Math.random() * SCRAMBLE_RAMP.length) | 0];
            col = th.accent;
          } else {
            if (fl >= 0 && !rm) {
              // the tail streams away from the head
              l *= 0.72 + 0.28 * Math.sin(fl * 22 - t * 4.2);
              col = fl < 0.55 ? th.accent : th.accent2;
            }
            if (l < 0.07) continue;
            glyph = DENSITY_RAMP[Math.min(DENSITY_RAMP.length - 1, Math.floor(l * DENSITY_RAMP.length))];
            alpha = th.dim + (1 - th.dim) * Math.min(1, l * 1.15);
            for (const p of s.pulses) {
              const pr = ((now - p.t0) / 1400) * 26;
              const pd = Math.hypot(c - p.c, (r - p.r) * 1.8);
              if (Math.abs(pd - pr) < 1.1) {
                glyph = SCRAMBLE_RAMP[(Math.random() * SCRAMBLE_RAMP.length) | 0];
                col = th.accent;
                alpha = Math.max(alpha, 0.85 * (1 - pr / 26));
              }
            }
          }
          if (!glyph || glyph === " ") continue;
          g.fillStyle = `rgba(${col},${alpha})`;
          g.fillText(glyph, c * s.cw, r * s.ch + s.ch * 0.8);
        }
      }

      // Lit passages: the line a pulse found glows in the accent, then fades.
      for (const [pi, t1] of s.lit) {
        const age = (now - t1) / 1600;
        if (age > 1) {
          s.lit.delete(pi);
          continue;
        }
        const p = art.passages[pi];
        const a = age < 0.15 ? age / 0.15 : 1 - (age - 0.15) / 0.85;
        g.fillStyle = `rgba(${th.accent},${0.9 * a})`;
        const k = Math.floor((p.c1 - p.c0) * Math.min(1, age * 3));
        for (let c = p.c0; c <= p.c0 + k; c++) g.fillText("=", c * s.cw, p.row * s.ch + s.ch * 0.8);
      }
    };

    const loop = (now: number) => {
      if (s.visible) draw(now);
      raf = requestAnimationFrame(loop);
    };

    const ro = new ResizeObserver(() => {
      measure();
      if (rm) draw(performance.now());
    });
    ro.observe(cv);
    measure();
    document.fonts?.ready.then(() => {
      measure();
      if (rm) draw(performance.now());
    });
    s.t0 = performance.now();

    const io = new IntersectionObserver(([e]) => (s.visible = e.isIntersecting));
    io.observe(cv);

    const pulse = (e: PointerEvent) => {
      const art = s.art;
      const now = performance.now();
      // Moves are throttled; a click or tap always answers.
      if (!art || (e.type === "pointermove" && now - s.lastPulse < 520)) return;
      s.lastPulse = now;
      const rect = cv.getBoundingClientRect();
      const c = (e.clientX - rect.left) / s.cw;
      const r = (e.clientY - rect.top) / s.ch;
      let best = 0;
      let bd = Infinity;
      art.passages.forEach((p, i) => {
        const d = Math.abs(p.row - r) + Math.max(0, p.c0 - c, c - p.c1) * 0.3;
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      s.pulses.push({ c, r, t0: now, passage: best });
      s.lit.set(best, now);
    };
    const skip = () => (s.skip = true);
    // The intro starts once, as the loader begins to lift (lc:lift), or on
    // lc:loaded if the lift event was missed. Never restarted.
    const onLoaded = () => {
      if (!waiting) return;
      waiting = false;
      s.t0 = performance.now();
    };
    window.addEventListener("lc:lift", onLoaded);
    window.addEventListener("lc:loaded", onLoaded);
    cv.addEventListener("pointermove", pulse);
    cv.addEventListener("pointerdown", pulse);
    window.addEventListener("wheel", skip, { once: true, passive: true });
    window.addEventListener("keydown", skip, { once: true });
    window.addEventListener("touchstart", skip, { once: true, passive: true });

    if (rm) draw(performance.now());
    else raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      cv.removeEventListener("pointermove", pulse);
      cv.removeEventListener("pointerdown", pulse);
      window.removeEventListener("lc:lift", onLoaded);
      window.removeEventListener("lc:loaded", onLoaded);
      window.removeEventListener("wheel", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("touchstart", skip);
    };
  }, [theme, fontSize]);

  return <canvas ref={canvasRef} className={className} aria-hidden />;
}
