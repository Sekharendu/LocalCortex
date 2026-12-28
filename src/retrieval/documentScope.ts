import { documentHeaders } from "./vectorStore.js";
import { needsRewrite } from "../generation/rewrite.js";
import { DocumentCatalogTooLargeError } from "../errors.js";
import type { ChunkPayload } from "../types.js";

export interface DocumentScope {
  status: "unrestricted" | "resolved" | "missing" | "ambiguous";
  references: string[];
  /** Undefined alone means unrestricted. Empty means explicitly unavailable. */
  documentIds?: string[];
  /** Resolved only. "exact": every document was named by its full file name or its quoted
   * title, so its own chunks may be read below the relevance gate. "loose": the wording
   * only resembles a title, so when nothing in it matches the whole Space is searched. */
  match?: "exact" | "loose";
  /** File names in the question that no document has, for "that file isn't here". */
  notFound?: string[];
}

export function normalizeIdentity(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/-\s*\n\s*/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/** Deliberately literal grammar: filenames; quoted titles following paper/document/
 * report/bulletin/title; capitalized named documents ending in a document noun.
 * A version/date is identity only when attached to such an explicit reference.
 * Generic model versions and ordinary topic questions are not document selectors. */
export function explicitReferences(question: string): string[] {
  const { quoted, guessed } = documentReferences(question);
  return [...quoted, ...guessed];
}

/** Quoted names are what the user says a document is called: one that isn't there is
 * reported as missing. Unquoted ones are guesses ("the Vacation Policy" may be a section
 * of a handbook, "config.txt" a file a document talks about) and only count when they
 * match a real document. So does a quoted title: only a quoted file name is certain. */
function documentReferences(question: string): { quoted: string[]; guessed: string[] } {
  const refs: string[] = [];
  for (const m of question.matchAll(/\b(?:paper|document|report|bulletin|title|file)(?:\s+(?:called|named|titled))?\s+["“]([\s\S]+?)["”](?=$|[\s:;,?.)])/gi)) refs.push(m[1]!);
  for (const m of question.matchAll(/["“]([^"”]+\.(?:pdf|docx|md|txt))["”]/gi)) refs.push(m[1]!);
  const quoted = [...new Set(refs)];
  for (const m of question.matchAll(/(?:^|[\s"“'(])([^\s"”'()<>]+\.(?:pdf|docx|md|txt))\b/gi)) {
    if (!refs.some(ref => ref.endsWith(m[1]!))) refs.push(m[1]!);
  }
  if (!refs.length) {
    for (const m of question.matchAll(/\b(?:in|from|regarding|using|about|the)\s+((?:[A-Z][\p{L}\p{N}'’-]*\s+){1,8}(?:Bulletin|Handbook|Policy|Report|Document|Paper|Manual))(?!\p{L})/gu)) refs.push(m[1]!);
  }
  return { quoted, guessed: [...new Set(refs)].filter(ref => !quoted.includes(ref)) };
}

const isFileName = (reference: string) => /\.(?:pdf|docx|md|txt)$/i.test(reference);
/** Any file name at all, including ones the grammar can't read ("Q3 (final).md"). */
const mentionsFile = (question: string) => /\.(?:pdf|docx|md|txt)\b/i.test(question);
const fileName = (source: string) => source.split(/[\\/]/).pop() ?? source;

/** Unquoted file names with spaces ("my notes.txt"), which the grammar above only sees
 * the last word of. Longest first, so "my notes.txt" wins over an existing "notes.txt". */
function spacedFileNames(question: string, headers: ChunkPayload[]): string[] {
  const found: string[] = [];
  const names = [...new Set(headers.map(h => fileName(h.source)))].filter(name => /\s/.test(name) && isFileName(name));
  let rest = question;
  for (const name of names.sort((a, b) => b.length - a.length)) {
    const at = rest.toLowerCase().indexOf(name.toLowerCase());
    if (at < 0 || /[\p{L}\p{N}]/u.test(rest[at - 1] ?? "") || /[\p{L}\p{N}]/u.test(rest[at + name.length] ?? "")) continue;
    found.push(rest.slice(at, at + name.length));
    rest = rest.slice(0, at) + " ".repeat(name.length) + rest.slice(at + name.length);
  }
  return found;
}

// Where a second question starts: ", and is it paid?", but not "salary and benefits".
const SECOND_QUESTION = /,?\s+(?:and|but)\s+(?=(?:is|are|was|were|do|does|did|can|could|will|would|should|has|have|who|what|when|where|why|how|which)\b)/i;
// "this file", "the same one": these point at the earlier document, not at the first clause.
const POINTS_OUTSIDE = /\b(?:this|that|these|those|same|former|latter)\b/i;

/** Whether a message that names no document keeps the one named earlier in the chat.
 * In "How many vacation days do employees get, and is it paid?" the "it" is the first
 * clause's own subject, so the question stands alone. In doubt it inherits: a wrong
 * inheritance can still widen to the whole Space, a wrong break loses the file. */
export function shouldInheritScope(question: string): boolean {
  if (!needsRewrite(question)) return false;
  const second = question.search(SECOND_QUESTION);
  if (second < 0 || POINTS_OUTSIDE.test(question)) return true;
  const first = question.slice(0, second).trim();
  // "Thanks, and is it paid?" has a first clause with nothing for "it" to mean.
  return needsRewrite(first) || first.split(/\s+/).length < 4;
}

/** Choose original user text before any LLM rewrite. A standalone question ends
 * inheritance; a new explicit reference replaces the old constraint. */
export function scopeQuestion(question: string, earlierUserQuestions: string[] = []): string {
  // Only a direct revision request binds to the inherited document. "And what
  // about model version 2?" remains topic text, not a document revision selector.
  const directQualifier = /^\s*(?:(?:and|also)\s+)?(?:(?:what\s+(?:does|about)|how\s+about|use|using|in|for)\s+)?(?:the\s+)?(?:version|revision|rev\.?|v|effective(?:\s+date)?)\s*[:=]?\s*\d/i.test(question);
  if (explicitReferences(question).length || (!shouldInheritScope(question) && !directQualifier)) return question;
  const pendingQualifiers = followupVersions(question);
  for (let i = earlierUserQuestions.length - 1; i >= 0; i--) {
    const previous = earlierUserQuestions[i]!;
    const references = explicitReferences(previous);
    const { guessed } = documentReferences(previous);
    if (references.length) {
      if (!pendingQualifiers.length) return `${previous}\n${question}`;
      // Preserve inherited constraints. A changed revision/date conflicts and fails
      // closed; the user can explicitly name the new identity to replace it.
      return references.map(ref => {
        const tokens = [...referenceVersions(previous, ref), ...pendingQualifiers];
        // A guess stays a guess: quoting it would report a file that never existed as missing.
        return `${guessed.includes(ref) ? `in ${ref}` : `document "${ref}"`} ${tokens.map(t => t.replace("version:", "version ").replace("date:", "effective ")).join(" ")}:`;
      }).join("\n");
    }
    if (!shouldInheritScope(previous)) break;
    pendingQualifiers.push(...followupVersions(previous));
  }
  return question;
}

function followupVersions(question: string): string[] {
  // A referring revision may occur anywhere in the turn, including "does that
  // change in version 2?". Explicit model-version topics remain question content.
  const withoutModelVersions = question.replace(/\b(?:model|BERT|GPT(?:-[\d.]+)?|Llama|Qwen)\s+(?:version|revision|v)\s*\d+(?:\.\d+)*/gi, "")
    .replace(/\b(?:version|revision|v)\s*\d+(?:\.\d+)*\s+of\s+(?:the\s+)?model\b/gi, "");
  return versionTokens(withoutModelVersions);
}

function versionTokens(text: string): string[] {
  return [...text.matchAll(/\b(?:version|revision|rev\.?|v)\s*[:=]?\s*(\d+(?:\.\d+)*)\b|\b(?:effective(?:\s+date)?\s*[:=]?\s*)(\d{4}-\d{2}-\d{2})\b/gi)]
    .map(m => m[2] ? `date:${m[2]}` : `version:${m[1]}`);
}

/** The versions a question asks of `ref`. A version inside a title is one ("BERT Report
 * version 2"), but in a file name it is only part of the name: "report v2.md" is that
 * file, and only "report v2.md version 3" asks for a version. */
function referenceVersions(question: string, ref: string): string[] {
  const index = question.indexOf(ref);
  const suffix = question.slice(index + ref.length).replace(/^["”]/, "");
  const attachment = suffix.match(/^\s*(?:(?:[,;(]\s*)?(?:version|revision|rev\.?|v|effective(?:\s+date)?)\s*[:=]?\s*\d[\d.\-]*\)?\s*)*/i)?.[0] ?? "";
  return versionTokens(isFileName(ref) ? attachment : ref + " " + attachment);
}

/** Complete leading title lines only. Text under another title cannot supply an
 * identity, even if it mentions the requested document in its first sentence. */
function leadingTitleEnd(text: string, needle: string): number | undefined {
  const lines = text.trimStart().split(/\r?\n/);
  const start = titleStart(lines);
  for (let n = start + 1; n <= Math.min(start + 12, lines.length); n++) {
    const title = lines.slice(start, n).join("\n");
    const withoutQualifiers = title.replace(/\s+(?:(?:version|revision|rev\.?|v)\s*\d+(?:\.\d+)*|effective(?:\s+date)?\s*[:=]?\s*\d{4}-\d{2}-\d{2})(?:\s+(?:(?:version|revision|rev\.?|v)\s*\d+(?:\.\d+)*|effective(?:\s+date)?\s*[:=]?\s*\d{4}-\d{2}-\d{2}))*\s*$/i, "");
    if (normalizeIdentity(title) === needle || normalizeIdentity(withoutQualifiers) === needle) return n;
  }
  return undefined;
}

function titleStart(lines: string[]): number {
  let start = 0;
  // Recognizable publisher/preprint stamps may precede the title. Never skip
  // arbitrary prose, author lists or another title to find a later mention.
  while (start < Math.min(2, lines.length) && /^(?:arXiv:\d{4}\.\d{4,5}v\d+\s+\[[^\]]+\]\s+\d{1,2}\s+[A-Za-z]+\s+\d{4}|Under review as a conference paper at [A-Z][A-Za-z0-9 -]*\d{4})\s*$/i.test(lines[start]!.trim())) start++;
  return start;
}

function candidateVersions(header: ChunkPayload, titleEnd: number | undefined): string[] | undefined {
  const source = fileName(header.source);
  const lines = header.text.trimStart().split(/\r?\n/);
  const start = titleStart(lines);
  // Filename aliases do not tell us how many lines the actual title occupies.
  // Infer only a conservative leading title block; never assume one title line.
  if (titleEnd === undefined) {
    for (let n = start; n < Math.min(start + 12, lines.length); n++) {
      const line = lines[n]!.trim();
      const titleWords = line.replace(/\b(?:version|revision|rev\.?|v)\s*\d+(?:\.\d+)*/gi, "").trim().split(/\s+/);
      const isTitle = line.length > 0 && titleWords.every(word => /^(?:[\p{Lu}\p{Lt}][\p{L}\p{N}'’\-]*|a|an|the|of|for|and|or|in|on|to|with|by)$/u.test(word));
      if (!isTitle) { if (n > start) titleEnd = n; break; }
    }
    if (titleEnd === undefined) return undefined;
  }
  const tokens = [...versionTokens(source), ...versionTokens(lines.slice(start, titleEnd).join("\n"))];
  // Only standalone revision/date fields directly below the leading title belong
  // to document identity. Body/model/history mentions are never revision metadata.
  for (const line of lines.slice(titleEnd, titleEnd + 8)) {
    if (!line.trim()) continue;
    if (!/^(?:(?:version|revision|rev\.?|v)\s*[:=]?\s*\d+(?:\.\d+)*|effective(?:\s+date)?\s*[:=]?\s*\d{4}-\d{2}-\d{2})\s*$/i.test(line.trim())) break;
    tokens.push(...versionTokens(line));
  }
  return [...new Set(tokens)];
}

export function resolveFromHeaders(question: string, headers: ChunkPayload[]): DocumentScope {
  const { quoted, guessed } = documentReferences(question);
  if (!quoted.length && !guessed.length && !mentionsFile(question)) return { status: "unrestricted", references: [] };
  const spaced = spacedFileNames(question, headers).filter(name => !quoted.some(ref => ref.includes(name)));
  const named = [...quoted, ...spaced, ...guessed.filter(ref => !spaced.some(name => name.endsWith(ref)))]
    .map(reference => ({ reference, matches: identityMatches(reference, headers) }));
  const notFound = named.filter(n => !n.matches.length && isFileName(n.reference)).map(n => n.reference);
  // A name that matches no document is dropped, not reported as missing: "Vacation
  // Policy" is often a section. A quoted file name can only be a file.
  const wanted = named.filter(n => n.matches.length > 0 || (quoted.includes(n.reference) && isFileName(n.reference)));
  if (!wanted.length) return { status: "unrestricted", references: [], ...(notFound.length ? { notFound } : {}) };
  const references = wanted.map(w => w.reference);
  const versions = [...new Set(references.flatMap(ref => referenceVersions(question, ref)))];
  if (conflicting(versions)) return { status: "ambiguous", references, documentIds: [] };
  const ids: string[] = [];
  for (const { matches } of wanted) {
    const candidates = matches.filter(({ byFileName, present }) => {
      // An exact unversioned filename is already a complete identity, including
      // plain notes without a title. Revision selection still needs metadata checks.
      if (byFileName && versions.length === 0) return true;
      return present !== undefined && !conflicting(present) && versions.every(v => present.includes(v));
    });
    if (!candidates.length) return { status: "missing", references, documentIds: [], ...(notFound.length ? { notFound } : {}) };
    // Several uploads of one document are all searched; only a different version or
    // date makes them different documents.
    if (new Set(candidates.map(c => [...(c.present ?? [])].sort().join())).size > 1) return { status: "ambiguous", references, documentIds: [] };
    ids.push(...candidates.map(c => c.documentId));
  }
  const exact = references.every(ref => isFileName(ref) || quoted.includes(ref));
  // A loose name with a version is neither: searching elsewhere could answer from another version.
  const match = exact ? "exact" : versions.length ? undefined : "loose";
  return { status: "resolved", references, documentIds: [...new Set(ids)], ...(match ? { match } : {}) };
}

const conflicting = (versions: string[]) =>
  versions.filter(v => v.startsWith("version:")).length > 1 || versions.filter(v => v.startsWith("date:")).length > 1;

interface IdentityMatch {
  documentId: string;
  /** Matched as an exact file name, extension included. */
  byFileName: boolean;
  /** Versions and dates the document states; undefined when it has no readable title. */
  present: string[] | undefined;
}

/** Documents whose file name or leading title is `reference`, whatever their version. */
function identityMatches(reference: string, headers: ChunkPayload[]): IdentityMatch[] {
  const byName = isFileName(reference);
  const needle = normalizeIdentity(reference);
  const typed = (header: ChunkPayload) => fileName(header.source).toLowerCase() === reference.toLowerCase();
  // "q3 final v2.md" and "q3_final-v2.md" normalize alike: the one typed as is wins.
  const pool = byName && headers.some(typed) ? headers.filter(typed) : headers;
  return pool.flatMap(header => {
    const sourceMatch = normalizeIdentity(fileName(header.source)) === needle;
    // Only the title/header prefix, never body evidence or annotation IDs. Wrapped
    // title lines and Unicode punctuation normalize identically to user text.
    const titleEnd = leadingTitleEnd(header.text.slice(0, 1600), needle);
    if (!sourceMatch && (byName || titleEnd === undefined)) return [];
    return [{ documentId: header.documentId, byFileName: byName && sourceMatch, present: candidateVersions(header, titleEnd) }];
  });
}

/** The reply when nothing was found and the question named a file that isn't there; null
 * when it named none. */
export function missingFileReply(scope: DocumentScope): string | null {
  const names = scope.notFound?.map(name => `"${name}"`);
  if (!names?.length) return null;
  return `I couldn't find a file called ${names.join(" or ")}, and nothing else in your documents answers this. Check the file name in the Files panel, or upload the file first.`;
}

export async function resolveDocumentScope(question: string, collection: string, spaceId?: string): Promise<DocumentScope> {
  if (!explicitReferences(question).length && !mentionsFile(question)) return { status: "unrestricted", references: [] };
  try {
    return resolveFromHeaders(question, await documentHeaders(collection, spaceId));
  } catch (e) {
    if (!(e instanceof DocumentCatalogTooLargeError)) throw e;
    console.warn(`[scope] ${e.message}; searching all of them`);
    return { status: "unrestricted", references: [] };
  }
}
