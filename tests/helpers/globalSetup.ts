import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import pg from "pg";
import type { TestProject } from "vitest/node";

/** Creates the tables in the test database when it is up, and removes the run's store files after. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const { DATABASE_URL, TEST_STORE_DIR } = project.config.env as Record<string, string>;
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 2000 });
  const up = await client.connect().then(() => true, () => false);
  await client.end().catch(() => {});
  if (up) {
    const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
      env: { ...process.env, DATABASE_URL },
      encoding: "utf8",
    });
    if (migrated.status !== 0) throw new Error(`Could not set up the test database: ${migrated.stderr}`);
  } else {
    console.log("Test database not running, so its tests skip. Start it with: docker compose --profile test up -d qdrant-test postgres-test");
  }
  return () => rm(TEST_STORE_DIR, { recursive: true, force: true });
}
