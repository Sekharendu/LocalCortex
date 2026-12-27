import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { errorResponse } from "../src/httpErrors.js";
import { DocumentStoreDamagedError } from "../src/errors.js";

let dir: string;
let file: string;
let store: typeof import("../src/documentStore.js");

const record = (id: string) => ({ id, source: `${id}.txt`, ingestedAt: "2026-12-26T00:00:00.000Z", chunkCount: 1 });
const ids = async () => (await store.listDocuments()).map((d) => d.id).sort();
const setAside = async () => (await fs.readdir(dir)).filter((f) => f.includes(".damaged-"));

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(tmpdir(), "doc-store-"));
  file = path.join(dir, "documents.json");
  vi.stubEnv("DOC_STORE_PATH", file);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules();
  store = await import("../src/documentStore.js");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("document store", () => {
  test("a missing file is a new, empty store", async () => {
    expect(await ids()).toEqual([]);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  test("every write is copied to the backup and leaves no temp file", async () => {
    await store.addDocument(record("a"));
    await store.addDocument(record("b"));
    expect(await fs.readFile(`${file}.bak`, "utf8")).toBe(await fs.readFile(file, "utf8"));
    expect((await fs.readdir(dir)).sort()).toEqual(["documents.json", "documents.json.bak"]);
  });

  test.each([
    ["empty", ""],
    ["cut short", '{"a": {"id": "a", "sou'],
    ["zero bytes", "\0\0\0\0"],
    ["a list", "[]"],
    ["records without an id", '{"a": {"source": "a.txt"}}'],
  ])("a damaged file (%s) is recovered from the backup and kept aside", async (_name, content) => {
    await store.addDocument(record("a"));
    await store.addDocument(record("b"));
    await fs.writeFile(file, content);
    expect(await ids()).toEqual(["a", "b"]);
    const kept = await setAside();
    expect(kept).toHaveLength(1);
    expect(await fs.readFile(path.join(dir, kept[0]), "utf8")).toBe(content);
    expect(Object.keys(JSON.parse(await fs.readFile(file, "utf8")))).toEqual(["a", "b"]);
  });

  test("a missing file is restored from the backup, for reads and writes", async () => {
    await store.addDocument(record("a"));
    await fs.rm(file);
    expect(await Promise.all([ids(), ids()])).toEqual([["a"], ["a"]]);
    expect(await setAside()).toEqual([]);
    await fs.rm(file);
    await store.addDocument(record("b"));
    expect(await ids()).toEqual(["a", "b"]);
  });

  test("a missing file with a damaged backup is an error, not an empty list", async () => {
    await store.addDocument(record("a"));
    await fs.rm(file);
    await fs.writeFile(`${file}.bak`, "");
    await expect(ids()).rejects.toMatchObject({ name: "DocumentStoreDamagedError" });
    await expect(store.addDocument(record("b"))).rejects.toMatchObject({ name: "DocumentStoreDamagedError" });
  });

  test("a write to a damaged file keeps the recovered records", async () => {
    await store.addDocument(record("a"));
    await fs.writeFile(file, "");
    await store.addDocument(record("b"));
    expect(await ids()).toEqual(["a", "b"]);
  });

  test("reads at the same time recover once", async () => {
    await store.addDocument(record("a"));
    await fs.writeFile(file, "");
    expect(await Promise.all([ids(), ids(), ids()])).toEqual([["a"], ["a"], ["a"]]);
    expect(await setAside()).toHaveLength(1);
  });

  test("with no usable backup, reads and writes fail and the damaged file is untouched", async () => {
    await fs.writeFile(file, "{broken");
    await fs.writeFile(`${file}.bak`, "");
    await expect(store.listDocuments()).rejects.toMatchObject({ name: "DocumentStoreDamagedError" });
    await expect(store.addDocument(record("a"))).rejects.toMatchObject({ name: "DocumentStoreDamagedError" });
    expect(await fs.readFile(file, "utf8")).toBe("{broken");
  });

  test("the damaged-store error is a 503 naming the repair command", () => {
    const response = errorResponse(new DocumentStoreDamagedError(file));
    expect(response?.status).toBe(503);
    expect(response?.error).toContain("scripts/reconcile-documents.ts --rebuild --apply");
    expect(response?.error).not.toContain(file);
  });

  test("startup makes a backup for a store that has none", async () => {
    await fs.writeFile(file, JSON.stringify({ a: record("a") }));
    await store.ensureDocumentBackup();
    expect(Object.keys(JSON.parse(await fs.readFile(`${file}.bak`, "utf8")))).toEqual(["a"]);
  });

  test("starting over keeps the damaged files aside", async () => {
    await fs.writeFile(file, "{broken");
    await store.startEmptyStore();
    expect(await ids()).toEqual([]);
    expect(await setAside()).toHaveLength(1);
  });
});
