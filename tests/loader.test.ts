import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, expect } from "vitest";
import { loadDocument, isSupportedFile, pageTextFromItems, htmlToMarkdown } from "../src/ingest/loader.js";
import { hasHeadingStructure } from "../src/ingest/chunker.js";
import { UnsupportedFileTypeError } from "../src/errors.js";

/** A minimal PDF, one page per entry; "" is a page with nothing on it, like a scanned one. */
function pdfWithPages(pages: string[]): string {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((text, i) => {
      const ops = text ? `BT /F1 24 Tf 72 700 Td (${text}) Tj ET` : "";
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`,
      ];
    }),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  const rows = offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  return `${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

describe("loadDocument", () => {
  test("reads a .txt file and returns one document", async () => {
    const result = await loadDocument("data/sample.txt");
    expect(result.source).toBe("data/sample.txt");
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.pages).toBeUndefined();
    expect(result.documents).toHaveLength(1);
    expect(result.documents[0].metadata.source).toBe("data/sample.txt");
    expect(result.documents[0].metadata.page).toBeUndefined();
  });

  test("reads a .pdf and returns one document per page", async () => {
    const result = await loadDocument("data/sample.pdf");
    expect(result.source).toBe("data/sample.pdf");
    expect(result.pages).toBeGreaterThanOrEqual(2);
    expect(result.documents).toHaveLength(result.pages ?? 0);
    expect(result.documents[0].metadata.page).toBe(1);
    expect(result.documents[1].metadata.page).toBe(2);
    expect(result.documents[0].pageContent).toContain("Page one");
    expect(result.documents[1].pageContent).toContain("Page two");
  });

  test("counts the PDF pages that had no text", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lc-pdf-"));
    try {
      const file = join(dir, "scan.pdf");
      await writeFile(file, pdfWithPages(["Page one", "", "Page three", ""]), "latin1");
      expect(await loadDocument(file)).toMatchObject({ pages: 4, unreadablePages: 2 });
      expect((await loadDocument("data/sample.pdf")).unreadablePages).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("throws UnsupportedFileTypeError for unknown extensions", async () => {
    await expect(loadDocument("data/sample.xyz")).rejects.toBeInstanceOf(UnsupportedFileTypeError);
  });

  test("reads a .docx with Word Heading styles as markdown headings", async () => {
    const result = await loadDocument("data/eval-corpus.docx");
    expect(result.source).toBe("data/eval-corpus.docx");
    expect(result.documents).toHaveLength(1);
    expect(result.text).toContain("# Employee Handbook (Sample)");
    expect(result.text).toContain("## Vacation Policy");
    expect(hasHeadingStructure(result.text)).toBe(true);
  });

  test("reads a .docx with no heading styles as plain paragraphs, no '#'", async () => {
    const result = await loadDocument("data/sample-plain.docx");
    expect(result.text).not.toContain("#");
    expect(result.text).toContain("Priya Sharma");
    expect(hasHeadingStructure(result.text)).toBe(false);
  });
});
describe("isSupportedFile (upload filter)", () => {
  test.each(["notes.txt", "README.md", "Handbook.PDF", "policy.docx"])("accepts %s", (name) => {
    expect(isSupportedFile(name)).toBe(true);
  });
  test.each(["photo.png", "sheet.xlsx", "archive.zip", "noextension", "file.txt.exe"])("rejects %s", (name) => {
    expect(isSupportedFile(name)).toBe(false);
  });
});

describe("pageTextFromItems (PDF line handling)", () => {
  // Shaped like a real resume page: pdf.js ends each line with an (often empty) hasEOL item.
  const items = [
    { str: "Skills", hasEOL: false },
    { str: "", hasEOL: true },
    { str: "Programming Languages: JavaScript, TypeScript", hasEOL: true },
    { str: "Projects", hasEOL: false },
    { str: " ", hasEOL: true },
    { str: "Built a telemetry wrapper with exponential", hasEOL: true },
    { str: "backoff retries.", hasEOL: false },
  ];

  test("keeps line breaks instead of gluing lines into one word", () => {
    const text = pageTextFromItems(items);
    expect(text).toBe(
      "Skills\nProgramming Languages: JavaScript, TypeScript\nProjects\nBuilt a telemetry wrapper with exponential\nbackoff retries.",
    );
    expect(text).not.toContain("SkillsProgramming");
    expect(text).not.toContain("exponentialbackoff");
  });

  test("items on one line join as-is (pdf.js supplies its own spaces)", () => {
    expect(pageTextFromItems([{ str: "Hello", hasEOL: false }, { str: " ", hasEOL: false }, { str: "world", hasEOL: false }])).toBe("Hello world");
  });
});

describe("htmlToMarkdown (mammoth HTML -> plain text with # headings)", () => {
  test("converts h1-h3 tags into matching '#' levels", () => {
    const html = "<h1>Employee Handbook (Sample)</h1><h2>Vacation Policy</h2><p>15 days per year.</p><h3>Accrual</h3><p>More.</p>";
    const text = htmlToMarkdown(html);
    expect(text).toContain("# Employee Handbook (Sample)");
    expect(text).toContain("## Vacation Policy");
    expect(text).toContain("### Accrual");
    expect(text).toContain("15 days per year.");
  });

  test("converts list items to '- ' lines and drops the <ul>/<ol> wrapper", () => {
    const html = "<ul><li>Python</li><li>SQL</li></ul>";
    const text = htmlToMarkdown(html);
    expect(text).toBe("- Python\n- SQL");
  });

  test("decodes HTML entities", () => {
    expect(htmlToMarkdown("<p>Tom &amp; Jerry &lt;3 &quot;cheese&quot;</p>")).toBe('Tom & Jerry <3 "cheese"');
  });

  test("strips tags it doesn't specially handle (bold, italic, span)", () => {
    expect(htmlToMarkdown("<p>This is <strong>bold</strong> and <em>italic</em>.</p>")).toBe("This is bold and italic.");
  });

  test("collapses runs of blank lines and trims", () => {
    const text = htmlToMarkdown("<h1>Title</h1>\n\n\n<p>Body.</p>");
    expect(text).not.toMatch(/\n{3,}/);
    expect(text.startsWith("#")).toBe(true);
    expect(text.endsWith(".")).toBe(true);
  });
});
