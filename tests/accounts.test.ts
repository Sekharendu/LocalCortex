import { describe, test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { pool } from "../src/db.js";
import { registerUser } from "../src/userStore.js";
import { createSpace, getOrCreateDefaultSpace, listSpaces } from "../src/spaceStore.js";
import { createConversation, listConversations } from "../src/conversationStore.js";
import { postgresUp } from "./helpers/stack.js";

// Live against the real Postgres (migrations applied). Everything runs inside a transaction
// that is rolled back, so real users and Spaces are never touched -- in particular the
// "first user takes over the old Spaces" step can't claim the developer's own data.
afterAll(async () => {
  await pool.end();
});

/** Runs `work` on one client inside BEGIN … ROLLBACK. */
async function rolledBack(work: (client: pg.PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await work(client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

describe.skipIf(!postgresUp)("accounts (Postgres)", () => {
  test("first user takes over Spaces from before accounts; later users don't", async () => {
    await rolledBack(async (client) => {
      // Start from an empty users table inside this transaction only.
      await client.query("UPDATE spaces SET user_id = NULL");
      await client.query("DELETE FROM users");
      const { rows: orphan } = await client.query<{ id: string }>("INSERT INTO spaces (name) VALUES ('old') RETURNING id");

      const first = { id: randomUUID(), email: "first@example.test" };
      const second = { id: randomUUID(), email: "second@example.test" };
      expect(await registerUser(client, first)).toBe(true);
      expect(await registerUser(client, first)).toBe(false); // seen again: not new
      expect(await registerUser(client, second)).toBe(true);

      const { rows } = await client.query<{ user_id: string | null }>("SELECT user_id FROM spaces WHERE id = $1", [orphan[0].id]);
      expect(rows[0].user_id).toBe(first.id);
      const { rows: unowned } = await client.query("SELECT 1 FROM spaces WHERE user_id IS NULL");
      expect(unowned).toHaveLength(0);
    });
  });

  test("Spaces, General Spaces and chats are per user", async () => {
    // These go through the pool (not one client), so they create real rows: use fresh
    // users and remove everything afterwards.
    const a = randomUUID();
    const b = randomUUID();
    await pool.query("INSERT INTO users (id, email) VALUES ($1, 'a@example.test'), ($2, 'b@example.test')", [a, b]);
    try {
      const spaceA = await createSpace("A's space", a);
      const generalA = await getOrCreateDefaultSpace(a);
      const generalB = await getOrCreateDefaultSpace(b);
      expect(generalA.id).not.toBe(generalB.id);
      expect((await getOrCreateDefaultSpace(a)).id).toBe(generalA.id);
      expect(generalA.userId).toBe(a);

      expect((await listSpaces(a)).map((s) => s.id).sort()).toEqual([spaceA.id, generalA.id].sort());
      expect((await listSpaces(b)).map((s) => s.id)).toEqual([generalB.id]);

      const chat = await createConversation("A's chat", spaceA.id);
      expect((await listConversations(undefined, a)).map((c) => c.id)).toEqual([chat.id]);
      expect(await listConversations(undefined, b)).toEqual([]);
      expect(await listConversations(spaceA.id, b)).toEqual([]);
    } finally {
      await pool.query("DELETE FROM spaces WHERE user_id IN ($1, $2)", [a, b]);
      await pool.query("DELETE FROM users WHERE id IN ($1, $2)", [a, b]);
    }
  });
});
