import { useEffect, useRef, useState } from "react";
import { notifyInterest } from "../api";
import { useAuth } from "../state/auth";
import { clock, useUsage } from "../state/usage";

/** "in 3 hr 12 min" / "in 8 min" / "in under a minute". */
function fromNow(iso: string): string {
  const mins = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (mins < 1) return "in under a minute";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `in ${h} hr ${m} min` : `in ${h} hr`;
}

/** "47 min" / "3 hr" for the compact pill. */
function shortFromNow(iso: string): string {
  const mins = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 60_000));
  return mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} hr`;
}

const fmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 }));

/** A ring that fills with the share used, starting at 12 o'clock. */
function Orbit({ size, stroke, share, star = false }: { size: number; stroke: number; share: number; star?: boolean }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const mid = size / 2;
  const s = size / 7; // star arm
  return (
    <svg className="orbit" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle className="orbit-track" cx={mid} cy={mid} r={r} fill="none" strokeWidth={stroke} />
      {share > 0 && (
        <circle
          className="orbit-arc"
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${share * c} ${c}`}
          transform={`rotate(-90 ${mid} ${mid})`}
        />
      )}
      {star && (
        <path
          className="orbit-star"
          d={`M${mid} ${mid - s} L${mid + s * 0.22} ${mid - s * 0.22} L${mid + s} ${mid} L${mid + s * 0.22} ${mid + s * 0.22} L${mid} ${mid + s} L${mid - s * 0.22} ${mid + s * 0.22} L${mid - s} ${mid} L${mid - s * 0.22} ${mid - s * 0.22} Z`}
        />
      )}
    </svg>
  );
}

const NOTIFY_KEY = "localcortex.notifyPaidPlan";

/**
 * At the limit: one offer to be emailed when a paid plan exists. The click goes to the proxy, which
 * keeps the account and its email for that and nothing else. Remembered on this device afterwards.
 */
function NotifyMe() {
  const { email } = useAuth();
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">(() =>
    localStorage.getItem(NOTIFY_KEY) ? "done" : "idle",
  );

  async function send() {
    setState("sending");
    try {
      await notifyInterest();
      localStorage.setItem(NOTIFY_KEY, new Date().toISOString());
      setState("done");
    } catch {
      setState("error");
    }
  }

  if (state === "done") return <p className="usage-notify usage-notify-done">You're on the list. We'll email you once more usage is available.</p>;
  return (
    <div className="usage-notify">
      <p>
        Need more answers a day? We'll email {email ? <b>{email}</b> : "you"} once a paid plan exists. Nothing else.
      </p>
      <button type="button" className="usage-notify-btn" disabled={state === "sending"} onClick={() => void send()}>
        {state === "sending" ? "Saving…" : "Notify me"}
      </button>
      {state === "error" && <span className="usage-danger">Couldn't save that. Try again.</span>}
    </div>
  );
}

/**
 * The account's answer budget on the line under the message box: a small ring (the share used) and
 * a word, opening a popover with the neurons, when the oldest use frees up, and the split by model.
 * Hidden when answers don't go through the LocalCortex proxy (no budget to show).
 */
export function UsageMeter() {
  const { usage, error, loading, updatedAt, refresh } = useUsage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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
  const used = usage.limit > 0 ? Math.max(0, Math.min(1, usage.used / usage.limit)) : 1;
  const usedPct = Math.round(used * 100);
  const full = usage.remaining <= 0;
  const level = full ? "full" : usedPct >= 80 ? "low" : "ok";
  const models = Object.entries(usage.byModel).sort((a, b) => b[1] - a[1]);

  const pill = full
    ? usage.nextFreeAt
      ? `Limit reached · back at ${clock(usage.nextFreeAt)}`
      : "Limit reached"
    : level === "low" && usage.nextFreeAt
      ? `${usedPct}% used · more in ${shortFromNow(usage.nextFreeAt)}`
      : `${usedPct}% used`;

  return (
    <div className="usage" ref={rootRef}>
      <button
        type="button"
        className={`usage-pill usage-${level}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Usage over the last 24 hours"
      >
        <Orbit size={16} stroke={2} share={used} />
        <span>{pill}</span>
      </button>

      {open && (
        <div className="usage-pop" role="dialog" aria-label="Usage">
          <div className="usage-head">
            <span className="usage-title">Usage</span>
            <span className="usage-sub">Rolling {usage.windowHours} hours</span>
          </div>

          <div className="usage-hero" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPct} aria-label="Share of the limit used">
            <Orbit size={96} stroke={4} share={used} star />
            <div>
              <span className={`usage-big${full ? " usage-big-full" : ""}`}>{usedPct}%</span>
              <span className="usage-big-label">used</span>
            </div>
          </div>

          <div className="usage-row">
            <span>
              {fmt(usage.used)} / {fmt(usage.limit)} neurons
            </span>
            <span className={full ? "usage-danger" : level === "low" ? "usage-warn" : undefined}>
              {full
                ? usage.nextFreeAt
                  ? `Resumes at ${clock(usage.nextFreeAt)}`
                  : "Limit reached"
                : usage.nextFreeAt
                  ? `Frees up ${fromNow(usage.nextFreeAt)}`
                  : "Nothing used in 24 hours"}
            </span>
          </div>

          {full && <NotifyMe />}

          {models.length > 0 && (
            <div className="usage-models">
              <div className="usage-models-title">
                <span>By answer model</span>
                <span>Neurons</span>
              </div>
              <ul>
                {models.map(([name, n]) => (
                  <li key={name}>
                    {/* "@cf/google/gemma-4-26b-a4b-it" → "gemma-4-26b-a4b-it"; the full id stays in the tooltip. */}
                    <span title={name}>{name.split("/").pop()}</span>
                    <span>{fmt(n)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="usage-foot">
            <span>
              {error ? <span className="usage-danger">{error}</span> : updatedAt ? `${usage.calls} model calls · updated ${clock(new Date(updatedAt).toISOString())}` : null}
            </span>
            <button type="button" className="usage-refresh" disabled={loading} onClick={() => void refresh()}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
