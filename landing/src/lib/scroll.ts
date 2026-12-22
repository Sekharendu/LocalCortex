import Lenis from "lenis";
import { gsap, ScrollTrigger } from "./gsap";
import { reducedMotion } from "./glyphs";

let lenis: Lenis | null = null;

/**
 * Smooth scroll (Lenis) driven from GSAP's ticker so ScrollTrigger and Lenis share one clock.
 * Lenis reports every scroll to ScrollTrigger.update. Started from a matchMedia handler,
 * so it is created only when motion is allowed and torn down when that stops matching.
 */
export function startSmoothScroll() {
  if (lenis) return () => {};
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true, autoRaf: false });
  lenis.on("scroll", ScrollTrigger.update);
  const raf = (time: number) => lenis?.raf(time * 1000);
  gsap.ticker.add(raf);
  gsap.ticker.lagSmoothing(0);
  return () => {
    gsap.ticker.remove(raf);
    gsap.ticker.lagSmoothing(500, 33);
    lenis?.destroy();
    lenis = null;
  };
}

export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  // The instrument sits inside the pinned hero, uncovered part-way through its scroll.
  const stage = el.closest<HTMLElement>(".stage:not(.stage-static)");
  if (stage && stage !== el) {
    const top = stage.getBoundingClientRect().top + window.scrollY + (stage.offsetHeight - window.innerHeight) * 0.62;
    if (lenis) lenis.scrollTo(top, { duration: 1.4 });
    else window.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });
    return;
  }
  if (lenis) lenis.scrollTo(el, { offset: 0, duration: 1.4 });
  else el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth" });
}

export function lockScroll(locked: boolean) {
  if (!lenis) return;
  if (locked) lenis.stop();
  else lenis.start();
}
