/**
 * Demand for more usage than the free cap: who hit a limit, and who asked to hear about a paid plan.
 *
 * One Durable Object for the whole proxy (`idFromName("demand")`), so counting across users is one
 * query. Two tables:
 *   cap_hits   one row per user, UTC day and kind: "user" (their own 24-hour budget) or
 *              "allocation" (the account's free daily Workers AI allocation, used up for everyone)
 *   interest   one row per user who clicked "Notify me", with the email from their sign-in token
 *   want_more  one row per user who answered "Would you want more Gemma?", with their latest yes/no
 *
 * Nothing here holds questions, answers or files.
 */
import type { DurableObjectNamespaceLike, SqlLike } from "./usage.js";

export type CapKind = "user" | "allocation";

export interface DemandSummary {
  /** Distinct users who hit a limit in the last 7 / 30 days. */
  capHitUsers7d: number;
  capHitUsers30d: number;
  /** Users who clicked "Notify me", ever. */
  interested: number;
  /** Of the users who hit a limit in the last 30 days, how many clicked. */
  interestedAfterCapHit30d: number;
  /** Newest first. */
  list: { email: string | null; at: string }[];
  /** Latest answers to "Would you want more Gemma?", one per user. */
  wantMore: { yes: number; no: number };
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

export class DemandLedger {
  constructor(private readonly sql: SqlLike) {
    sql.exec(`CREATE TABLE IF NOT EXISTS cap_hits (
      uid TEXT NOT NULL,
      day TEXT NOT NULL,
      kind TEXT NOT NULL,
      PRIMARY KEY (uid, day, kind)
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS interest (
      uid TEXT PRIMARY KEY,
      email TEXT,
      at INTEGER NOT NULL
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS want_more (
      uid TEXT PRIMARY KEY,
      want INTEGER NOT NULL,
      at INTEGER NOT NULL
    )`);
  }

  /** Once per user: a later answer replaces the earlier one. */
  wantMore(uid: string, want: boolean, at: number) {
    this.sql.exec(
      "INSERT INTO want_more (uid, want, at) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET want = excluded.want, at = excluded.at",
      uid,
      want ? 1 : 0,
      at,
    );
  }

  /** Once per user, day and kind: hitting the limit ten times in a day is one hit. */
  capHit(uid: string, kind: CapKind, at: number) {
    this.sql.exec("INSERT OR IGNORE INTO cap_hits (uid, day, kind) VALUES (?, ?, ?)", uid, utcDay(at), kind);
  }

  /** Once per user: a second click keeps the first time and refreshes the email. */
  interest(uid: string, email: string | null, at: number) {
    this.sql.exec(
      "INSERT INTO interest (uid, email, at) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET email = excluded.email",
      uid,
      email,
      at,
    );
  }

  summary(at: number): DemandSummary {
    const since = (days: number) => utcDay(at - (days - 1) * DAY_MS);
    const count = (q: string, ...b: (string | number)[]) => Number(this.sql.exec(q, ...b).toArray()[0]?.n ?? 0);
    const usersSince = (day: string) => count("SELECT COUNT(DISTINCT uid) AS n FROM cap_hits WHERE day >= ?", day);
    return {
      capHitUsers7d: usersSince(since(7)),
      capHitUsers30d: usersSince(since(30)),
      interested: count("SELECT COUNT(*) AS n FROM interest"),
      interestedAfterCapHit30d: this.interestedAfterCapHit(since(30)),
      list: this.sql
        .exec("SELECT email, at FROM interest ORDER BY at DESC")
        .toArray()
        .map((r) => ({ email: r.email == null ? null : String(r.email), at: new Date(Number(r.at)).toISOString() })),
      wantMore: {
        yes: count("SELECT COUNT(*) AS n FROM want_more WHERE want = 1"),
        no: count("SELECT COUNT(*) AS n FROM want_more WHERE want = 0"),
      },
    };
  }

  /** Of the users who hit a limit on or after `sinceDay`, how many are on the interest list. */
  private interestedAfterCapHit(sinceDay: string): number {
    void sinceDay;
    return Number(this.sql.exec(`SELECT COUNT(DISTINCT uid) AS n FROM interest WHERE uid in (SELECT DISTINCT uid FROM cap_hits WHERE day>=?)`, sinceDay).toArray()[0]?.n ?? 0);
  }
}

export interface DemandClient {
  capHit(uid: string, kind: CapKind, at: number): Promise<void>;
  interest(uid: string, email: string | null, at: number): Promise<void>;
  wantMore(uid: string, want: boolean, at: number): Promise<void>;
  summary(at: number): Promise<DemandSummary>;
}

export function demandClient(ns: DurableObjectNamespaceLike): DemandClient {
  const stub = ns.get(ns.idFromName("demand"));
  async function call<T>(op: string, body: unknown): Promise<T> {
    const res = await stub.fetch(`https://demand/${op}`, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`demand ledger ${op} failed: HTTP ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    capHit: async (uid, kind, at) => { await call("cap-hit", { uid, kind, at }); },
    interest: async (uid, email, at) => { await call("interest", { uid, email, at }); },
    wantMore: async (uid, want, at) => { await call("want-more", { uid, want, at }); },
    summary: (at) => call("summary", { at }),
  };
}

/** The Durable Object class (bound as DEMAND in wrangler.toml). One instance for the proxy. */
export class Demand {
  private readonly ledger: DemandLedger;
  constructor(state: { storage: { sql: SqlLike } }) {
    this.ledger = new DemandLedger(state.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    const op = new URL(request.url).pathname.slice(1);
    const b = (await request.json()) as Record<string, unknown>;
    const ok = (body: unknown) => new Response(JSON.stringify(body ?? {}), { headers: { "content-type": "application/json" } });
    const at = Number(b.at);
    switch (op) {
      case "cap-hit":
        this.ledger.capHit(String(b.uid), b.kind === "allocation" ? "allocation" : "user", at);
        return ok({});
      case "interest":
        this.ledger.interest(String(b.uid), typeof b.email === "string" ? b.email : null, at);
        return ok({});
      case "want-more":
        this.ledger.wantMore(String(b.uid), b.want === true, at);
        return ok({});
      case "summary":
        return ok(this.ledger.summary(at));
      default:
        return new Response("not found", { status: 404 });
    }
  }
}
