// Full model run: rough automatic grade, only on questions all three models have answered. No network calls.
// A first look, not the final grade (terse-but-right and right-but-reworded answers can be miscounted; read the
// changed cases by hand before quoting numbers).
//  - Refusal = matches src/generation/refusal.ts.
//  - QASPER: unanswerable (every reference unanswerable) -> right if refused. Yes/no reference -> the answer opens with
//    the same yes/no. Otherwise "covers" = >= 50% of the content words of the best reference (free-form or spans) are
//    in the answer (QASPER's usual metric is token F1; recall is used because these answers are full sentences).
//  - Ordinary PDFs: tat/financebench -> every number in the reference appears in the answer (commas, $, % ignored;
//    a number may appear rounded to 1 decimal). nq/feta -> >= 50% content-word recall.
// Run (repo root): node --import tsx eval/full-model-run-20261123/grade.mts  -> grade.json + table on stdout
import fs from "node:fs";
import { isRefusal } from "../../src/generation/refusal.ts";
const HERE = "eval/full-model-run-20261123";
const jl = (p: string) => fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const NAMES = ["granite", "glm", "gemma"];
const STOP = new Set("a an the of in on at to for and or is are was were be been by with as that this it its from which what who how do does did their they them than then into over per".split(" "));
const words = (s: string) => (s.toLowerCase().replace(/bibref\d+|tabref\d+|figref\d+/g, " ").match(/[a-z0-9]+(?:\.[0-9]+)?/g) ?? []).filter((w) => !STOP.has(w));
const recall = (ref: string, ans: string) => { const r = [...new Set(words(ref))]; if (!r.length) return null; const a = new Set(words(ans)); return r.filter((w) => a.has(w)).length / r.length; };
const nums = (s: string) => (s.replace(/(\d),(?=\d{3})/g, "$1").match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
function numbersMatch(ref: string, ans: string) {
  const R = nums(ref), A = nums(ans);
  if (!R.length) return (recall(ref, ans) ?? 0) >= 0.5;
  return R.every((x) => A.some((y) => Math.abs(y - x) < 1e-9 || Math.abs(Math.abs(y) - Math.abs(x)) <= 0.05 + 1e-9 || Math.round(Math.abs(y) * 10) === Math.round(Math.abs(x) * 10)));
}
function grade(p: any, answer: string): { kind: string; right: boolean | null } {
  const refused = isRefusal(answer);
  if (p.source === "qasper") {
    const refs: any[] = p.reference ?? [];
    if (refs.length && refs.every((r) => r.unanswerable)) return { kind: "unanswerable", right: refused };
    if (refused) return { kind: "answerable", right: false };
    const yn = refs.filter((r) => r.yes_no !== null && r.yes_no !== undefined);
    if (yn.length) {
      const first = answer.trim().toLowerCase().match(/^(yes|no)\b/)?.[1];
      return { kind: "answerable", right: first ? yn.some((r) => (r.yes_no ? "yes" : "no") === first) : false };
    }
    const scores = refs.filter((r) => !r.unanswerable).map((r) => recall(r.free_form_answer || (r.extractive_spans ?? []).join(" "), answer)).filter((x) => x !== null) as number[];
    return { kind: "answerable", right: scores.length ? Math.max(...scores) >= 0.5 : null };
  }
  if (refused) return { kind: "answerable", right: false };
  const ref = String(p.reference ?? "");
  if (p.source === "tat" || p.source === "financebench") return { kind: "answerable", right: numbersMatch(ref, answer) };
  const r = recall(ref, answer);
  return { kind: "answerable", right: r === null ? null : r >= 0.5 };
}

const P = new Map<string, any>(jl(`${HERE}/prompts.jsonl`).map((p) => [p.id, p]));
const R = Object.fromEntries(NAMES.map((m) => [m, new Map<string, any>(jl(`${HERE}/results-${m}.jsonl`).filter((r) => !r.error).map((r) => [r.id, r]))]));
const ids = [...P.keys()].filter((id) => NAMES.every((m) => R[m].has(id)));
const groups = (p: any) => [p.set.startsWith("qasper") ? "QASPER" : "Ordinary PDFs", p.source === "qasper" ? null : `  ${p.source}`].filter(Boolean) as string[];
type Cell = { n: number; right: number; refused: number; ungraded: number };
const table = new Map<string, Record<string, Cell>>();
const rows: any[] = [];
for (const id of ids) {
  const p = P.get(id);
  const row: any = { id, set: p.set, source: p.source, group: p.group, goldInPrompt: p.goldInPrompt?.length > 0 };
  for (const m of NAMES) {
    const g = grade(p, R[m].get(id).answer);
    row[m] = g.right;
    const keys = ["All", ...groups(p), g.kind === "unanswerable" ? "Unanswerable (QASPER)" : p.goldInPrompt?.length ? "Answer chunk in prompt" : "Answer chunk not in prompt"];
    for (const k of keys) {
      const t = table.get(k) ?? Object.fromEntries(NAMES.map((x) => [x, { n: 0, right: 0, refused: 0, ungraded: 0 }]));
      const c = t[m]; c.n++; if (g.right === null) c.ungraded++; else if (g.right) c.right++;
      if (isRefusal(R[m].get(id).answer)) c.refused++;
      table.set(k, t);
    }
  }
  rows.push(row);
}
const order = ["All", "QASPER", "Ordinary PDFs", "  financebench", "  tat", "  feta", "  nq", "Answer chunk in prompt", "Answer chunk not in prompt", "Unanswerable (QASPER)"];
const out: string[] = [`Rough automatic grade on ${ids.length} questions answered by all three models (right / graded; refused in brackets)`, "",
  `| Group | Questions | ${NAMES.join(" | ")} |`, `|---|---|${NAMES.map(() => "---").join("|")}|`];
for (const k of order) {
  const t = table.get(k); if (!t) continue;
  out.push(`| ${k.trim()} | ${t[NAMES[0]].n} | ${NAMES.map((m) => { const c = t[m]; const g = c.n - c.ungraded; return `${c.right}/${g} (${g ? Math.round((100 * c.right) / g) : 0}%) [${c.refused}]`; }).join(" | ")} |`);
}
console.log(out.join("\n"));
fs.writeFileSync(`${HERE}/grade.json`, JSON.stringify({ at: new Date().toISOString(), questions: ids.length, table: Object.fromEntries(table), rows }, null, 1));
fs.writeFileSync(`${HERE}/grade.md`, out.join("\n") + "\n");
