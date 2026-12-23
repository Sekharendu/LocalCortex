import { useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { RollText, SectionHead } from "../components/Text";
import { CHECKPOINTS, GARAGE, PIT, WAYPOINTS, type Checkpoint } from "../data/race";
import { inspected } from "../data/facts";
import { ScrollTrigger, gsap, useGSAP } from "../lib/gsap";
import { reducedMotion } from "../lib/glyphs";

/** Phones start with every step closed; the reduced-motion list on a wide screen starts open. */
const PHONE = "(max-width: 860px)";

function Step({ name, value, why, children }: { name: string; value: string; why: string; children?: ReactNode }) {
  const [startOpen] = useState(() => !window.matchMedia(PHONE).matches);
  return (
    <details
      className="rl-step"
      open={startOpen}
      onToggle={(e) => {
        // The page below moved, so scroll-driven sections need their positions again.
        if (e.currentTarget.offsetParent) ScrollTrigger.refresh(true);
      }}
    >
      <summary>
        <h3>{name}</h3>
        <p className="rl-value">{value}</p>
      </summary>
      <p className="rl-why">{why}</p>
      {children}
    </details>
  );
}

type Pt = { x: number; y: number };

/** Smooth curve through the points (Catmull-Rom turned into cubic Béziers). */
function curve(pts: Pt[]) {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x} ${p2.y}`;
  }
  return d;
}

const MAIN_PTS: Pt[] = CHECKPOINTS.flatMap((c) => [{ x: c.x, y: c.y }, ...(WAYPOINTS[c.id] ?? [])]);
const GATE = CHECKPOINTS.findIndex((c) => c.id === "gate");
const CAR2_PTS: Pt[] = [...CHECKPOINTS.slice(0, GATE + 1).map((c) => ({ x: c.x, y: c.y })), ...PIT.path];
const PIT_PTS: Pt[] = [{ x: CHECKPOINTS[GATE].x, y: CHECKPOINTS[GATE].y }, ...PIT.path];

const MAIN_D = curve(MAIN_PTS);
const CAR2_D = curve(CAR2_PTS);
const PIT_D = curve(PIT_PTS);

/** Where along a path (0–1) each point sits, by nearest sample. */
function fractions(path: SVGPathElement, pts: Pt[]) {
  const len = path.getTotalLength();
  const N = 800;
  const samples = Array.from({ length: N + 1 }, (_, i) => path.getPointAtLength((len * i) / N));
  return pts.map((p) => {
    let best = 0;
    let bestD = Infinity;
    samples.forEach((s, i) => {
      const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best / N;
  });
}

/** What the pointer is on: a checkpoint, the pit box or the garage. */
type Hover = number | "pit" | "garage" | null;

/** The hover box for a point: its text and where it sits on the 1200×500 track. */
function tipFor(h: Hover) {
  if (h === null) return null;
  const place = (x: number, y: number) => ({
    x,
    y,
    below: y < 250,
    align: x > 930 ? "right" : x < 230 ? "left" : "center",
  });
  if (h === "pit")
    return {
      key: "pit",
      ...place(PIT.box.x, PIT.box.y + 27),
      cloud: false,
      where: "PIT LANE",
      count: "a second question",
      name: `“${PIT.question}”`,
      value: `best match ${PIT.score.toFixed(3)} < 0.63 · waved off`,
      why: `No passage clears the gate, so nothing goes to Cloudflare as context. The reply is the plain refusal: “${PIT.refusal}”`,
      chip: null,
    };
  if (h === "garage")
    return { key: "garage", ...place(150, 470), below: false, cloud: false, where: "YOUR MACHINE", count: "before the start", name: GARAGE.name, value: GARAGE.value, why: GARAGE.why, chip: null };
  const c = CHECKPOINTS[h];
  return {
    key: c.id,
    ...place(c.x, c.y),
    cloud: c.zone === "cloud",
    where: c.zone === "cloud" ? "CLOUDFLARE" : "YOUR MACHINE",
    count: `${String(h + 1).padStart(2, "0")} / ${CHECKPOINTS.length}`,
    name: c.name,
    value: c.value,
    why: c.id === "finish" ? `${c.why} The answer: “${inspected.answer}”` : c.why,
    chip: c.id === "finish" ? inspected.source : null,
  };
}

const LABEL_OFF: Record<Checkpoint["side"], { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  t: { dx: 0, dy: -22, anchor: "middle" },
  b: { dx: 0, dy: 32, anchor: "middle" },
  l: { dx: -20, dy: 5, anchor: "end" },
  r: { dx: 20, dy: 5, anchor: "start" },
};

const DESKTOP_MOTION = "(min-width: 861px) and (prefers-reduced-motion: no-preference)";

/**
 * //04 — one question driven around the route it really takes. Scroll drives the car; the track
 * lays itself down just ahead of it; checkpoints light as it passes. A second car (an off-topic
 * question) follows and is waved into the pit lane at the gate. Phones and reduced motion get the
 * same route as a list.
 */
export function Race() {
  const ref = useRef<HTMLElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<SVGPathElement>(null);
  const asphaltRef = useRef<SVGPathElement>(null);
  const litRef = useRef<SVGPathElement>(null);
  const car2PathRef = useRef<SVGPathElement>(null);
  const pitAsphaltRef = useRef<SVGPathElement>(null);
  const pitLitRef = useRef<SVGPathElement>(null);
  const car1Ref = useRef<SVGGElement>(null);
  const car2Ref = useRef<SVGGElement>(null);
  const cloudRef = useRef<SVGGElement>(null);

  const [passed, setPassed] = useState(-1);
  const [hover, setHover] = useState<Hover>(null);
  const [pitOpen, setPitOpen] = useState(false);
  const [started, setStarted] = useState(false);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(DESKTOP_MOTION, () => {
        const main = mainRef.current!;
        const car2Path = car2PathRef.current!;
        const len1 = main.getTotalLength();
        const len2 = car2Path.getTotalLength();
        const cpFrac = fractions(main, CHECKPOINTS);
        const gateFrac2 = fractions(car2Path, [CHECKPOINTS[GATE]])[0];
        const cloudFrom = cpFrac[CHECKPOINTS.findIndex((c) => c.zone === "cloud")];

        // Values written every frame go through quickSetters.
        const c1x = gsap.quickSetter(car1Ref.current!, "x");
        const c1y = gsap.quickSetter(car1Ref.current!, "y");
        const c2x = gsap.quickSetter(car2Ref.current!, "x");
        const c2y = gsap.quickSetter(car2Ref.current!, "y");
        const cloudA = gsap.quickSetter(cloudRef.current!, "opacity");

        let lastPassed = -2;
        let lastPit = false;
        const mark = (n: number) => {
          if (n !== lastPassed) {
            lastPassed = n;
            setPassed(n);
          }
        };
        const pit = (on: boolean) => {
          if (on !== lastPit) {
            lastPit = on;
            setPitOpen(on);
          }
        };

        let running = false;
        const s1 = { p: 0 };
        const s2 = { p: 0 };
        const render1 = () => {
          const p = s1.p;
          const pt = main.getPointAtLength(len1 * p);
          c1x(pt.x);
          c1y(pt.y);
          gsap.set(asphaltRef.current, { drawSVG: `0% ${Math.min(100, (p + 0.08) * 100)}%` });
          gsap.set(litRef.current, { drawSVG: `0% ${p * 100}%` });
          cloudA(gsap.utils.clamp(0.25, 1, gsap.utils.mapRange(cloudFrom - 0.12, cloudFrom, 0.25, 1, p)));
          let n = -1;
          cpFrac.forEach((f, i) => {
            if (p >= f - 0.004) n = i;
          });
          if (running) mark(n);
        };
        const render2 = () => {
          const p = s2.p;
          const pt = car2Path.getPointAtLength(len2 * p);
          c2x(pt.x);
          c2y(pt.y);
          gsap.set(car2Ref.current, { autoAlpha: p > 0 ? 1 : 0 });
          const beyond = gsap.utils.clamp(0, 1, (p - gateFrac2) / (1 - gateFrac2));
          gsap.set(pitAsphaltRef.current, { drawSVG: `0% ${Math.min(100, (beyond + 0.25) * 100) * (p > gateFrac2 - 0.08 ? 1 : 0)}%` });
          gsap.set(pitLitRef.current, { drawSVG: `0% ${beyond * 100}%` });
          pit(beyond >= 0.98);
          if (p === 0) render1();
        };

        // One timeline scrubbed by scroll while the track is pinned: a beat at the start, the lap,
        // then the second car. Checkpoints and the PIT box appear as the cars reach them, and hide
        // again when you scroll back past them.
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: pinRef.current,
            start: "center center",
            end: "+=360%",
            pin: true,
            scrub: 0.6,
            anticipatePin: 1,
          },
        });
        tl.to({}, { duration: 0.6 })
          .to(s1, { p: 1, duration: 11, onUpdate: render1 })
          .to({}, { duration: 0.8 })
          .to(s2, { p: 1, duration: 3.6, onUpdate: render2 })
          .to({}, { duration: 0.6 });

        running = true;
        setStarted(true);
        render1();
        gsap.set(car2Ref.current, { autoAlpha: 0 });
        gsap.set([pitAsphaltRef.current, pitLitRef.current], { drawSVG: "0% 0%" });

        return () => {
          setPassed(-1);
          setPitOpen(false);
          setStarted(false);
        };
      });
    },
    { scope: ref },
  );

  const tip = tipFor(hover);
  const hoverProps = (h: Exclude<Hover, null>) => ({
    onMouseEnter: () => setHover(h),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(h),
    onBlur: () => setHover(null),
    onClick: () => setHover(h),
    tabIndex: 0,
  });

  const cloudBox = useMemo(() => ({ x: 790, y: 40, w: 390, h: 440 }), []);

  return (
    <section ref={ref} id="race" className="sheet dark sheet-up race" data-theme="dark">
      <div ref={pinRef} className="race-pin">
        <div className="wrap race-wrap">
          <SectionHead n="04" title="Follow one answer" tag="THE ROUTE OF A QUESTION" />

          <div className="race-stage" onMouseLeave={() => setHover(null)}>
            <svg className="race-svg" viewBox="0 0 1200 500" role="img" aria-label="The route a question takes, from your machine to Cloudflare and back">
              <defs>
                <linearGradient id="lit-grad" x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0" stopColor="#fbe6b4" />
                  <stop offset="1" stopColor="#dfe1ff" />
                </linearGradient>
              </defs>

              <text className="zone-label" x="24" y="36">
                YOUR MACHINE
              </text>
              <g ref={cloudRef} className="cloud-zone">
                <rect x={cloudBox.x} y={cloudBox.y} width={cloudBox.w} height={cloudBox.h} rx="26" />
                <text className="zone-label cloud" x={cloudBox.x + 20} y={cloudBox.y + 30}>
                  CLOUDFLARE · WORKERS AI
                </text>
              </g>

              <path ref={mainRef} className="track-ghost" d={MAIN_D} />
              <path ref={asphaltRef} className="track-asphalt" d={MAIN_D} />
              <path ref={pitAsphaltRef} className="track-asphalt pit" d={PIT_D} />
              <path ref={litRef} className="track-lit" d={MAIN_D} />
              <path ref={pitLitRef} className="track-lit pit" d={PIT_D} />
              <path ref={car2PathRef} d={CAR2_D} fill="none" stroke="none" />

              <g className={`pit-box hoverable ${pitOpen ? "on" : "hidden"}`} {...(pitOpen ? hoverProps("pit") : {})} role="button" aria-label="Pit lane: a question with no match is refused" transform={`translate(${PIT.box.x} ${PIT.box.y})`}>
                <rect x="-62" y="10" width="124" height="34" rx="8" />
                <text x="0" y="32" textAnchor="middle">
                  <RollText text="PIT · REFUSED" on={pitOpen} />
                </text>
              </g>

              <g className="garage hoverable" {...hoverProps("garage")} role="button" aria-label={`${GARAGE.name}: ${GARAGE.value}`}>
                <text x="24" y="482">
                  ⌂ GARAGE · files indexed earlier · //02
                </text>
              </g>

              {CHECKPOINTS.map((c, i) => {
                const o = LABEL_OFF[c.side];
                const shown = started && i <= passed;
                const state = !shown ? "hidden" : i < passed ? "done" : "now";
                return (
                  <g
                    key={c.id}
                    className={`cp ${state} ${c.zone} ${hover === i ? "hover" : ""}`}
                    transform={`translate(${c.x} ${c.y})`}
                    {...(shown ? hoverProps(i) : {})}
                    aria-hidden={!shown}
                    role="button"
                    aria-label={`${c.name}: ${c.value}`}
                  >
                    <circle className="cp-hit" r="22" />
                    <circle className="cp-dot" r="8" />
                    <text className="cp-label" x={o.dx} y={o.dy} textAnchor={o.anchor}>
                      <tspan className="cp-n">
                        <RollText text={String(i + 1).padStart(2, "0")} on={shown} />
                      </tspan>{" "}
                      <RollText text={c.name} on={shown} />
                    </text>
                  </g>
                );
              })}

              <g ref={car2Ref} className="car car2">
                <circle r="9" />
              </g>
              <g ref={car1Ref} className="car car1" transform={`translate(${CHECKPOINTS[0].x} ${CHECKPOINTS[0].y})`}>
                <circle className="car-glow" r="18" />
                <circle r="9" />
              </g>
            </svg>

            <AnimatePresence>
              {tip ? (
                <motion.div
                  key={tip.key}
                  className={`race-tip ${tip.cloud ? "cloud" : ""} ${tip.below ? "below" : "above"} ${tip.align}`}
                  style={{ left: `${(tip.x / 1200) * 100}%`, top: `${(tip.y / 500) * 100}%` }}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
                  transition={{ duration: 0.2, ease: [0.2, 0.7, 0.1, 1] }}
                  role="tooltip"
                >
                  <div className="rp-top">
                    <span>[ {tip.where} ]</span>
                    <span>{tip.count}</span>
                  </div>
                  <h3 className="rp-name">{tip.name}</h3>
                  <p className="rp-value">{tip.value}</p>
                  <p className="rp-why">{tip.why}</p>
                  {tip.chip ? (
                    <span className="chip">
                      <i className="chip-dot" />
                      {tip.chip}
                    </span>
                  ) : null}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          <p className="race-hint">Hover a checkpoint the car has passed to see what happens there.</p>
          <ol className="race-strip" aria-hidden>
            {CHECKPOINTS.map((c, i) => (
              <li key={c.id} className={`${i <= passed ? "on" : ""} ${c.zone}`}>
                <span>{c.name}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Phones and reduced motion: the same route, top to bottom, everything readable. */}
      <div className="wrap">
        <ol className="race-list">
          <li className="rl-item garage">
            <span className="rl-n">00</span>
            <Step name={GARAGE.name} value={GARAGE.value} why={GARAGE.why} />
          </li>
          {CHECKPOINTS.map((c, i) => (
            <motion.li
              key={c.id}
              className={`rl-item ${c.zone} ${c.zone === "cloud" && CHECKPOINTS[i - 1]?.zone !== "cloud" ? "cloud-first" : ""} ${c.zone === "cloud" && CHECKPOINTS[i + 1]?.zone !== "cloud" ? "cloud-last" : ""}`}
              initial={reducedMotion() ? false : { opacity: 0, x: -10 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.6 }}
              transition={{ duration: 0.5, ease: [0.2, 0.7, 0.1, 1] }}
            >
              <span className="rl-n">{String(i + 1).padStart(2, "0")}</span>
              <Step name={c.name} value={c.value} why={c.why}>
                {c.id === "gate" ? (
                  <div className="rl-pit">
                    <span className="rl-pit-tag">pit lane</span> “{PIT.question}” scores {PIT.score.toFixed(3)} &lt; 0.63, is waved off here and gets the
                    plain refusal.
                  </div>
                ) : null}
              </Step>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
