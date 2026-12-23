import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AsciiCanvas, type AsciiHandle } from "../components/AsciiCanvas";
import { Odometer, SectionHead } from "../components/Text";
import { Hero } from "./Hero";
import { calibrationBins, calibrationMeta, calibrationQuestions, type CalKind } from "../data/calibration";
import { reducedMotion } from "../lib/glyphs";
import { gsap, ScrollTrigger, useGSAP, MOTION } from "../lib/gsap";

const LO = 0.4;
const SPAN = 0.52; // 0.40 → 0.92
const BINS = calibrationBins.length;
const GATE = calibrationMeta.threshold;

type Tile = { qi: number; bin: number; k: number; kind: CalKind };
type Particle = { sx: number; sy: number; ch: string; release: number; tile?: Tile; dx?: number };
type Store = { p: number; highlight: { qi: number; t0: number } | null };

const COLORS: Record<CalKind, string> = { answerable: "251,230,180", nearMiss: "223,225,255", unrelated: "133,135,143" };

function verdict(kind: CalKind, score: number) {
  if (score < GATE) return { text: "refused at the gate", cleared: false };
  if (kind === "nearMiss") return { text: "past the gate · prompt decides", cleared: true };
  return { text: "searched · answered", cleared: true };
}

// Tiles stack per bin: unrelated at the bottom, then near-miss, then answerable.
function buildTiles(): Tile[] {
  const order: CalKind[] = ["unrelated", "nearMiss", "answerable"];
  const tiles: Tile[] = [];
  const height = new Array(BINS).fill(0);
  for (const kind of order)
    calibrationQuestions.forEach((q, qi) => {
      if (q.kind !== kind) return;
      const bin = Math.max(0, Math.min(BINS - 1, Math.floor((q.score - LO) / 0.02 + 1e-9)));
      tiles.push({ qi, bin, k: height[bin]++, kind });
    });
  return tiles;
}

// A fixed shuffle so the replay mixes kinds the same way every visit.
function replayOrder(n: number) {
  const idx = Array.from({ length: n }, (_, i) => i);
  let seed = 7;
  for (let i = n - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const easeIn = (t: number) => t * t * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
// The pour: each tile releases between RELEASE_AT and RELEASE_AT + RELEASE_SPREAD
// and lands FLIGHT later. The replay goes live the moment the last tile lands.
const RELEASE_AT = 0.06;
const RELEASE_SPREAD = 0.28;
const FLIGHT = 0.24;
const POUR_END = RELEASE_AT + RELEASE_SPREAD + FLIGHT;
const liftAt = (p: number) => easeInOut(clamp((p - 0.14) / 0.46));
/** Share of the pinned scroll at which the lifting sheet has cleared the nav bar (where liftAt is about 0.97). */
export const NAV_DARK_FROM = 0.51;

function tileRect(t: Tile, plot: DOMRect | { x: number; y: number; width: number; height: number }) {
  const binW = plot.width / BINS;
  const tw = binW * 0.74;
  const th = Math.min(plot.height / 20, tw * 0.9);
  return { x: plot.x + t.bin * binW + (binW - tw) / 2, y: plot.y + plot.height - (t.k + 1) * th, w: tw, h: th - 2 };
}

function drawTile(g: CanvasRenderingContext2D, t: Tile, r: { x: number; y: number; w: number; h: number }, a: number, hot = false) {
  const c = COLORS[t.kind];
  if (t.kind === "nearMiss") {
    g.strokeStyle = `rgba(${c},${a})`;
    g.lineWidth = 1;
    g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    g.fillStyle = `rgba(${c},${a * 0.18})`;
    g.fillRect(r.x, r.y, r.w, r.h);
  } else {
    g.fillStyle = `rgba(${c},${a * (t.kind === "unrelated" ? 0.8 : 1)})`;
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  if (hot) {
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = 1.5;
    g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  }
}

export function Stage() {
  const rm = useMemo(() => reducedMotion(), []);
  const stageRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const artWrapRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const artRef = useRef<AsciiHandle>(null);
  const store = useRef<Store>({ p: rm ? 1 : 0, highlight: null });
  const tiles = useMemo(buildTiles, []);
  const [live, setLive] = useState(rm);

  useGSAP(
    () => {
    const sticky = stickyRef.current!;
    const sheet = sheetRef.current!;
    const cv = canvasRef.current!;
    const g = cv.getContext("2d")!;
    let particles: Particle[] = [];
    let plot = { x: 0, y: 0, width: 0, height: 0 };
    let font = "";
    let W = 0;
    let H = 0;
    let visible = true;
    // Per-frame writes go through quickSetters (no style strings, no tween per frame).
    const setLift = gsap.quickSetter(sheet, "yPercent");
    const setRadiusL = gsap.quickSetter(sheet, "borderBottomLeftRadius", "px");
    const setRadiusR = gsap.quickSetter(sheet, "borderBottomRightRadius", "px");
    const setArtAlpha = artWrapRef.current ? gsap.quickSetter(artWrapRef.current, "opacity") : () => {};

    const measure = () => {
      const sr = sticky.getBoundingClientRect();
      W = sr.width;
      H = sr.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pr = plotRef.current!.getBoundingClientRect();
      plot = { x: pr.left - sr.left, y: pr.top - sr.top, width: pr.width, height: pr.height };
      if (rm) return;
      // Where the hero's glyphs sit when the sheet is at rest.
      const shot = artRef.current?.snapshot();
      const ar = artWrapRef.current!.getBoundingClientRect();
      const shr = sheet.getBoundingClientRect();
      const ox = ar.left - sr.left;
      const oy = ar.top - shr.top;
      if (!shot || shot.cells.length === 0) return;
      font = shot.font;
      const cells = shot.cells;
      const pick = () => cells[(Math.random() * cells.length) | 0];
      particles = tiles.map((tile) => {
        const c = pick();
        return { sx: ox + c.x, sy: oy + c.y, ch: c.ch, release: RELEASE_AT + Math.random() * RELEASE_SPREAD, tile };
      });
      const dust = Math.min(520, cells.length);
      for (let i = 0; i < dust; i++) {
        const c = pick();
        particles.push({ sx: ox + c.x, sy: oy + c.y, ch: c.ch, release: 0.04 + Math.random() * 0.32, dx: plot.x + Math.random() * plot.width });
      }
    };

    const frame = () => {
      const now = performance.now();
      const p = store.current.p;
      const lift = rm ? 1 : liftAt(p);
      if (!rm) {
        const r = lift > 0.001 ? 28 : 0;
        setLift(-lift * 100);
        setRadiusL(r);
        setRadiusR(r);
        setArtAlpha(1 - clamp((p - 0.05) / 0.22));
      }
      g.clearRect(0, 0, W, H);
      const sheetBottom = H * (1 - lift);
      const hl = store.current.highlight;

      if (rm) {
        for (const t of tiles) drawTile(g, t, tileRect(t, plot), 1, hl?.qi === t.qi);
        return;
      }

      g.font = font;
      for (const pt of particles) {
        const t = clamp((p - pt.release) / FLIGHT);
        if (p < pt.release) continue;
        const liftAtRelease = liftAt(pt.release);
        const x0 = pt.sx;
        const y0 = pt.sy - liftAtRelease * H;
        if (pt.tile) {
          const r = tileRect(pt.tile, plot);
          const tx = r.x + r.w / 2;
          const ty = r.y + r.h / 2;
          if (t >= 1) {
            drawTile(g, pt.tile, r, 1, hl?.qi === pt.tile.qi);
            continue;
          }
          const x = x0 + (tx - x0) * easeInOut(t);
          const y = y0 + (ty - y0) * easeIn(t);
          const onPaper = y < sheetBottom;
          if (t > 0.86) {
            const a = (t - 0.86) / 0.14;
            drawTile(g, pt.tile, r, a);
          }
          g.fillStyle = onPaper ? "rgba(18,19,22,0.9)" : `rgba(${COLORS[pt.tile.kind]},${t > 0.86 ? 1 - (t - 0.86) / 0.14 : 1})`;
          g.fillText(pt.ch, x, y);
        } else {
          const floor = plot.y + plot.height;
          const x = x0 + ((pt.dx ?? x0) - x0) * easeInOut(t);
          const y = y0 + (floor - y0) * easeIn(t);
          const a = t < 0.8 ? 0.75 : 0.75 * (1 - (t - 0.8) / 0.2);
          if (a <= 0.01) continue;
          const onPaper = y < sheetBottom;
          g.fillStyle = onPaper ? `rgba(18,19,22,${a})` : `rgba(163,164,172,${a * 0.7})`;
          g.fillText(pt.ch, x, y);
        }
      }

      // The replayed question drops onto its tile.
      if (hl && p > 0.6) {
        const tile = tiles.find((t) => t.qi === hl.qi);
        if (tile) {
          const r = tileRect(tile, plot);
          const age = (now - hl.t0) / 380;
          if (age < 1) {
            const y = plot.y - 10 + (r.y - plot.y + 10) * easeIn(age);
            g.fillStyle = `rgba(${COLORS[tile.kind]},1)`;
            g.fillRect(r.x, y, r.w, r.h);
          }
        }
      }
    };

    // Fonts change glyph widths: measure once they're ready, and on every resize.
    // The hero canvas rebuilds its art in its own observer; wait a tick so the snapshot is current.
    let alive = true;
    const remeasure = () => {
      gsap.delayedCall(0.02, () => {
        if (!alive) return;
        measure();
        if (rm) frame();
      });
    };
    const ro = new ResizeObserver(remeasure);
    ro.observe(sticky);
    // On phones the plot gives up height when the text above it wraps onto more lines.
    if (plotRef.current) ro.observe(plotRef.current);
    document.fonts?.ready.then(() => {
      if (alive) remeasure();
    });

    const mm = gsap.matchMedia();
    mm.add(MOTION.motion, () => {
      // Scroll progress through the 330vh stage drives the whole pour.
      ScrollTrigger.create({
        trigger: stageRef.current,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          store.current.p = self.progress;
          setLive(self.progress >= POUR_END);
        },
      });
      // Draw on GSAP's ticker, only while the stage is on screen.
      ScrollTrigger.create({
        trigger: stageRef.current,
        start: "top bottom",
        end: "bottom top",
        onToggle: (self) => (visible = self.isActive),
      });
      const tick = () => {
        if (visible) frame();
      };
      gsap.ticker.add(tick);
      return () => gsap.ticker.remove(tick);
    });
    mm.add(MOTION.reduce, () => frame());

    return () => {
      alive = false;
      ro.disconnect();
      mm.revert();
    };
    },
    { scope: stageRef, dependencies: [rm, tiles], revertOnUpdate: true },
  );

  return (
    <section ref={stageRef} className={`stage ${rm ? "stage-static" : ""}`} id="top">
      <div ref={stickyRef} className="stage-sticky">
        <Instrument plotRef={plotRef} live={live} store={store} redraw={rm} />
        <div ref={sheetRef} className="hero-sheet paper" data-theme="paper">
          <Hero artSlot={<div ref={artWrapRef} className="hero-art"><AsciiCanvas handle={artRef} className="hero-canvas" /></div>} />
        </div>
        <canvas ref={canvasRef} className="pour" aria-hidden />
      </div>
    </section>
  );
}

type LogLine = { id: number; q: string; score: number; text: string; cleared: boolean };

function Instrument({ plotRef, live, store, redraw }: { plotRef: React.RefObject<HTMLDivElement | null>; live: boolean; store: React.RefObject<Store>; redraw: boolean }) {
  const order = useMemo(() => replayOrder(calibrationQuestions.length), []);
  const initial = useMemo<LogLine[]>(
    () =>
      redraw
        ? order.slice(0, 6).map((qi, i) => {
            const q = calibrationQuestions[qi];
            return { id: i, q: q.q, score: q.score, ...verdict(q.kind, q.score) };
          })
        : [],
    [order, redraw],
  );
  const [log, setLog] = useState<LogLine[]>(initial);
  const [tally, setTally] = useState(() => (redraw ? { cleared: 139, stopped: 52, n: 191 } : { cleared: 0, stopped: 0, n: 0 }));
  const step = useRef(0);

  // A question at once, then one every 1.15 s while live: a repeating timeline, reverted by useGSAP.
  useGSAP(
    () => {
    if (!live || redraw) return;
    gsap.timeline({ repeat: -1 }).call(() => {
      const i = step.current % order.length;
      if (i === 0 && step.current > 0) setTally({ cleared: 0, stopped: 0, n: 0 });
      const qi = order[i];
      const q = calibrationQuestions[qi];
      const v = verdict(q.kind, q.score);
      step.current += 1;
      store.current.highlight = { qi, t0: performance.now() };
      setLog((l) => [{ id: step.current, q: q.q, score: q.score, ...v }, ...l].slice(0, 6));
      setTally((t) => ({ cleared: t.cleared + (v.cleared ? 1 : 0), stopped: t.stopped + (v.cleared ? 0 : 1), n: t.n + 1 }));
    }, undefined, 0).to({}, { duration: 1.15 });
    },
    { dependencies: [live, order, store, redraw], revertOnUpdate: true },
  );

  const ticks = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const x = (s: number) => `${((s - LO) / SPAN) * 100}%`;

  return (
    <div className="instrument dark" data-theme="dark" id="calibration">
      <div className="wrap inst-grid">
        <div className="inst-main">
          <SectionHead n="01" title="Knows when to say no" tag={`CALIBRATION RUN · ${calibrationMeta.answerable + calibrationMeta.unrelated + calibrationMeta.nearMiss} QUESTIONS`} />
          <h2 className="inst-title">
            It knows when your files <span className="grad-text">don't have the answer.</span>
          </h2>
          <p className="inst-lead">
            Every question is matched against your files first. If nothing scores at least <b>0.63</b>, no passage leaves
            your machine and you get a plain refusal instead of a guess.
          </p>
          <div className="plot-wrap">
            <div className="plot" ref={plotRef}>
              <div className="gate" style={{ left: x(GATE) }}>
                <span className="gate-label">0.63 gate</span>
              </div>
              <span className="zone zone-l">refused</span>
              <span className="zone zone-r">searched</span>
            </div>
            <div className="axis">
              {ticks.map((t) => (
                <span key={t} style={{ left: x(t) }}>
                  {t.toFixed(2)}
                </span>
              ))}
            </div>
            <div className="axis-caption">top match score per question (cosine, nomic-embed-text)</div>
          </div>
          <ul className="legend">
            <li><i className="sw sw-a" /> answerable · {calibrationMeta.answerable} <em>lowest {calibrationMeta.minAnswerable.toFixed(3)}</em></li>
            <li><i className="sw sw-n" /> near-miss · {calibrationMeta.nearMiss} <em>{calibrationMeta.nearMissPastGate} clear the gate, the prompt must refuse them</em></li>
            <li><i className="sw sw-u" /> unrelated · {calibrationMeta.unrelated} <em>highest {calibrationMeta.maxUnrelated.toFixed(3)}</em></li>
          </ul>
        </div>
        <aside className="inst-side">
          <div className="log-head">
            <span>REPLAY</span>
            <span className="dot-live" data-on={live || redraw} /> <span>{redraw ? "recorded" : "live"}</span>
          </div>
          <ol className="log">
            <AnimatePresence initial={false}>
              {log.map((l) => (
                <motion.li
                  key={l.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.2, 0.7, 0.1, 1] }}
                  className={l.cleared ? "ok" : "no"}
                >
                  <span className="log-score">{l.score.toFixed(3)}</span>
                  <span className="log-q">{l.q}</span>
                  <span className="log-v">→ {l.text}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
          <div className="tally">
            <div>
              <Odometer value={String(tally.cleared).padStart(3, "0")} className="tally-n grad-text" margin="0px" />
              <span>cleared the gate</span>
            </div>
            <div className="tally-sep" />
            <div>
              <Odometer value={String(tally.stopped).padStart(3, "0")} className="tally-n" margin="0px" />
              <span>stopped at the gate</span>
            </div>
          </div>
          <p className="inst-src">
            Real scores from <code>{calibrationMeta.file}</code>, Sep 22 2026. Off-topic questions top out at {calibrationMeta.maxUnrelated.toFixed(3)}; answerable ones start at {calibrationMeta.minAnswerable.toFixed(3)}.
          </p>
        </aside>
      </div>
    </div>
  );
}
