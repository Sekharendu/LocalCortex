import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { DocumentReadError } from "../src/errors.js";
import { loadDocument } from "../src/ingest/loader.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "docx-limits-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

/** The plain sample document, changed by `edit`, saved as a new .docx. */
async function docx(name: string, edit: (zip: JSZip) => void | Promise<void>): Promise<string> {
  const zip = await JSZip.loadAsync(await readFile("data/sample-plain.docx"));
  await edit(zip);
  const file = path.join(dir, name);
  await writeFile(file, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  return file;
}

async function addToBody(zip: JSZip, xml: string) {
  const body = await zip.file("word/document.xml")!.async("string");
  zip.file("word/document.xml", body.replace("</w:body>", `${xml}</w:body>`));
}

describe("Word files that expand", () => {
  test("too much XML is refused before it is parsed", async () => {
    const file = await docx("xml.docx", (zip) => addToBody(zip, " ".repeat(31 * 1024 * 1024)));
    // Spaces parse without trouble, so only the size limit can refuse this file.
    await expect(loadDocument(file)).rejects.toThrow(/too large/);
  }, 30_000);

  test("too much of anything else is refused", async () => {
    const file = await docx("media.docx", (zip) => {
      zip.file("word/media/a.bin", new Uint8Array(201 * 1024 * 1024));
    });
    await expect(loadDocument(file)).rejects.toThrow(/too large/);
  }, 30_000);

  test("XML under the size limit that still needs too much memory fails, and the process survives", async () => {
    const file = await docx("elements.docx", (zip) => addToBody(zip, "<w:p/>".repeat(3_000_000)));
    let ticks = 0;
    const timer = setInterval(() => ticks++, 100);
    await expect(loadDocument(file)).rejects.toBeInstanceOf(DocumentReadError);
    clearInterval(timer);
    // The event loop kept running: parsing isn't on the main thread.
    expect(ticks).toBeGreaterThan(10);
  }, 90_000);

  test("an ordinary document, images included, still loads", async () => {
    const file = await docx("fine.docx", (zip) => {
      zip.file("word/media/photo.png", new Uint8Array(5 * 1024 * 1024));
    });
    expect((await loadDocument(file)).text.length).toBeGreaterThan(50);
  });
});
