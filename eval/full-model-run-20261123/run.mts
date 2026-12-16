// Full model run (Nov 23): answer every frozen prompt (prompts.jsonl, 1,676) with all three Cloudflare models, under a
// daily Neuron cap the user set: 10,000 on 2026-11-23, then 5,000 per day. The script never raises the cap; a bigger
// run happens only when the user asks for one (pass --cap yourself).
//  - Day = UTC day (the Cloudflare free allocation resets at 00:00 UTC = 05:30 IST).
//  - ledger.jsonl gets one line per Cloudflare call (failed ones too) with the neurons Cloudflare reported. Spend for a
//    day = sum of its ledger lines. Before each call the runner checks spend + worst-case cost of that call (most neurons
//    this model has used for one call so far x 1.15, or a default before the first call) <= cap; otherwise it stops.
//  - Order: questions in a fixed shuffled order (sha1 of id), so every set shows up early; each question goes through all
//    three models (granite, glm, gemma) before the next one, so partial results compare models on the same questions.
//    Resumable: answered (model, id) pairs are skipped.
//  - Call format as eval/model-swap-20261122/run.mts: messages [system C_SYSTEM_PROMPT, user prompt], max_tokens 512,
//    thinking off for GLM and Gemma. Stops on HTTP 401/403/429. Up to 3 attempts on network or 5xx errors.
//  - One run at a time: run.lock holds the pid; a lock left by a dead process is taken over.
//  - After every run: a line in runs.jsonl and progress.md is rewritten (report.mts).
// Run (repo root): node --env-file=.env --import tsx eval/full-model-run-20261123/run.mts [--cap 5000] [--dry]
import fs from "node:fs";
import crypto from "node:crypto";
const HERE = "eval/full-model-run-20261123";
const { C_SYSTEM_PROMPT } = await import("../../src/generation/promptVariants.ts");
const MODELS = {
  granite: { model: "@cf/ibm-granite/granite-4.0-h-micro", extra: {}, guess: 12 },
  glm: { model: "@cf/zai-org/glm-4.7-flash", extra: { chat_template_kwargs: { enable_thinking: false } }, guess: 40 },
  gemma: { model: "@cf/google/gemma-4-26b-a4b-it", extra: { chat_template_kwargs: { enable_thinking: false } }, guess: 70 },
} as const;
type Name = keyof typeof MODELS;
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg("--cap") ?? 5000);
const DRY = process.argv.includes("--dry");
if (!(CAP > 0)) throw new Error("--cap must be a positive number");
const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim(), token = process.env.CLOUDFLARE_API_TOKEN?.trim();
if (!DRY && (!account || !token)) throw new Error("CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN missing (run with --env-file=.env)");

const jl = (p: string) => fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const LOCK = `${HERE}/run.lock`;
function lock() {
  try { fs.writeFileSync(LOCK, String(process.pid), { flag: "wx" }); return; } catch {}
  const pid = Number(fs.readFileSync(LOCK, "utf8"));
  let alive = false;
  try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.log(`STOP: another run is active (pid ${pid}).`); process.exit(3); }
  fs.writeFileSync(LOCK, String(process.pid));
}
if (!DRY) lock();
const unlock = () => { try { if (fs.readFileSync(LOCK, "utf8") === String(process.pid)) fs.unlinkSync(LOCK); } catch {} };
process.on("exit", unlock);
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

const prompts = jl(`${HERE}/prompts.jsonl`);
if (!prompts.length) throw new Error("prompts.jsonl is empty; run build-prompts.mts first");
const h = (s: string) => crypto.createHash("sha1").update(s).digest("hex");
const order = [...prompts].sort((a, b) => h(a.id).localeCompare(h(b.id)));
const names = Object.keys(MODELS) as Name[];
const done = new Map<Name, Set<string>>(names.map((m) => [m, new Set(jl(`${HERE}/results-${m}.jsonl`).filter((r) => !r.error || r.error === "empty answer").map((r) => r.id))]));
const ledger = jl(`${HERE}/ledger.jsonl`);
const maxSeen = new Map<Name, number>(names.map((m) => [m, Math.max(0, ...ledger.filter((l) => l.name === m).map((l) => l.neurons ?? 0))]));
const spentToday = () => ledger.filter((l) => l.day === day()).reduce((s, l) => s + (l.neurons ?? 0), 0);
const worst = (m: Name) => (maxSeen.get(m)! > 0 ? maxSeen.get(m)! * 1.15 : MODELS[m].guess);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const started = new Date().toISOString(), spentBefore = spentToday();
let calls = 0, answered = 0, stop = "all prompts answered";
console.log(`run ${started} day=${day()} cap=${CAP} spentToday=${spentBefore.toFixed(1)} prompts=${prompts.length}${DRY ? " DRY" : ""}`);
outer: for (const p of order) {
  for (const m of names) {
    if (done.get(m)!.has(p.id)) continue;
    if (spentToday() + worst(m) > CAP) { stop = `cap: spent ${spentToday().toFixed(1)} of ${CAP}; next ${m} call could cost ${worst(m).toFixed(1)}`; break outer; }
    if (DRY) { stop = "dry run"; console.log(`next: ${m} ${p.id} (worst case ${worst(m).toFixed(1)})`); break outer; }
    const cfg = MODELS[m];
    const body = { messages: [{ role: "system", content: C_SYSTEM_PROMPT }, { role: "user", content: p.prompt }], max_tokens: 512, ...cfg.extra };
    let rec: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (attempt > 1 && spentToday() + worst(m) > CAP) break;
      const t0 = performance.now();
      let http = 0, j: any = null, netErr = "";
      try {
        const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${cfg.model}`, {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
        http = res.status;
        j = await res.json().catch(() => null);
      } catch (e) { netErr = String(e); }
      calls++;
      const ms = Math.round(performance.now() - t0);
      const result = j?.result ?? {};
      const neurons: number | null = Number.isFinite(result.usage?.neurons) ? result.usage.neurons : null;
      const at = new Date();
      const L = { at: at.toISOString(), day: day(at), name: m, id: p.id, http, neurons };
      ledger.push(L);
      fs.appendFileSync(`${HERE}/ledger.jsonl`, JSON.stringify(L) + "\n");
      if (neurons && neurons > maxSeen.get(m)!) maxSeen.set(m, neurons);
      const msg = result.choices?.[0]?.message ?? {};
      const raw: string = typeof msg.content === "string" ? msg.content : typeof result.response === "string" ? result.response : "";
      const think = raw.match(/<think>[\s\S]*?<\/think>/g) ?? [];
      const answer = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      const reasoning = String(msg.reasoning_content ?? msg.reasoning ?? "") + think.join("");
      const ok = http === 200 && j?.success !== false && neurons !== null;
      rec = { n: p.n, id: p.id, set: p.set, source: p.source, group: p.group, model: cfg.model, attempt, http, ms, usage: result.usage ?? null, neurons,
        promptTokens: result.usage?.prompt_tokens ?? null, outputTokens: result.usage?.completion_tokens ?? null,
        finish: result.choices?.[0]?.finish_reason ?? result.finish_reason ?? null, reasoningChars: reasoning.length, answer, at: L.at,
        error: ok ? (answer ? undefined : "empty answer") : (netErr || JSON.stringify(j?.errors ?? j ?? null).slice(0, 300)) };
      if (ok || [401, 403, 429].includes(http)) break;
      await sleep(3000 * attempt);
    }
    if (!rec) { stop = `cap reached before retrying ${m} ${p.id}`; break outer; }
    fs.appendFileSync(`${HERE}/results-${m}.jsonl`, JSON.stringify(rec) + "\n");
    if (!rec.error || rec.error === "empty answer") { done.get(m)!.add(p.id); answered++; }
    console.log(`${m} ${p.id} http=${rec.http} ${rec.ms}ms in=${rec.promptTokens} out=${rec.outputTokens} neurons=${rec.neurons?.toFixed?.(2)} today=${spentToday().toFixed(1)} ${rec.error ?? ""}`);
    if ([401, 403, 429].includes(rec.http)) { stop = `HTTP ${rec.http} from Cloudflare`; break outer; }
  }
}
const run = { started, ended: new Date().toISOString(), day: day(), cap: CAP, spentBefore: +spentBefore.toFixed(2),
  spentThisRun: +(spentToday() - spentBefore).toFixed(2), spentToday: +spentToday().toFixed(2), calls, answered, stop };
console.log("STOP:", JSON.stringify(run));
if (!DRY) {
  fs.appendFileSync(`${HERE}/runs.jsonl`, JSON.stringify(run) + "\n");
  const { writeReport } = await import("./report.mts");
  writeReport();
}
process.exit(0);
