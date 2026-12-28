// Runs in each test file before its imports: the document list and the word statistics go to a
// folder of that file's own, not to the app's data/ folder.
import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";

const root = process.env.TEST_STORE_DIR;
if (!root) throw new Error("TEST_STORE_DIR is not set; run the tests through vitest.config.ts");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(path.join(root, "stores-"));
process.env.DOC_STORE_PATH = path.join(dir, "documents.json");
process.env.SPARSE_STATS_PATH = path.join(dir, "sparse-stats.json");
