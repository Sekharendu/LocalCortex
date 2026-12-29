import fs from "node:fs/promises";
import path from "node:path";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TextItem } from "pdfjs-dist/types/src/display/api.js";
import { Document } from "@langchain/core/documents";
import { ingestConfig } from "../config.js";
import { DocumentReadError, UnsupportedFileTypeError } from "../errors.js";
import { docxToHtml } from "./docx.js";
import type { LoadResult, LoadedDocument, LoadedMetadata } from "../types.js";

// Run pdfjs on the main thread (no real worker needed in Node); the legacy build is Node-compatible.
GlobalWorkerOptions.workerSrc = "pdfjs-dist/legacy/build/pdf.worker.mjs";

function isTextItem(item: unknown): item is TextItem {
  return typeof item === "object" && item !== null && "str" in item;
}

/**
 * Joins a page's pdf.js text items into text, keeping line breaks. pdf.js marks the last
 * item of each line with `hasEOL` (often an empty item); joining with "" dropped those
 * breaks and glued lines into words like "SkillsProgramming", which embed badly and
 * leave the recursive chunker no newlines to split sections on.
 */
export function pageTextFromItems(items: Array<Pick<TextItem, "str" | "hasEOL">>): string {
  return items
    .map((it) => it.str + (it.hasEOL ? "\n" : ""))
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

function makeDoc(pageContent: string, metadata: LoadedMetadata): LoadedDocument {
  return new Document<LoadedMetadata>({ pageContent, metadata });
}

/** Share of characters that no text file has (control characters other than tab, line and page breaks, ESC). */
const MAX_CONTROL_SHARE = 0.05;

/** UTF-16 without a byte order mark: in mostly Latin text, every second byte is 0. */
function guessUtf16(buf: Buffer): "utf-16le" | "utf-16be" | null {
  const sample = buf.subarray(0, 4096);
  const zeros = [0, 0];
  for (let i = 0; i < sample.length; i++) if (sample[i] === 0) zeros[i % 2]++;
  const half = sample.length / 2;
  if (zeros[1] > half * 0.4 && zeros[0] < half * 0.05) return "utf-16le";
  if (zeros[0] > half * 0.4 && zeros[1] < half * 0.05) return "utf-16be";
  return null;
}

function decodeBytes(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  const utf16 = guessUtf16(buf);
  if (utf16) return new TextDecoder(utf16).decode(buf);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    // A few bad bytes in a UTF-8 file (a cut-off end, a pasted character) cost only themselves.
    // Windows-1252 text almost never forms valid UTF-8 sequences by accident.
    const utf8 = new TextDecoder("utf-8").decode(buf);
    const bad = countMatches(utf8, /\ufffd/g);
    if (countMatches(utf8, /[^\x00-\x7f\ufffd]/gu) >= bad) return utf8;
    const windows = new TextDecoder("windows-1252").decode(buf);
    if (!looksWestern(windows)) {
      throw new DocumentReadError("This file's text encoding isn't supported. Save the file as UTF-8 and upload it again.");
    }
    return windows;
  }
}

function countMatches(text: string, pattern: RegExp): number {
  let n = 0;
  for (const _ of text.matchAll(pattern)) n++;
  return n;
}

/** Share of the non-ASCII letters that may stand in words that don't look Western. */
const MAX_FOREIGN_SHARE = 0.5;
/** Letters that are a word, or an ordinal or unit sign, on their own ("il va à Paris"). */
const ONE_LETTER_WORDS = /^[àáâåæèéêíîòóôöøúªºµ]$/i;

/**
 * Signs standing where only a letter can. Polish "ł ą ż Ż" (Windows-1250) read as "³ ¹ ¿ ¯":
 * "ma³a", "te¿", "¯ywiec". A sign after a word ("m³", "nota¹") or before one ("¿Qué") is normal.
 */
const SIGNS_AS_LETTERS = /(?<=\p{L})(?:[¹³£¯¥]+(?=\p{L})|¿)|(?<!\p{L})¯(?=\p{L})/gu;
/** More of them than this, per accented letter, is Polish and not a missing space ("hola¿qué"). */
const MAX_SIGN_SHARE = 0.2;

/**
 * Whether text read as Windows-1252 really was. Every byte is valid in it, so Cyrillic, Greek or
 * Japanese files decode too, into words like "Ïðèâåò" with hardly a plain letter in them. Western
 * words mix the two: "été", "GRÖßE".
 * One letter repeated ("ÄÄÄÄ") is a drawn line, not a word.
 */
function looksWestern(text: string): boolean {
  let plainWords = 0;
  let oneLetterWords = 0;
  let western = 0;
  let foreign = 0;
  for (const [word] of text.matchAll(/\p{L}+/gu)) {
    const accented = countMatches(word, /[^\x00-\x7f]/g);
    if (accented === 0) plainWords++;
    else if (ONE_LETTER_WORDS.test(word)) oneLetterWords++;
    else if (word.length > 1 && new Set(word).size === 1) continue;
    // "ƒ" is no letter of any Western word; Japanese files are full of it ("ƒeƒXƒg").
    else if (/[a-z]/i.test(word) && !/ƒ|[^\x00-\x7f]{4}/.test(word)) western += accented;
    else foreign += accented;
  }
  // Without plain words around them, one-letter words are as likely "и", "а" and "о".
  if (oneLetterWords > plainWords) foreign += oneLetterWords;
  // Formulas ("x³y") have such signs too, but no accented letters.
  const signs = countMatches(text, SIGNS_AS_LETTERS);
  if (western > 0 && signs > 1 && signs > western * MAX_SIGN_SHARE) return false;
  return foreign <= (western + foreign) * MAX_FOREIGN_SHARE;
}

/** The text of a .txt/.md file in the encodings people really have, or an error if it isn't text. */
function decodeText(buf: Buffer): string {
  const text = decodeBytes(buf);
  // eslint-disable-next-line no-control-regex
  const control = countMatches(text, /[\x00-\x08\x0b\x0e-\x1a\x1c-\x1f\x7f]/g);
  const start = buf.toString("latin1", 0, 5);
  if (control > text.length * MAX_CONTROL_SHARE || start === "%PDF-" || start.startsWith("PK\x03\x04")) {
    throw new DocumentReadError("This doesn't look like a text file. If it was renamed, upload it with its original type.");
  }
  return text.replaceAll("\0", "");
}

/**
 * Puts each table row on its own line, cells separated by " | ". Inside a cell, line and
 * paragraph breaks become spaces, so a price stays next to its plan.
 */
function flattenTables(html: string): string {
  let depth = 0; // cells we're inside; a table can sit in another table's cell
  let firstCell = true;
  return html.replace(/<(\/?)([a-z][a-z0-9]*)[^>]*>/gi, (tag, slash: string, tagName: string) => {
    const name = tagName.toLowerCase();
    const closing = slash === "/";
    if (name === "td" || name === "th") {
      if (closing) {
        depth = Math.max(0, depth - 1);
        return " ";
      }
      depth++;
      if (depth > 1) return " ";
      const separator = firstCell ? "" : " | ";
      firstCell = false;
      return separator;
    }
    if (depth > 0) return /^(p|br|h[1-6]|li|ul|ol|tr|table)$/.test(name) ? " " : "";
    if (name === "tr") {
      firstCell = true;
      return closing ? "\n" : "";
    }
    return name === "table" ? "\n" : tag;
  });
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Converts the HTML mammoth.convertToHtml produces (headings, paragraphs, list items,
 * table cells, <br>) into plain text with markdown `#`/`##`/... headings, so a well-
 * formatted Word document is chunked by section like a .md file instead of losing its
 * structure. Not mammoth's own --output-format=markdown: that mode is deprecated in
 * mammoth's own docs and escapes punctuation ("1\. Item"), which would leak into stored
 * text. Only handles the small set of tags mammoth actually emits -- everything else is
 * stripped, not preserved.
 */
export function htmlToMarkdown(html: string): string {
  return decodeEntities(
    flattenTables(html)
      .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, body: string) => {
        const text = body.replace(/<[^>]+>/g, "").trim();
        return `\n${"#".repeat(Number(level))} ${text}\n`;
      })
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, body: string) => `\n- ${body.replace(/<[^>]+>/g, "").trim()}`)
      .replace(/<\/p>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n +/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A character takes at most this many bytes per UTF-16 unit, in every encoding read here. */
const MAX_BYTES_PER_CHAR = 3;
/** Word's HTML is mostly tags; past this many times the text limit it isn't worth cleaning up. */
const MAX_HTML_PER_CHAR = 10;

/** Throws when a file has more text than can be indexed in reasonable time (MAX_DOCUMENT_CHARS). */
function checkLength(length: number, limit = ingestConfig.maxDocumentChars): void {
  if (length <= limit) return;
  const max = ingestConfig.maxDocumentChars.toLocaleString("en-US");
  throw new DocumentReadError(`This file has too much text (the limit is ${max} characters). Split it into smaller files.`);
}

/** File extensions loadDocument can read. The upload route rejects anything else up front. */
export const SUPPORTED_EXTENSIONS = [".txt", ".md", ".pdf", ".docx"] as const;

export function isSupportedFile(name: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(path.extname(name).toLowerCase());
}

/**
 * Reads a raw file and returns its clean extracted text plus LangChain-compatible
 * per-page documents. Supports: .txt, .md (UTF-8, UTF-16, Windows-1252), .pdf (pdfjs-dist, one document
 * per page), .docx (mammoth). No chunking or embedding happens here --
 * raw file in, clean text out.
 */
export async function loadDocument(filePath: string): Promise<LoadResult> {
  const ext = path.extname(filePath).toLowerCase();
  const source = filePath;

  if (ext === ".txt" || ext === ".md") {
    try {
      checkLength((await fs.stat(filePath)).size, ingestConfig.maxDocumentChars * MAX_BYTES_PER_CHAR);
      const text = decodeText(await fs.readFile(filePath));
      checkLength(text.length);
      const documents = [makeDoc(text, { source })];
      return { text, documents, source };
    } catch (e) {
      if (e instanceof DocumentReadError) throw e;
      throw new DocumentReadError("The text file could not be read.", { cause: e });
    }
  }

  if (ext === ".docx") {
    const html = await docxToHtml(filePath);
    checkLength(html.length, ingestConfig.maxDocumentChars * MAX_HTML_PER_CHAR);
    const text = htmlToMarkdown(html);
    checkLength(text.length);
    return { text, documents: [makeDoc(text, { source })], source };
  }

  if (ext === ".pdf") {
    let loadingTask: ReturnType<typeof getDocument> | undefined;
    try {
      const buf = await fs.readFile(filePath);
      const data = new Uint8Array(buf);
      loadingTask = getDocument({ data, useSystemFonts: true });
      const doc = await loadingTask.promise;
      const pages = doc.numPages;
      const documents: LoadedDocument[] = [];
      const pageTexts: string[] = [];
      let length = 0;
      let unreadablePages = 0;
      for (let i = 1; i <= pages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const pageText = pageTextFromItems(content.items.filter(isTextItem));
        length += pageText.length;
        checkLength(length);
        if (!/[\p{L}\p{N}]/u.test(pageText)) unreadablePages++;
        pageTexts.push(pageText);
        documents.push(makeDoc(pageText, { source, page: i }));
      }
      const text = pageTexts.join("\n");
      return { text, pages, unreadablePages, documents, source };
    } catch (e) {
      if (e instanceof DocumentReadError) throw e;
      throw new DocumentReadError("The PDF could not be read. It may be damaged or password-protected.", { cause: e });
    } finally {
      // Also after an error: the reader keeps the whole file in memory until it's closed.
      await loadingTask?.destroy().catch(() => {});
    }
  }

  throw new UnsupportedFileTypeError(
    `Unsupported file type '${ext}' for file: ${filePath}`,
  );
}