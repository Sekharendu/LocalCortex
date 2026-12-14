# Full model run: all 1,676 questions × 3 Cloudflare models (started Nov 23)

The user asked for it on Nov 23: "run all the tests … for today i am free to consume all the 10k … from tomorrow run till 5k
token cap hits and record it (only if i say to run more you will) … schedule this task to run automatically".

## What runs
- **Questions (1,676):** QASPER dev 610 + test 261 (871), and RAGBench ordinary PDFs dev 565 + test 240 (805).
- **Models:** Granite 4.0 Micro, GLM 4.7 Flash and Gemma 4 26B on Cloudflare Workers AI. The call format and settings are the same as
  `eval/model-swap-20261122/run.mts`: system `C_SYSTEM_PROMPT`, `max_tokens` 512, thinking off for GLM and Gemma.
- **Prompts are frozen first** (`prompts.jsonl`), so every model answers the same text. The setup is the final-test one (Nov 17):
  1. Hybrid search, top 20, inside the question's own document (`candidates.mts`).
  2. The local int8 bge-reranker-v2-m3 scores those candidates (`score_pairs.py`). Earlier scores are reused when the query text is identical.
  3. The two orders are blended 50/50 and the top 10 are kept.
  4. `selectPassages` → `buildPrompt` (`build-prompts.mts`).
  No Cloudflare calls happen before `run.mts`.

## Neuron cap
- **2026-11-23 (UTC day):** up to 10,000 neurons (`--cap 10000`, run once by hand).
- **From 2026-11-24:** 5,000 per UTC day. The Windows scheduled task **"LocalCortex full model run"** runs `daily.cmd` at
  06:00 IST (00:30 UTC, after Cloudflare's 05:30 IST reset). If the PC was asleep or off, it runs when the PC is next available.
  - **Retries (added Nov 24):** the task repeats every 2 hours until midnight IST (06:00, 08:00 … 00:00 IST, i.e. up to 18:30 UTC).
    - Why: on Nov 24 Cloudflare kept answering 429 "daily free allocation used up" (code 4006) after the 00:00 UTC reset,
      while the dashboard showed 0/10k. This was possibly linked to the open incident
      "Workers API – Delayed or Inconsistent Responses" (cloudflarestatus.com/incidents/00dp7cliyqqt).
    - A refused call costs nothing. A retry on a day that already reached 5,000 stops at once, so the cap is unchanged.
- `ledger.jsonl` records every Cloudflare call, failed ones included, with the neurons Cloudflare reported.
  - The runner sums the current UTC day's lines before each call.
  - It skips a call if that call's worst case (the model's highest neurons for one call so far × 1.15) could take the day over the cap.
  - So a manual run on the same day cannot push the total past 5,000 either.
- The cap goes up only when the user asks. Then run
  `node --env-file=.env --import tsx eval/full-model-run-20261123/run.mts --cap <N>`.
- Order: questions are shuffled once (sha1 of the id). Each question goes through all three models before the next starts.
  So at any point the models have answered the same questions, and all four sets show up early.

## Where the results are
| File | What |
|---|---|
| `progress.md` | **Read this first.** Rewritten after every run: answered per model and set, neurons per day, runs, and an estimate of what is left |
| `results-{granite,glm,gemma}.jsonl` | One line per answer: id, set, answer, neurons, tokens, ms, finish reason, error |
| `ledger.jsonl` | One line per Cloudflare call: UTC day, model, id, HTTP status, neurons |
| `runs.jsonl` | One line per run: cap, spent, why it stopped |
| `daily.log` | Console output of the scheduled runs |
| `prompts.jsonl` | The frozen prompts with the reference answer, labelled answer chunks, `goldInPrompt` and the gate shortcut (`topDense >= 0.63`) |

Answers are not graded yet. "Refused" in `progress.md` is a pattern match only. Grading is done after the run, against the
`reference` field of `prompts.jsonl`.

## Rebuilding the prompts (only if needed)
Needs the eval Qdrant (`docker start eval-qasper-full2-20261028-primary-r3-qdrant`, port 36333), Ollama, and the X: drive.
```
node --import tsx eval/full-model-run-20261123/candidates.mts copy-test
node --import tsx eval/full-model-run-20261123/candidates.mts qasper-dev-pdf   # then qasper-dev-docx, ragbench-dev
X:/LocalCortex-rerank-test/venv/Scripts/python.exe -X utf8 eval/full-model-run-20261123/score_pairs.py
node --import tsx eval/full-model-run-20261123/build-prompts.mts
```

## Stopping it
In PowerShell: `Unregister-ScheduledTask -TaskName "LocalCortex full model run"` (or disable the task in Task Scheduler).
