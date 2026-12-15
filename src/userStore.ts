import type pg from "pg";
import { pool, withTransaction } from "./db.js";

export interface UserIdentity {
  id: string;
  email: string | null;
}

// Any constant works; it only has to be the same for every caller of registerUser.
const REGISTER_LOCK = 0x4c43_5553; // "LCUS"

/**
 * Records a signed-in user in this install (insert, or refresh email and last seen).
 * The first user ever recorded takes over the Spaces from before accounts (user_id null).
 * Runs on the given client so callers (and tests) control the transaction. Returns true
 * when the user was new here.
 */
export async function registerUser(client: pg.PoolClient, user: UserIdentity): Promise<boolean> {
  // Serialises first sign-ins, so two new users can't both see "I'm the only one".
  await client.query("SELECT pg_advisory_xact_lock($1)", [REGISTER_LOCK]);
  const { rows } = await client.query<{ inserted: boolean }>(
    `INSERT INTO users (id, email) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, last_seen_at = now()
     RETURNING (xmax = 0) AS inserted`,
    [user.id, user.email],
  );
  const inserted = rows[0].inserted;
  if (inserted) {
    const { rows: count } = await client.query<{ n: string }>("SELECT count(*) AS n FROM users");
    if (Number(count[0].n) === 1) {
      // The ownerless General Space becomes this user's General Space, unless they somehow
      // already have one (they can't: they were just inserted).
      await client.query("UPDATE spaces SET user_id = $1 WHERE user_id IS NULL", [user.id]);
    }
  }
  return inserted;
}

// Every request carries a token; recording the user on each one would be a write per
// request. Refresh at most every few minutes per user, with a bounded cache.
const SEEN_TTL_MS = 5 * 60 * 1000;
const SEEN_MAX = 1000;
const seen = new Map<string, number>();
const pending = new Map<string, Promise<void>>();

/** Records the user if not done in the last few minutes. Concurrent calls share one write. */
export async function ensureUser(user: UserIdentity): Promise<void> {
  const at = seen.get(user.id);
  if (at !== undefined && Date.now() - at < SEEN_TTL_MS) return;
  const running = pending.get(user.id);
  if (running) return running;
  const work = withTransaction((client) => registerUser(client, user))
    .then(() => {
      seen.delete(user.id);
      seen.set(user.id, Date.now());
      // Map keeps insertion order: the first key is the least recently refreshed.
      while (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value as string);
    })
    .finally(() => pending.delete(user.id));
  pending.set(user.id, work);
  return work;
}

/** The first user recorded here, or null if nobody has signed in yet. */
export async function firstUserId(): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>("SELECT id FROM users ORDER BY created_at, id LIMIT 1");
  return rows[0]?.id ?? null;
}
