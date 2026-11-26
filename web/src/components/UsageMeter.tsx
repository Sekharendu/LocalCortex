import { useCallback, useEffect, useRef, useState } from "react";
import { getUsage, type Usage } from "../api";
import { ANSWER_FINISHED_EVENT } from "../state/chat";

type Enabled = Extract<Usage, { enabled: true }>;

/** "9:41 PM" today, "Thu 9:41 PM" otherwise. */
function clock(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** "in 3 hr 12 min" / "in 8 min" / "in under a minute". */
function fromNow(iso: string): string {
  const mins = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (mins < 1) return "in under a minute";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `in ${h} hr ${m} min` : `in ${h} hr`;
}

const fmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 }));

/**
 * The account's answer budget, like a plan-usage popover: a compact bar in the sidebar footer that
 * opens a panel with neurons used and left over the rolling 24 hours, and when the oldest use frees up.
 * Hidden when answers don't go through the LocalCortex proxy (no budget to show).
 */
export function UsageMeter() {
  const [usage, setUsage] = useState<Enabled | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const u = await getUsage();
      setUsage(u.enabled ? u : null);
      setError(null);
      setUpdatedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load usage");
    } finally {
      setLoading(false);
    }
  }, []);

  // On load, after every answer (the Worker settles the cost as the stream ends), and every 5 minutes,
  // so "frees up" catches up with the clock.
  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAnswer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 1500);
    };
    window.addEventListener(ANSWER_FINISHED_EVENT, onAnswer);
    const poll = setInterval(() => void refresh(), 5 * 60_000);
    return () => {
      window.removeEventListener(ANSWER_FINISHED_EVENT, onAnswer);
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, refresh]);

  if (!usage) return null;
  const pct = Math.min(100, Math.round((usage.used / usage.limit) * 100));
  const full = usage.remaining <= 0;
  const level = full ? "full" : pct >= 80 ? "high" : "ok";
  const models = Object.entries(usage.byModel).sort((a, b) => b[1] - a[1]);

  return (
    <div className="usage" ref={rootRef}>
      <button
        type="button"
        className="usage-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Usage over the last 24 hours"
      >
        <span className="usage-btn-label">Usage</span>
        <span className={`usage-bar usage-bar-sm usage-${level}`} aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
        <span className="usage-btn-pct">{pct}%</span>
      </button>

      {open && (
        <div className="usage-pop" role="dialog" aria-label="Usage limit">
          <div className="usage-head">
            <span className="usage-title">Usage limit</span>
            <span className="usage-sub">Rolling {usage.windowHours} hours</span>
          </div>

          <div className="usage-line">
            <span className={`usage-bar usage-${level}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span style={{ width: `${pct}%` }} />
            </span>
            <span className="usage-pct">{pct}% used</span>
          </div>

          <p className="usage-numbers">
            <strong>{fmt(usage.used)}</strong> of {fmt(usage.limit)} neurons used · <strong>{fmt(usage.remaining)}</strong> left
          </p>

          <p className={`usage-reset${full ? " usage-reset-full" : ""}`}>
            {full
              ? usage.nextFreeAt
                ? `Limit reached. Answers resume ${fromNow(usage.nextFreeAt)} (${clock(usage.nextFreeAt)}).`
                : "Limit reached."
              : usage.nextFreeAt
                ? `Oldest use frees up ${fromNow(usage.nextFreeAt)} (${clock(usage.nextFreeAt)})`
                : "Nothing used in the last 24 hours"}
          </p>

          {models.length > 0 && (
            <ul className="usage-models">
              {models.map(([name, n]) => (
                <li key={name}>
                  <span>{name}</span>
                  <span>{fmt(n)}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="usage-foot">
            <span>
              {error ? <span className="usage-error">{error}</span> : updatedAt ? `${usage.calls} model calls · updated ${clock(new Date(updatedAt).toISOString())}` : null}
            </span>
            <button type="button" className="link-btn" disabled={loading} onClick={() => void refresh()}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
