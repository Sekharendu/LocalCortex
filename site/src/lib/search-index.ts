import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMdx from "remark-mdx";
import remarkGfm from "remark-gfm";
import GithubSlugger from "github-slugger";
import type { Plugin } from "vite";
import type { Root, RootContent } from "mdast";

/** One searchable chunk: a page's intro, or everything under one h2/h3. */
export interface SearchSection {
  path: string;
  /** Heading text; empty for the part of the page before the first h2. */
  heading: string;
  /** The heading's id on the page (same slugger as rehype-slug); empty for the intro. */
  id: string;
  text: string;
}

const VIRTUAL_ID = "virtual:search-index";
const RESOLVED_ID = "\0" + VIRTUAL_ID;

// Same mapping as routePathFromFile in main.tsx.
function routePath(pagesDir: string, file: string): string {
  const rel = relative(pagesDir, file).split(sep).join("/");
  const trimmed = ("/" + rel).replace(/\.mdx$/, "").replace(/\/index$/, "");
  return trimmed === "" ? "/" : trimmed;
}

// Strings inside JSX props, e.g. <Card title="…"> or <Measured stats={[{ label: "…" }]}>,
// which mdast-util-to-string would skip.
function attributeText(node: { attributes?: unknown[] }): string {
  const out: string[] = [];
  for (const attr of (node.attributes ?? []) as { type: string; value?: unknown }[]) {
    if (attr.type !== "mdxJsxAttribute") continue;
    if (typeof attr.value === "string") out.push(attr.value);
    else if (attr.value && typeof attr.value === "object" && "value" in attr.value) {
      const src = String((attr.value as { value: unknown }).value);
      for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out.push(m[1]);
    }
  }
  return out.join(" ");
}

const INLINE_PARENTS = new Set(["paragraph", "heading", "emphasis", "strong", "delete", "link", "linkReference", "tableCell"]);

function nodeText(node: RootContent): string {
  switch (node.type) {
    case "mdxjsEsm":
    case "mdxFlowExpression":
    case "mdxTextExpression":
      return "";
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    default: {
      const parts: string[] = [];
      if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") parts.push(attributeText(node));
      if ("children" in node) for (const child of node.children as RootContent[]) parts.push(nodeText(child));
      // Inline runs (text, `code`, **bold**, links) join tight so "(`x`)" stays "(x)";
      // blocks (paragraphs, list items, cells, components) get a space between them.
      return parts.join(INLINE_PARENTS.has(node.type) ? "" : " ");
    }
  }
}

const processor = unified().use(remarkParse).use(remarkMdx).use(remarkGfm);

function sectionsOf(source: string, path: string): SearchSection[] {
  const tree = processor.runSync(processor.parse(source)) as Root;
  // rehype-slug slugs every heading (h1 included) in document order with one
  // slugger, so do the same here or duplicate titles would get the wrong id.
  const slugger = new GithubSlugger();
  const sections: SearchSection[] = [{ path, heading: "", id: "", text: "" }];
  for (const node of tree.children) {
    if (node.type === "heading") {
      const text = nodeText(node).trim();
      const id = slugger.slug(text);
      if (node.depth === 2 || node.depth === 3) {
        sections.push({ path, heading: text, id, text: "" });
        continue;
      }
    }
    const current = sections[sections.length - 1];
    current.text += " " + nodeText(node);
  }
  for (const s of sections) s.text = s.text.replace(/\s+/g, " ").trim();
  return sections.filter((s) => s.heading || s.text);
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".mdx") ? [join(dir, e.name)] : [],
  );
}

/**
 * Serves `virtual:search-index`: every page split into sections of plain text.
 * Search.tsx imports it lazily, so the index is its own chunk, fetched the
 * first time someone opens search rather than on every page load.
 */
export function searchIndexPlugin(pagesDir: string): Plugin {
  return {
    name: "docs-search-index",
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : undefined),
    load(id) {
      if (id !== RESOLVED_ID) return;
      const sections = walk(pagesDir).flatMap((file) => {
        this.addWatchFile(file);
        return sectionsOf(readFileSync(file, "utf8"), routePath(pagesDir, file));
      });
      return `export default ${JSON.stringify(sections)};`;
    },
    handleHotUpdate({ file, server }) {
      if (!file.endsWith(".mdx")) return;
      const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
      if (mod) server.moduleGraph.invalidateModule(mod);
    },
  };
}
