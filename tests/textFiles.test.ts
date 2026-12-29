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
    ["German words in capitals", "GRÖßE\nÜBERGRÖßE\nMÄNNER\nFÜßE\nÖL\nÄÖÜ\nTÜR"],
    ["one-letter words", "Il va à Paris. Où est-il ? Elle a été à Rome."],
    ["Danish", "Æble og ø, å og æ på øen"],
    ["signs without letters", "5 °C ± 1 § 3 © 2024 – ½"],
  ])("Windows-1252 is kept: %s", async (_name, text) => {
    const bytes = Buffer.from(text.replaceAll("–", "\x96"), "latin1");
    expect(await load(bytes)).toBe(text);
  });
  // А–я sit at C0–FF in Windows-1251.
  const cp1251 = (text: string) => Buffer.from(Array.from(text, (c) => (c >= "А" && c <= "я" ? c.charCodeAt(0) - 0x350 : c.charCodeAt(0))));
  test.each([
    ["words of one and two letters", "я и ты\nон и мы\nда, но не он\nу нас и у вас"],
    ["one-letter words only", "а и о у"],
    ["with English words among them", "OK да\nPDF не то\nWi-Fi и TV на 5"],
  ])("Cyrillic (Windows-1251) is refused: %s", async (_name, text) => {
    await expect(load(cp1251(text))).rejects.toThrow(/save the file as UTF-8/i);
  });
  // The Polish letters of Windows-1250, by byte.
  const cp1250 = (text: string) => {
    const bytes: Record<string, number> = { ą: 0xb9, ć: 0xe6, ę: 0xea, ł: 0xb3, ń: 0xf1, ó: 0xf3, ś: 0x9c, ź: 0x9f, ż: 0xbf, Ł: 0xa3, Ż: 0xaf, Ś: 0x8c };
    return Buffer.from(Array.from(text, (c) => bytes[c] ?? c.charCodeAt(0)));
  };
  test.each(["Zażółć gęślą jaźń", "Pracownicy mają prawo do urlopu.\nUrlop można wziąć w całości lub w częściach.", "Łódź i Żywiec są piękne, a mała wieś też"])(
    "Polish (Windows-1250) is refused: %s",
    async (text) => {
      await expect(load(cp1250(text))).rejects.toThrow(/save the file as UTF-8/i);
    },
  );
  test("signs that Polish letters turn into are kept where Western text uses them", async () => {
    const text = "Área: 20 m³, nota¹ y £5. ¿Qué día? ¿Dónde está?\nhola¿qué tal";
    expect(await load(Buffer.from(text, "latin1"))).toBe(text);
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
