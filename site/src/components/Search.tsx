import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { flatPages } from "../nav";
import type { SearchSection } from "../lib/search-index";
import { SearchIcon, CloseIcon } from "./Icons";

// Full-text search over every page, section by section (one result per h2/h3),
// opened with the search button or Ctrl/Cmd K. The index is built from the MDX
// sources at build time (src/lib/search-index.ts) and fetched the first time
// search opens, so it costs nothing on a normal page load.

interface Result {
  key: string;
  to: string;
  title: string;
  /** "Page › Section" for a section hit; empty for a page-level hit. */
  heading: string;
  snippet: string;
}

const pageOrder = new Map(flatPages.map((p, i) => [p.path, i]));
const pageTitle = new Map(flatPages.map((p) => [p.path, p.title]));
const MAX_RESULTS = 25;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function count(haystack: string, needle: string): number {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

// A window of text around the first hit, cut at word boundaries.
function snippetAround(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const hits = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const at = hits.length ? Math.min(...hits) : 0;
  let start = Math.max(0, at - 60);
  let end = Math.min(text.length, at + 140);
  if (start > 0) start = text.indexOf(" ", start) + 1 || start;
  if (end < text.length) end = text.lastIndexOf(" ", end) > at ? text.lastIndexOf(" ", end) : end;
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}

function search(sections: SearchSection[], query: string): Result[] {
  const phrase = query.trim().toLowerCase();
  const terms = phrase.split(/\s+/).filter(Boolean);
  if (!terms.length) return [];

  const scored: { score: number; order: number; result: Result }[] = [];
  for (const s of sections) {
    const title = pageTitle.get(s.path);
    if (!title) continue; // not in the sidebar (e.g. an unlisted page)
    const t = title.toLowerCase();
    const h = s.heading.toLowerCase();
    const body = s.text.toLowerCase();
    // Every word must appear somewhere in the section, its heading or its page title.
    if (!terms.every((w) => t.includes(w) || h.includes(w) || body.includes(w))) continue;

    let score = 0;
    if (h.includes(phrase)) score += 12;
    if (!s.heading && t.includes(phrase)) score += 10;
    for (const w of terms) {
      if (h.includes(w)) score += 4;
      if (t.includes(w)) score += 2;
      score += Math.min(count(body, w), 5);
    }
    if (terms.length > 1 && body.includes(phrase)) score += 6;

    scored.push({
      score,
      order: pageOrder.get(s.path) ?? 999,
      result: {
        key: `${s.path}#${s.id}`,
        to: s.id ? `${s.path}#${s.id}` : s.path,
        title,
        heading: s.heading,
        snippet: snippetAround(s.text, terms),
      },
    });
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, MAX_RESULTS).map((s) => s.result);
}

function Highlight({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}

export default function Search() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [sections, setSections] = useState<SearchSection[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    requestAnimationFrame(() => inputRef.current?.focus());
    if (!sections) import("virtual:search-index").then((m) => setSections(m.default));
  }, [open, sections]);

  const terms = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);

  const results: Result[] = useMemo(() => {
    if (!terms.length) {
      return flatPages.map((p) => ({ key: p.path, to: p.path, title: p.title, heading: "", snippet: p.description }));
    }
    return sections ? search(sections, query) : [];
  }, [terms, query, sections]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function go(r: Result | undefined) {
    if (!r) return;
    setOpen(false);
    navigate(r.to);
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    }
  }

  return (
    <>
      <button type="button" className="search-trigger" onClick={() => setOpen(true)} aria-label="Search">
        <SearchIcon />
        <span>Search…</span>
        <kbd>Ctrl K</kbd>
      </button>

      {open && (
        <div className="search-overlay" onClick={() => setOpen(false)}>
          <div className="search-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="search-modal-input">
              <SearchIcon />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Search the docs…"
                aria-label="Search the docs"
              />
              <button type="button" className="icon-button" aria-label="Close search" onClick={() => setOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            <ul className="search-results" ref={listRef}>
              {terms.length > 0 && !sections && <li className="search-empty">Loading…</li>}
              {terms.length > 0 && sections && results.length === 0 && (
                <li className="search-empty">Nothing matches "{query}"</li>
              )}
              {results.map((r, i) => (
                <li key={r.key}>
                  <button
                    type="button"
                    data-index={i}
                    className={i === active ? "is-active" : undefined}
                    onMouseMove={() => setActive(i)}
                    onClick={() => go(r)}
                  >
                    <span className="search-result-title">
                      {r.title}
                      {r.heading && (
                        <>
                          <span className="search-result-sep"> › </span>
                          <Highlight text={r.heading} terms={terms} />
                        </>
                      )}
                    </span>
                    {r.snippet && (
                      <span className="search-result-desc">
                        <Highlight text={r.snippet} terms={terms} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
