import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getUsage, type Usage } from "../api";
import { ANSWER_FINISHED_EVENT } from "./chat";

export type EnabledUsage = Extract<Usage, { enabled: true }>;

type UsageState = {
  /** null while loading, on error before the first load, and when answers don't go through the proxy. */
  usage: EnabledUsage | null;
  error: string | null;
  loading: boolean;
  updatedAt: number | null;
  refresh(): Promise<void>;
};

const UsageContext = createContext<UsageState | null>(null);

/**
 * The account's answer budget, shared by the meter under the message box and the composers
 * (which stop sending at the limit). Refreshed on load, after every answer (the Worker settles the
 * cost as the stream ends) and every 5 minutes, so "frees up" catches up with the clock.
 */
export function UsageProvider({ children }: { children: ReactNode }) {
  const [usage, setUsage] = useState<EnabledUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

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

  useEffect(() => {
    void refresh();
    let timers: ReturnType<typeof setTimeout>[] = [];
    // Twice: after Stop the Worker can settle the cost several seconds late.
    const onAnswer = () => {
      timers.forEach(clearTimeout);
      timers = [1500, 8000].map((ms) => setTimeout(() => void refresh(), ms));
    };
    window.addEventListener(ANSWER_FINISHED_EVENT, onAnswer);
    const poll = setInterval(() => void refresh(), 5 * 60_000);
    return () => {
      window.removeEventListener(ANSWER_FINISHED_EVENT, onAnswer);
      timers.forEach(clearTimeout);
      clearInterval(poll);
    };
  }, [refresh]);

  const value = useMemo(() => ({ usage, error, loading, updatedAt, refresh }), [usage, error, loading, updatedAt, refresh]);
  return <UsageContext.Provider value={value}>{children}</UsageContext.Provider>;
}

export function useUsage(): UsageState {
  const ctx = useContext(UsageContext);
  if (!ctx) throw new Error("useUsage must be used inside <UsageProvider>");
  return ctx;
}

/** "9:41 PM" today, "Thu 9:41 PM" otherwise. */
export function clock(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/**
 * The composer's disabled reason at the limit ("Answers resume at 12:52 AM"), else null.
 * Only when the meter knows the limit is reached; an unknown state never blocks sending.
 */
export function limitReason(usage: EnabledUsage | null): string | null {
  if (!usage || usage.remaining > 0) return null;
  return usage.nextFreeAt ? `Usage limit reached. Answers resume at ${clock(usage.nextFreeAt)}` : "Usage limit reached";
}
