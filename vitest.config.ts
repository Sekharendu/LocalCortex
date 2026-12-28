import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";
import { testServices } from "./tests/helpers/testServices.js";

const { qdrantUrl, databaseUrl } = testServices(process.env);

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // The tests write to services and files of their own, never to the app's.
    env: {
      QDRANT_URL: qdrantUrl,
      DATABASE_URL: databaseUrl,
      TEST_STORE_DIR: path.join(tmpdir(), `localcortex-tests-${process.pid}`),
    },
    globalSetup: ["tests/helpers/globalSetup.ts"],
    setupFiles: ["tests/helpers/setupStores.ts"],
    // Ingests hit a CPU-bound local embedding model; generation hits a local LLM.
    // Allow generous time so tests don't flake on slow hardware.
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
});
