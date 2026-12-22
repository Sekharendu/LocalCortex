import { visit } from "unist-util-visit";

// Minimal hast shapes; the site has no @types/hast.
interface HastText { type: "text"; value: string }
interface HastElement {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children: HastNode[];
}
type HastNode = HastElement | HastText | { type: string; children?: HastNode[] };

function textOf(node: HastNode): string {
  if (node.type === "text") return (node as HastText).value;
  return ((node as HastElement).children ?? []).map(textOf).join("");
}

function cellsOf(row: HastElement): HastElement[] {
  return row.children.filter(
    (c): c is HastElement => c.type === "element" && ((c as HastElement).tagName === "td" || (c as HastElement).tagName === "th"),
  );
}

function rowsOf(section: HastElement | undefined): HastElement[] {
  if (!section) return [];
  return section.children.filter((c): c is HastElement => c.type === "element" && (c as HastElement).tagName === "tr");
}

// A cell counts as a number when it is short and starts with one: "70", "1,620 ms", "0.63",
// "1,108 / 1,672 (66%)". Longer cells that start with a number are sentences, left as text.
// A dash or empty cell doesn't decide the column either way.
const NUMERIC = /^[~≈<>+\-−]?\s*\$?\d[\d,.]*/;
const MAX_NUMERIC_LENGTH = 20;
const BLANK = /^(|—|–|-|n\/a)$/i;

function addClass(el: HastElement, name: string) {
  el.properties ??= {};
  const prev = el.properties.className;
  const list = Array.isArray(prev) ? prev : typeof prev === "string" ? prev.split(" ") : [];
  el.properties.className = [...list, name];
}

/**
 * Marks table columns whose body cells are all numbers with class "num", on the header
 * and every body cell, so global.css can right-align them and before/after values line up.
 */
export function rehypeNumericCells() {
  return (tree: HastNode) => {
    visit(tree as never, "element", (node: HastElement) => {
      if (node.tagName !== "table") return;
      const sections = node.children.filter((c): c is HastElement => c.type === "element");
      const head = rowsOf(sections.find((s) => s.tagName === "thead"));
      const body = rowsOf(sections.find((s) => s.tagName === "tbody"));
      if (body.length === 0) return;

      const width = Math.max(...body.map((r) => cellsOf(r).length));
      // The first column names the row; leave it left-aligned.
      for (let col = 1; col < width; col++) {
        const texts = body.map((r) => textOf(cellsOf(r)[col] ?? { type: "text", value: "" }).trim());
        const decided = texts.filter((t) => !BLANK.test(t));
        if (decided.length === 0 || !decided.every((t) => t.length <= MAX_NUMERIC_LENGTH && NUMERIC.test(t))) continue;
        for (const r of [...head, ...body]) {
          const cell = cellsOf(r)[col];
          if (cell) addClass(cell, "num");
        }
      }
    });
  };
}
