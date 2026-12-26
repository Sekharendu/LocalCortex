// Probes the live stack once, when a test file imports this module. vitest evaluates
// `test.skipIf(cond)` while collecting tests, before any beforeAll runs, so a flag set
// inside beforeAll is always still false at that point and the live tests silently
// never run. A top-level await here resolves before the importing file's tests are
// defined.
import pg from "pg";
import { DATABASE_URL } from "../../src/db.js";
import { hasModel } from "../../src/retrieval/ollamaModels.js";

const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";

async function reachable(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

async function modelInstalled(model: string): Promise<boolean> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) });
    return hasModel(await res.json(), model);
  } catch {
    return false;
  }
}

async function postgresReachable(): Promise<boolean> {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    return false;
  }
}

export const qdrantUp = await reachable(`${QDRANT_URL}/readyz`);
export const ollamaUp = await reachable(`${OLLAMA_URL}/api/tags`);
/** The chat model that token counts are checked against; only installed by hand. */
export const llama3Up = ollamaUp && (await modelInstalled(process.env.OLLAMA_GEN_MODEL ?? "llama3"));
export const postgresUp = await postgresReachable();
export const stackUp = qdrantUp && ollamaUp;
