import { gsap, ScrollTrigger, useGSAP, MOTION } from "./lib/gsap";
import { startSmoothScroll } from "./lib/scroll";
import { Loader } from "./sections/Loader";
import { Nav } from "./sections/Nav";
import { Stage } from "./sections/Stage";
import { Reads } from "./sections/Reads";
import { Spaces } from "./sections/Spaces";
import { Race } from "./sections/Race";
import { Measured } from "./sections/Measured";
import { Library } from "./sections/Library";
import { Manifesto } from "./sections/Manifesto";
import { TryIt } from "./sections/TryIt";
import { Close } from "./sections/Close";

export function App() {
  useGSAP(() => {
    // Smooth scroll only while motion is allowed; matchMedia reverts it if that preference changes.
    const mm = gsap.matchMedia();
    mm.add(MOTION.motion, () => startSmoothScroll());
    // Fonts change heights: recompute every trigger's start/end once they're in.
    let live = true;
    document.fonts?.ready.then(() => live && ScrollTrigger.refresh());
    return () => {
      live = false;
      mm.revert();
    };
  });

  return (
    <>
      <Loader />
      <Nav />
      <main>
        <Stage />
        <TryIt />
        <Spaces />
        <Reads />
        <Race />
        <Measured />
        <Library />
        <Manifesto />
        <Close />
      </main>
    </>
  );
}
