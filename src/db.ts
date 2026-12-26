import pg from "pg";

// Port 5433, matching docker-compose: 5432 is often taken by other local Postgres
// instances, and pointing at the wrong one would write into someone else's database.
export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://localcortex:localcortex@localhost:5433/localcortex";

// connectionTimeoutMillis: without it a down/unreachable database makes queries (and
// /health) wait indefinitely instead of failing fast.
export const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 10, connectionTimeoutMillis: 3000 });

// Without a listener, an idle connection dropping (a Postgres restart) is an uncaught "error"
// event that ends the process. The pool replaces the connection itself. Only the message is
// logged: the error object carries the whole client.
pool.on("error", (e) => {
  // eslint-disable-next-line no-console
  console.error(`[db] idle connection lost: ${e.message}`);
});

const UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN",
  "57P01", "57P02", "57P03", // shutting down, crashed, still starting up
]);
const UNAVAILABLE_MESSAGE = /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/;

/** Whether an error means Postgres is down or restarting, rather than a problem with the query. */
export function isDatabaseUnavailable(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return UNAVAILABLE_CODES.has((e as { code?: string }).code ?? "") || UNAVAILABLE_MESSAGE.test(e.message);
}

/**
 * Runs `work` inside a transaction on one pooled client, rolling back on any error. A client
 * whose connection broke, or that couldn't roll back, is closed instead of going back to the pool.
 */
export async function withTransaction<T>(
  work: (client: pg.PoolClient) => Promise<T>,
  from: Pick<pg.Pool, "connect"> = pool,
): Promise<T> {
  const client = await from.connect();
  let broken: Error | undefined;
  // The pool only listens while a client is idle, so a drop here would be uncaught too.
  const onError = (e: Error) => { broken = e; };
  client.on("error", onError);
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch((failed: Error) => { broken ??= failed; });
    throw e;
  } finally {
    client.off("error", onError);
    client.release(broken);
  }
}

export async function postgresReachable(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
