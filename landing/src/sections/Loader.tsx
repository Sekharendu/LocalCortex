import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { lockScroll } from "../lib/scroll";

const KEY = "lc-landing-v1";
const WORD = "localcortex";
/** Each letter steps through these before it settles (the landing's density glyphs). */
const RAMP = [".", ":", "=", "#"];
/** A short beat after the last letter lands, so the word reads before the sheet lifts. */
const HOLD_MS = 220;
/** Hidden tabs never fire animationend: lift by then regardless. */
const CAP_MS = 1200;

/**
 * First visit of a session: the wordmark types itself in letter by letter, then the
 * sheet lifts away. Any input skips it. The letters are CSS keyframes, so a busy
 * main thread (the hero building its art) can't stall them.
 */
export function Loader() {
  const [on, setOn] = useState(() => document.documentElement.classList.contains("ld"));
  const lastRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!on) {
      window.dispatchEvent(new Event("lc:loaded"));
      return;
    }
    lockScroll(true);
    let done = false;
    let hold = 0;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {
        /* private mode */
      }
      // The hero intro starts now, so the art grows while the sheet rises.
      window.dispatchEvent(new Event("lc:lift"));
      setOn(false);
    };
    const landed = () => (hold = window.setTimeout(finish, HOLD_MS));
    const last = lastRef.current;
    last?.addEventListener("animationend", landed, { once: true });
    const t1 = window.setTimeout(finish, CAP_MS);
    const t2 = window.setTimeout(finish, 8000); // safety
    const skip = () => finish();
    window.addEventListener("wheel", skip, { passive: true });
    window.addEventListener("keydown", skip);
    window.addEventListener("touchstart", skip, { passive: true });
    window.addEventListener("pointerdown", skip);
    return () => {
      last?.removeEventListener("animationend", landed);
      window.clearTimeout(hold);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("wheel", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("touchstart", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, [on]);

  return (
    <AnimatePresence
      onExitComplete={() => {
        document.documentElement.classList.remove("ld");
        lockScroll(false);
        window.dispatchEvent(new Event("lc:loaded"));
      }}
    >
      {on && (
        <motion.div
          className="loader dark"
          initial={{ y: 0 }}
          exit={{ y: "calc(-100% - 2px)" }}
          transition={{ duration: 0.45, ease: [0.7, 0, 0.2, 1] }}
          aria-hidden
        >
          <div className="loader-in">
            <div className="loader-word">
              {[...WORD].map((ch, i) => (
                <span key={i} className="ld-slot" style={{ ["--i" as string]: i, ["--n" as string]: WORD.length }}>
                  {RAMP.map((g, j) => (
                    <i key={j} style={{ ["--j" as string]: j }}>
                      {g}
                    </i>
                  ))}
                  <b ref={i === WORD.length - 1 ? lastRef : undefined}>{ch}</b>
                </span>
              ))}
            </div>
            <div className="loader-note">
              <span className="ld-prompt">›</span>
              <span className="ld-rule">{"═".repeat(12)}</span>
              <span>starting locally</span>
              <span className="ld-cursor">▌</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
