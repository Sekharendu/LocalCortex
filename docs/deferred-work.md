# Deferred work

Picked up after the UI redesign (§6 NDJSON steps and sources) is finished. Newest first.

## 1. "Failed to read documentId=… from 'rag'": reranker freezes the API (RCA 2026-12-12)

**Symptom.** Some chat questions fail with `Failed to read documentId='…' from 'rag'`
(`src/retrieval/vectorStore.ts:335`, `chunksByDocumentId`), at the context step right after
rerank. Intermittent: the same question works minutes later, with no restart. Qdrant logs no
failure, because the failed request never reaches it.

**Root cause.** The local reranker (`src/retrieval/localReranker.ts`, int8 bge-reranker-v2-m3
via `@huggingface/transformers`) blocks the API's event loop for seconds. While it is blocked,
Qdrant closes the idle keep-alive socket (about 5 s), but Node can't notice. The next Qdrant
call (the context step's `scroll`) is written to the dead socket and fails with
`fetch failed ← read ECONNRESET`. `CollectionError` keeps that only in `cause`, which is never
logged, so only "Failed to read…" is visible.

**Evidence** (throwaway scripts, no code changed):
- Open Qdrant connection, event loop blocked then `chunksByDocumentId`: 3 s ok, 6 s ok,
  **8 s `ECONNRESET`**. The same gaps with the loop free (plain waiting): all ok.
- Event-loop freezes measured during real questions in the handbook Space: **rerank 2–6.7 s**
  (several per question), **context ~2 s** (llama3 token counting).
- Fails more when the PC is loaded (Ollama holding 5+ GB of Docker's 7.64 GB), which
  stretches the freezes.

**Also affected while the loop is frozen.** The whole API: `/health`, Stop (abort), other
requests, and NDJSON step events, which arrive in bursts after a freeze.

**Plan:**
1. Log the full `cause` chain in the server's error paths (the 503 / NDJSON `error` line), so
   the next failure shows its real reason.
2. Retry Qdrant **reads** (`scroll`, `query`, `count`) once on connection errors
   (`ECONNRESET`, "other side closed", `fetch failed`). They are safe to repeat; writes are not
   retried.
3. Root fix: run reranker scoring off the main thread (a `worker_threads` worker that owns the
   ONNX model). First measure what blocks: tokenizing in JS or `session.run`.
4. Tests:
   - a local keep-alive HTTP server plus a blocked loop reproduces the failure, and the retry
     makes it pass;
   - an event-loop-lag check around rerank fails above about 500 ms.
5. Reduce the ~2 s freeze in context assembly (token counting over whole documents).
6. Record the decision in `docs/decisions.md` once the direction is approved.

## 2. Parallel answers in different chats

`web/src/state/chat.tsx` keeps one live stream for the app, so a second chat can't ask while
one is answering. Right for local llama3 (Ollama answers one at a time), unnecessary for
Cloudflare models. Plan: one stream per conversation; keep the one-at-a-time rule for the local
model only.

## 3. Bring `v2/accounts` in line with this branch

The Cloudflare Worker proxy with per-user neuron limits (`worker/`, Firebase login,
`UsageMeter`) lives on `v2/accounts` (WIP commits `ae71f6d`, `abba27b`, worktree
`.claude/worktrees/accounts`). This branch calls Cloudflare directly with local keys.

## 4. Dev setup

- `pnpm dev` doesn't load `.env`. Use `npx tsx watch --env-file=.env src/server.ts`, or change
  the script to `tsx watch --env-file-if-exists=.env src/server.ts`. Docker Compose already
  reads `.env`.
- An old API started 2026-12-05 is still running on port 3011 (PID 26504). Stop it.

## 5. Also postponed

- Part F: health status screen.
- Guidance messages for port conflicts.
