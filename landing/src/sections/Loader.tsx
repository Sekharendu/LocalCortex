import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { runDecode } from "../lib/glyphs";
import { lockScroll } from "../lib/scroll";

const KEY = "lc-landing-v1";
const WORD = "localcortex";

/** First visit of a session: the wordmark decodes, then the sheet lifts away. Any input skips it. */
export function Loader() {
  const [on, setOn] = useState(() => document.documentElement.classList.contains("ld"));
  const [text, setText] = useState(WORD.replace(/./g, " "));

  useEffect(() => {
    if (!on) {
      window.dispatchEvent(new Event("lc:loaded"));
      return;
    }
    lockScroll(true);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {
        /* private mode */
      }
      setOn(false);
    };
    const cancel = runDecode(setText, WORD, 900, 55);
    const t1 = window.setTimeout(finish, 1500);
    const t2 = window.setTimeout(finish, 8000); // safety
    const skip = () => finish();
    window.addEventListener("wheel", skip, { passive: true });
    window.addEventListener("keydown", skip);
    window.addEventListener("touchstart", skip, { passive: true });
    window.addEventListener("pointerdown", skip);
    return () => {
      cancel();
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
          exit={{ y: "-100%", borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}
          transition={{ duration: 0.8, ease: [0.7, 0, 0.2, 1] }}
          aria-hidden
        >
          <div className="loader-word">{text}</div>
          <div className="loader-note">[ LOADING ]</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
