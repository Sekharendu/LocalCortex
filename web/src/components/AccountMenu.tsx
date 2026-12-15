import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronsUpDown, LogOut } from "lucide-react";
import { useAuth } from "../state/auth";
import { besideSidebar } from "../lib/besideSidebar";

/** The user's picture, or their initial when there's none or it fails to load. */
function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photoUrl]);
  if (photoUrl && !broken) {
    // Google's picture URLs refuse requests that send a Referer.
    return <img className="avatar" src={photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return (
    <span className="avatar avatar-initial" aria-hidden="true">
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/**
 * Bottom of the sidebar: who is signed in, with a menu to sign out. In the collapsed
 * rail it is just the picture. The menu is position: fixed so the sidebar's
 * overflow: hidden (needed for its open/close slide) can't clip it.
 * Renders nothing when login is off.
 */
export function AccountMenu({ compact = false }: { compact?: boolean }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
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

  if (auth.status !== "signedIn") return null;
  const name = auth.name ?? auth.email ?? "Account";

  function toggle() {
    if (buttonRef.current) setPos(besideSidebar(buttonRef.current, "bottom"));
    setOpen((o) => !o);
  }

  return (
    <div className="account" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={compact ? "account-btn account-btn-compact" : "account-btn"}
        aria-label={`Account: ${name}`}
        title={compact ? name : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <Avatar name={name} photoUrl={auth.photoUrl} />
        {!compact && (
          <>
            <span className="account-text">
              <span className="account-name">{name}</span>
              {auth.name && auth.email && <span className="account-email">{auth.email}</span>}
            </span>
            <ChevronsUpDown size={14} className="account-chevron" aria-hidden="true" />
          </>
        )}
      </button>
      {open && (
        <div className="menu account-menu" role="menu" style={pos}>
          <div className="account-menu-head">
            <span className="account-name">{name}</span>
            {auth.name && auth.email && <span className="account-email">{auth.email}</span>}
          </div>
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            autoFocus
            onClick={() => {
              setOpen(false);
              void auth.signOut();
            }}
          >
            <LogOut size={15} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
