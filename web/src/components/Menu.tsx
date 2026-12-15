import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { besideSidebar } from "../lib/besideSidebar";

interface MenuProps {
  /** The button that opens the menu. */
  label: string;
  icon: ReactNode;
  children(close: () => void): ReactNode;
  align?: "left" | "right";
}

/** An icon button with a dropdown. Outside clicks and Escape close it. */
export function Menu({ label, icon, children, align = "right" }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <div className={open ? "menu-root open" : "menu-root"} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="icon-btn icon-btn-sm"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          // Inside the sidebar: fixed, beside it, so it neither covers the rows nor gets
          // clipped by the sidebar's overflow: hidden. Elsewhere: the usual dropdown.
          const b = buttonRef.current;
          setPos(b?.closest(".sidebar") ? besideSidebar(b, "top") : undefined);
          setOpen((o) => !o);
        }}
      >
        {icon}
      </button>
      {open && (
        <div className={pos ? "menu menu-beside" : `menu menu-${align}`} role="menu" style={pos}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="menu-heading">{children}</div>;
}
