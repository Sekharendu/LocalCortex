import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DocumentReadError } from "../src/errors.js";
import { htmlToMarkdown, loadDocument } from "../src/ingest/loader.js";

let dir: string;
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), "text-files-")); });
afterAll(() => rm(dir, { recursive: true, force: true }));

async function load(bytes: Buffer) {
  const file = path.join(dir, "note.txt");
  await writeFile(file, bytes);
  return (await loadDocument(file)).text;
}
const TEXT = "Café policy: naïve “quotes” cost €5";
const utf16be = (s: string) => Buffer.from(s, "utf16le").swap16();

describe("text file encodings", () => {
  test("UTF-8, with and without a byte order mark", async () => {
    expect(await load(Buffer.from(TEXT))).toBe(TEXT);
    expect(await load(Buffer.from("\ufeff" + TEXT))).toBe(TEXT);
  });
  test("UTF-16 with a byte order mark, as Notepad saves it", async () => {
    expect(await load(Buffer.from("\ufeff" + TEXT, "utf16le"))).toBe(TEXT);
    expect(await load(utf16be("\ufeff" + TEXT))).toBe(TEXT);
  });
  test("UTF-16 without a byte order mark", async () => {
    expect(await load(Buffer.from("Plain refund policy", "utf16le"))).toBe("Plain refund policy");
    expect(await load(utf16be("Plain refund policy"))).toBe("Plain refund policy");
  });
  test("Windows-1252", async () => {
    // é = E9, “ = 93, ” = 94, € = 80
    expect(await load(Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x93, 0x61, 0x94, 0x20, 0x80, 0x35]))).toBe("Café “a” €5");
  });
  test.each([["just over", 2_000_001], ["far over", 7_000_000]])("text %s the limit is refused", async (_name, length) => {
    await expect(load(Buffer.alloc(length, "word "))).rejects.toThrow(/too much text.*2,000,000.*Split/);
  });
  test("text at the limit is read", async () => {
    expect(await load(Buffer.alloc(2_000_000, "word "))).toHaveLength(2_000_000);
  });
  test.each([
    ["an image", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0xff, 0xfe, 3])],
    ["bytes with many control characters", Buffer.from(Array.from({ length: 256 }, (_, i) => (i * 37 + 1) % 255 + 1))],
  ])("%s renamed to .txt is refused", async (_name, bytes) => {
    await expect(load(bytes)).rejects.toBeInstanceOf(DocumentReadError);
  });
});

test("a Word table keeps each row on one line", () => {
  const html =
    "<table><tr><td><p>Plan</p></td><td><p>Price</p></td></tr><tr><td><p>Pro</p><p>(yearly)</p></td><td><p>$99</p></td></tr></table><p>After</p>";
  expect(htmlToMarkdown(html).split("\n").filter(Boolean)).toEqual(["Plan | Price", "Pro (yearly) | $99", "After"]);
});
