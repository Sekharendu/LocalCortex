import { useRef, useState, type ReactNode } from "react";
import { useInView } from "motion/react";
import { ODO_RAMP, SCRAMBLE_RAMP, reducedMotion, runDecode } from "../lib/glyphs";
import { gsap, useGSAP } from "../lib/gsap";

/**
 * Label that scrambles through the glyph ramp when the link or button around it is hovered or
 * focused, so the whole target reacts and not only the letters. Its width is locked for the run so
 * nothing shifts, and a run always finishes: re-entering mid-way doesn't restart it.
 */
export function Scramble({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(
    (_, contextSafe) => {
      const el = ref.current;
      const host = el?.closest<HTMLElement>("a, button") ?? el;
      if (!el || !host || !contextSafe) return;
      let tween: gsap.core.Tween | undefined;
      const play = contextSafe(() => {
        if (reducedMotion() || tween?.isActive()) return;
        el.style.width = `${el.getBoundingClientRect().width}px`;
        tween = gsap.to(el, {
          duration: 0.48,
          ease: "none",
          scrambleText: { text, chars: SCRAMBLE_RAMP, revealDelay: 0.08, speed: 0.6 },
          onComplete: () => void (el.style.width = ""),
        });
      });
      const onFocus = () => host.matches(":focus-visible") && play();
      host.addEventListener("pointerenter", play);
      host.addEventListener("focus", onFocus);
      return () => {
        host.removeEventListener("pointerenter", play);
        host.removeEventListener("focus", onFocus);
      };
    },
    { scope: ref, dependencies: [text] },
  );
  return (
    <>
      <span ref={ref} className={`scramble ${className ?? ""}`} aria-hidden>
        {text}
      </span>
      <span className="sr">{text}</span>
    </>
  );
}

/** Text that decodes once when it scrolls into view. */
export function Decode({ text, className, ms = 900, as: Tag = "span" }: { text: string; className?: string; ms?: number; as?: "span" | "div" }) {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const [shown, setShown] = useState(reducedMotion() ? text : text.replace(/\S/g, " "));
  useGSAP(
    () => {
      if (inView) runDecode(setShown, text, ms, 45);
    },
    { dependencies: [inView, text, ms], scope: ref, revertOnUpdate: true },
  );
  return (
    <Tag ref={ref as never} className={className} aria-label={text}>
      <span aria-hidden>{shown}</span>
    </Tag>
  );
}

/**
 * One frame of the odometer roll at time t: each rolling character cycles ODO_RAMP for `per`
 * seconds, starting `stagger` seconds after its left neighbour; before its turn it shows `idle`.
 */
export function rollFrame(value: string, t: number, per: number, stagger: number, rolls: (c: string) => boolean, idle: string) {
  return [...value].map((c, i) => {
    const local = t - i * stagger;
    if (!rolls(c) || local >= per) return c;
    if (local < 0) return idle;
    return ODO_RAMP[Math.floor((local / per) * ODO_RAMP.length * 2) % ODO_RAMP.length] || idle;
  });
}

/**
 * Odometer: each character that changes cycles the density ramp before it lands,
 * left to right with a stagger. Non-digits ("/", "%", ",", ".") land with their neighbours.
 * It starts once above the bottom 18% of the screen; pinned sections pass margin "0px", since they never scroll there.
 */
export function Odometer({ value, className, delay = 0, margin = "0px 0px -18% 0px" }: { value: string; className?: string; delay?: number; margin?: "0px" | "0px 0px -18% 0px" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin });
  const [chars, setChars] = useState<string[]>(() => (reducedMotion() ? [...value] : [...value].map((c) => (/\d/.test(c) ? "0" : c))));
  useGSAP(
    () => {
      if (!inView || reducedMotion()) return;
      // One linear tween over the whole roll; each digit reads its own staggered window from it.
      const per = 0.52;
      const stagger = 0.09;
      const clock = { t: 0 };
      gsap.to(clock, {
        t: per + stagger * (value.length - 1),
        duration: per + stagger * (value.length - 1),
        delay: delay / 1000,
        ease: "none",
        onUpdate: () => setChars(rollFrame(value, clock.t, per, stagger, (c) => /\d/.test(c), "0")),
        onComplete: () => setChars([...value]),
      });
    },
    { dependencies: [inView, value, delay], scope: ref, revertOnUpdate: true },
  );
  return (
    <span ref={ref} className={`odo ${className ?? ""}`} aria-label={value}>
      {chars.map((c, i) => (
        <span key={i} aria-hidden className="odo-ch">
          {c === " " ? " " : c}
        </span>
      ))}
    </span>
  );
}

/** Command line that types itself once in view, with a blinking block cursor. */
export function Typewriter({ text, className, speed = 38 }: { text: string; className?: string; speed?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.8 });
  const [n, setN] = useState(reducedMotion() ? text.length : 0);
  useGSAP(
    () => {
      if (!inView || reducedMotion()) return;
      const typed = { n: 0 };
      gsap.to(typed, {
        n: text.length,
        duration: (text.length * speed) / 1000,
        ease: "none",
        snap: { n: 1 },
        onUpdate: () => setN(typed.n),
      });
    },
    { dependencies: [inView, text, speed], scope: ref, revertOnUpdate: true },
  );
  return (
    <span ref={ref} className={className} aria-label={text}>
      <span aria-hidden>{text.slice(0, n)}</span>
      <span className="cursor" aria-hidden />
    </span>
  );
}

/** "//01 TITLE ............ [ TAG ]" with the rule drawing in. */
export function SectionHead({ n, title, tag }: { n: string; title: string; tag?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 1 });
  return (
    <div ref={ref} className={`sec-head ${inView ? "in" : ""}`}>
      <span className="sec-n">//{n}</span>
      <Decode text={title.toUpperCase()} className="sec-title" ms={700} />
      <span className="sec-rule" />
      {tag ? <span className="sec-tag">[ {tag} ]</span> : null}
    </div>
  );
}

/**
 * SVG text that rolls in like the Odometer once `on` turns true: every letter cycles the ramp
 * and lands, left to right. Blank until then. Renders a plain string (fits inside <text>/<tspan>).
 */
export function RollText({ text, on }: { text: string; on: boolean }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? text : ""));
  const per = 0.42;
  const stagger = 0.045;
  useGSAP(
    () => {
      if (!on) return setShown(reducedMotion() ? text : "");
      if (reducedMotion()) return setShown(text);
      const clock = { t: 0 };
      const total = per + stagger * (text.length - 1);
      gsap.to(clock, {
        t: total,
        duration: total,
        ease: "none",
        onUpdate: () => setShown(rollFrame(text, clock.t, per, stagger, (c) => c !== " ", " ").join("")),
        onComplete: () => setShown(text),
      });
    },
    { dependencies: [on, text], revertOnUpdate: true },
  );
  return <>{shown}</>;
}
