// Where the live tests keep their data: a Qdrant and a Postgres of their own, never the app's.
// Start them with `docker compose --profile test up -d qdrant-test postgres-test`. QDRANT_URL and
// DATABASE_URL are ignored on purpose: a shell set up to run the app points them at its data.
export const APP_QDRANT_URL = "http://localhost:6333";
export const APP_DATABASE_URL = "postgres://localcortex:localcortex@localhost:5433/localcortex";

const DEFAULT_TEST_QDRANT_URL = "http://localhost:6433";
const DEFAULT_TEST_DATABASE_URL = "postgres://localcortex:localcortex@localhost:5434/localcortex_test";

const DEFAULT_PORTS: Record<string, string> = { "http:": "80", "https:": "443", "postgres:": "5432", "postgresql:": "5432" };

/** Host, port and (for Postgres) database, so two spellings of one address compare equal. */
function address(url: string): string {
  const { protocol, hostname, port, pathname } = new URL(url);
  const host = ["127.0.0.1", "[::1]", "0.0.0.0"].includes(hostname) ? "localhost" : hostname.toLowerCase();
  const database = protocol.startsWith("postgres") ? pathname : "";
  return `${host}:${port || DEFAULT_PORTS[protocol]}${database}`;
}

/** The services the tests use. Throws when one of them is where the app keeps its data. */
export function testServices(env: Record<string, string | undefined>): { qdrantUrl: string; databaseUrl: string } {
  const qdrantUrl = env.TEST_QDRANT_URL || DEFAULT_TEST_QDRANT_URL;
  const databaseUrl = env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
  const refuse = (name: string, url: string, app: (string | undefined)[]) => {
    if (!app.some((a) => a && address(a) === address(url))) return;
    throw new Error(
      `${name} points at the app's own data (${address(url)}). The tests write and delete there, so give ` +
        "them a separate service: `docker compose --profile test up -d qdrant-test postgres-test` starts one on the default test ports.",
    );
  };
  refuse("TEST_QDRANT_URL", qdrantUrl, [APP_QDRANT_URL, env.QDRANT_URL]);
  refuse("TEST_DATABASE_URL", databaseUrl, [APP_DATABASE_URL, env.DATABASE_URL]);
  return { qdrantUrl, databaseUrl };
}
