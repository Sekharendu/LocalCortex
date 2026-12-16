import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";

const KEY = "localcortex.sidebarWidth";
const MIN = 220;
const MAX = 440;
const DEFAULT = 260;

const clamp = (w: number) => Math.min(MAX, Math.max(MIN, Math.round(w)));

function readSaved(): number {
  const saved = Number(localStorage.getItem(KEY));
  return Number.isFinite(saved) && saved > 0 ? clamp(saved) : DEFAULT;
}

/** The width lives in --sidebar-w on <html>, which the app grid and sidebar already use. */
function apply(w: number) {
  document.documentElement.style.setProperty("--sidebar-w", `${w}px`);
}

// Before the first paint, so a saved width doesn't jump in after load.
apply(readSaved());

/**
 * Drag handle on the right edge of the open sidebar. Double-click resets the width;
 * arrow keys resize it when the handle has focus. Hidden in drawer mode (narrow screens).
 */
export function SidebarResizer() {
  const width = useRef(readSaved());

  useEffect(() => () => document.documentElement.classList.remove("sidebar-resizing"), []);

  function set(w: number, save: boolean) {
    width.current = clamp(w);
    apply(width.current);
    if (save) localStorage.setItem(KEY, String(width.current));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = width.current;
    // No grid transition while dragging, and no text selection.
    document.documentElement.classList.add("sidebar-resizing");
    const move = (ev: globalThis.PointerEvent) => set(startW + ev.clientX - startX, false);
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.documentElement.classList.remove("sidebar-resizing");
      set(width.current, true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 40 : 10;
    if (e.key === "ArrowLeft") set(width.current - step, true);
    else if (e.key === "ArrowRight") set(width.current + step, true);
    else return;
    e.preventDefault();
  }

  return (
    <div
      className="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={() => set(DEFAULT, true)}
      onKeyDown={onKeyDown}
    />
  );
}
