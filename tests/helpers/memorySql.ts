import { DatabaseSync } from "node:sqlite";
import type { SqlLike } from "../../worker/src/usage.js";

/** node:sqlite behind the same `exec(...).toArray()` shape as Durable Object SQL storage. */
export function memorySql(): SqlLike {
  const db = new DatabaseSync(":memory:");
  return {
    exec: (q, ...b) => {
      const rows = db.prepare(q).all(...b) as Record<string, unknown>[];
      return { toArray: () => rows };
    },
  };
}
