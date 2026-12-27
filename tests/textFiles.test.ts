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
  test("UTF-8 with a few bad bytes stays UTF-8", async () => {
    const bytes = Buffer.concat([Buffer.from(TEXT), Buffer.from([0x20, 0xe9, 0x20]), Buffer.from("naïve")]);
    expect(await load(bytes)).toBe(`${TEXT} \ufffd naïve`);
    const cutOff = Buffer.from("Менеджер утверждает отпуск").subarray(0, -1);
    expect(await load(cutOff)).toContain("Менеджер утверждает");
  });
  test("Windows-1252 with quotes, dashes and doubled accents is kept", async () => {
    // “oh…”—créée, and a line drawn with one repeated character
    const bytes = Buffer.from([0x93, 0x6f, 0x68, 0x85, 0x94, 0x97, 0x63, 0x72, 0xe9, 0xe9, 0x65, 0x0a, 0xc4, 0xc4, 0xc4, 0xc4]);
    expect(await load(bytes)).toBe("“oh…”—créée\nÄÄÄÄ");
  });
  test.each([
    ["Cyrillic (Windows-1251)", [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x2c, 0x20, 0xec, 0xe8, 0xf0]],
    ["Japanese (Shift-JIS)", [0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x90, 0xa2, 0x8a, 0x45]],
    ["Chinese (GBK)", [0xc4, 0xe3, 0xba, 0xc3, 0xa3, 0xac, 0xca, 0xc0, 0xbd, 0xe7]],
  ])("%s is refused with advice instead of indexed as garbage", async (_name, bytes) => {
    await expect(load(Buffer.from(bytes))).rejects.toThrow(/save the file as UTF-8/i);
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
