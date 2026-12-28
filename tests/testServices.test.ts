import { describe, expect, test } from "vitest";
import { DATABASE_URL } from "../src/db.js";
import { APP_DATABASE_URL, APP_QDRANT_URL, testServices } from "./helpers/testServices.js";

describe("the services the tests write to", () => {
  test("are not the app's, even when the shell points at the app", () => {
    const { qdrantUrl, databaseUrl } = testServices({ QDRANT_URL: APP_QDRANT_URL, DATABASE_URL: APP_DATABASE_URL });
    expect(qdrantUrl).not.toContain(":6333");
    expect(databaseUrl).not.toContain(":5433");
  });

  test.each([
    { TEST_QDRANT_URL: "http://127.0.0.1:6333/" },
    { TEST_QDRANT_URL: "http://qdrant.example:7000", QDRANT_URL: "http://qdrant.example:7000" },
    { TEST_DATABASE_URL: "postgresql://someone@127.0.0.1:5433/localcortex" },
    { TEST_DATABASE_URL: "postgres://a:b@db/app", DATABASE_URL: "postgres://c:d@db:5432/app" },
  ])("are refused when they are the app's: %o", (env) => {
    expect(() => testServices(env)).toThrow("the app's own data");
  });

  test("may be another database on the same server", () => {
    const TEST_DATABASE_URL = "postgres://localcortex:localcortex@localhost:5433/localcortex_test";
    expect(testServices({ TEST_DATABASE_URL }).databaseUrl).toBe(TEST_DATABASE_URL);
  });

  test("are what this run uses", () => {
    expect(DATABASE_URL).not.toBe(APP_DATABASE_URL);
    expect(process.env.QDRANT_URL).not.toBe(APP_QDRANT_URL);
    expect(process.env.DOC_STORE_PATH).toContain("localcortex-tests-");
    expect(process.env.SPARSE_STATS_PATH).toContain("localcortex-tests-");
  });
});
