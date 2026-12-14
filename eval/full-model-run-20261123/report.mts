// Full model run (Nov 23): rewrite progress.md from prompts/results/ledger/runs. No network calls.
// Called by run.mts after every run; also runnable alone: node --import tsx eval/full-model-run-20261123/report.mts
import fs from "node:fs";
import { isRefusal } from "../../src/generation/refusal.ts";
const HERE = "eval/full-model-run-20261123";
const jl = (p: string) => fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const NAMES = ["granite", "glm", "gemma"];
const SETS = ["qasper-dev", "qasper-test", "ragbench-dev", "ragbench-test"];
const f1 = (x: number) => x.toFixed(1);
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");

export function writeReport() {
  const prompts = jl(`${HERE}/prompts.jsonl`);
  const setOf = new Map(prompts.map((p) => [p.id, p.set]));
  const ledger = jl(`${HERE}/ledger.jsonl`);
  const runs = jl(`${HERE}/runs.jsonl`);
  const L: string[] = [];
  L.push("# Full model run: progress", "", `Updated ${new Date().toISOString()} (rewritten after every run by report.mts).`, "");
  L.push("Answers per model. \"Refused\" = the answer matches the app's refusal sentences (src/generation/refusal.ts); "
    + "it is not a correctness grade (grading comes after the run).", "");
  L.push("| Model | Answered | Empty | Failed calls | Refused | Avg neurons | Avg in / out tokens | Avg seconds | Cut at 512 |", "|---|---|---|---|---|---|---|---|---|");
  const ok: Record<string, any[]> = {};
  for (const m of NAMES) {
    const rows = jl(`${HERE}/results-${m}.jsonl`);
    const good = rows.filter((r) => !r.error);
    ok[m] = good;
    const empty = rows.filter((r) => r.error === "empty answer").length;
    const failed = rows.filter((r) => r.error && r.error !== "empty answer").length;
    const avg = (k: string) => (good.length ? good.reduce((s, r) => s + (r[k] ?? 0), 0) / good.length : 0);
    L.push(`| ${m} | ${good.length + empty} / ${prompts.length} | ${empty} | ${failed} | ${good.filter((r) => isRefusal(r.answer)).length} (${pct(good.filter((r) => isRefusal(r.answer)).length, good.length)}) `
      + `| ${f1(avg("neurons"))} | ${Math.round(avg("promptTokens"))} / ${Math.round(avg("outputTokens"))} | ${f1(avg("ms") / 1000)} | ${good.filter((r) => r.finish === "length").length} |`);
  }
  L.push("", "By set (answered / questions):", "", `| Set | Questions | ${NAMES.join(" | ")} |`, `|---|---|${NAMES.map(() => "---").join("|")}|`);
  for (const s of SETS) {
    const total = prompts.filter((p) => p.set === s).length;
    L.push(`| ${s} | ${total} | ${NAMES.map((m) => ok[m].filter((r) => setOf.get(r.id) === s).length).join(" | ")} |`);
  }
  const days = [...new Set(ledger.map((l) => l.day))].sort();
  L.push("", "Neurons by UTC day (from ledger.jsonl, every call counted):", "", `| UTC day | Calls | ${NAMES.join(" | ")} | Total |`, `|---|---|${NAMES.map(() => "---").join("|")}|---|`);
  for (const d of days) {
    const x = ledger.filter((l) => l.day === d);
    const by = NAMES.map((m) => x.filter((l) => l.name === m).reduce((s, l) => s + (l.neurons ?? 0), 0));
    L.push(`| ${d} | ${x.length} | ${by.map(f1).join(" | ")} | ${f1(by.reduce((a, b) => a + b, 0))} |`);
  }
  const all = ledger.reduce((s, l) => s + (l.neurons ?? 0), 0);
  const left = NAMES.reduce((s, m) => {
    const per = ok[m].length ? ok[m].reduce((a, r) => a + r.neurons, 0) / ok[m].length : 0;
    return s + per * (prompts.length - ok[m].length);
  }, 0);
  L.push("", `Total so far: ${f1(all)} neurons. Estimated left at the current averages: ${Math.round(left)} neurons (~${Math.ceil(left / 5000)} days at 5,000).`);
  L.push("", "Runs (runs.jsonl):", "", "| Started (UTC) | Cap | Spent this run | Day total | Answered | Stopped because |", "|---|---|---|---|---|---|");
  for (const r of runs) L.push(`| ${r.started.slice(0, 16).replace("T", " ")} | ${r.cap} | ${f1(r.spentThisRun)} | ${f1(r.spentToday)} | ${r.answered} | ${r.stop} |`);
  fs.writeFileSync(`${HERE}/progress.md`, L.join("\n") + "\n");
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("report.mts")) writeReport();
