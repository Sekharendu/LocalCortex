# Project decisions

## 2026-10-27 — Cloudflare generation (CF-1)

Status: approved for implementation; release not authorized. User approved plan CF-1.

Direction: use Cloudflare Workers AI `@cf/qwen/qwen3-30b-a3b-fp8` for answers and guarded follow-up rewriting, with backend-only credentials. Keep local nomic embeddings, Qdrant, document storage, retrieval gates, Postgres, prompt construction and citation contracts. Remove the mandatory local llama3 download.

Reason: remove the large local generation-model download and CPU generation dependency for V2.

Thinking: use Cloudflare's documented `raw: true` manual chat template support and Qwen's exact published no-thinking assistant prefix (an empty, closed think block). This combines documented capabilities; it is not an undocumented Cloudflare thinking flag or a live-verified guarantee. Sources: [model schema](https://developers.cloudflare.com/workers-ai/models/qwen3-30b-a3b-fp8/), [raw prompting](https://developers.cloudflare.com/workers-ai/features/prompting/), [Qwen tokenizer template](https://huggingface.co/Qwen/Qwen3-30B-A3B-FP8/blob/main/tokenizer_config.json), checked 2026-10-27.

Limits: answers omit `max_tokens` and use Cloudflare's documented 2000-token default; rewrites explicitly use 48 output tokens and temperature 0. The existing 512-token context reserve is not an answer cap. Retained llama3 tokenizer/context accounting is an approximation for Qwen, not a provider window setting.

Alternatives: retain mandatory Ollama generation (rejected for this task); use an SDK (unnecessary dependency); pass undocumented thinking flags (rejected). Optional local mode, Groq fallback, quotas, authentication and model comparisons are excluded.

Privacy: questions, selected passages (possibly whole small documents), relevant conversation history and rewrite inputs are sent to Cloudflare. Local storage and embedding behavior remain unchanged. No provider retention/training guarantees are asserted here.

Validation: user deliberately limits validation to one short synthetic live inference call with a tiny output cap, only if credentials exist; otherwise report blocked. No suites, typechecks, builds, ingestion or evaluations. Static independent review follows. Streaming, cancellation, rewrite quality, refusals, memory/concurrency behavior and the complete application remain unverified at runtime.

Implementation smoke result: BLOCKED — both required Cloudflare variables were absent when the single smoke runner was invoked; no inference request was sent. No runtime behavior is established by this result.

## 2026-10-28 — Native raw completion parsing (CF-2)

Status: simplified correction approved by the user. The reviewed CF-1 baseline was committed and pushed first as `724d812b8da5cd02981147299c383e7471919ff7`; this correction is a separate, uncommitted revision pending review.

Confirmed root cause: observed Cloudflare native raw responses put generated content in `choices[0].text`. CF-1 incorrectly read chat-style `message.content` and `delta.content`, so valid generated text was not extracted.

Direction: read only native `choices[0].text` for synchronous and streaming generation. Accept the observed usage metadata forms (empty choices with usage, or usage with no choices and an empty response). Do not append the top-level response field as a second text source. Preserve generation errors, completion/empty-output guards, cancellation and cleanup, prompts/citations, the 48-token rewrite limit and the provider-default answer cap.

Alternatives: broad chat/raw compatibility and top-level text fallbacks were deliberately excluded in favor of the observed endpoint's simpler shape. No unrelated refactoring.

Validation: static inspection against the observed response shapes only. No new inference calls, smoke reruns, tests, typechecks, builds or evaluations. Earlier CF-1's missing-credential smoke result remains a historical result; it does not validate this correction. End-to-end streaming/cancellation, follow-up and answer quality remain unverified.

## 2026-10-29 — QH-SCOPE-1: explicit document scope and separate hybrid evaluation

Status: implemented under approved QH-SCOPE-1; independently reviewed after four corrected findings; full 871-case hybrid execution and fixed 200-case reference assessment completed.

Direction: constrain dense and hybrid retrieval to uniquely resolved user-visible document/title/version references from live indexed headers. Missing/deleted/ambiguous identities fail closed. Keep the current persona, model, thresholds and chunking. Create an independent 871-case hybrid arm and a same-source local dense/hybrid retrieval comparison, preserving the old dense baseline.

Reason: global retrieval could substitute another document after an explicitly named source was deleted. An environment-only hybrid switch would also leave the existing evaluation runner's hardcoded dense mode unchanged and violate its source freeze.

Alternatives: API-only IDs would not cover natural-language document references; permissive fuzzy matching/latest-version selection could silently substitute identities; a second dense answer arm would require another 871 hosted answers. The approved bounded literal resolver and local mode-only comparison avoid these tradeoffs. See docs/evaluation/qasper-hybrid-scope.md. No model/prompt condition-binding fix is included.

QH-SCOPE-1 outcome: exact-case hybrid execution completed 871/871 with no errors or quota/auth stops and preserved dense evidence. Same-source local retrieval did not establish a general hybrid advantage; fixed-sample reference-complete cases changed 46 to 44 and answerable-annotation refusals 68 to 72. This does not justify claiming answer-quality improvement or changing retrieval defaults. Explicit scope enforcement remains the accepted safety direction; hybrid was evaluated as requested without prompt/model/chunking changes. Existing condition-transfer and broader retrieval/answer completeness problems remain outside this approved change.


## 2026-11-02 — RERANK-1: optional hosted cross-encoder reranking

Status: direction explicitly approved by the user ("yeah approved"); implementation pending independent review.

Direction: keep reranking disabled by default. When enabled, rerank up to 50 scoped candidates through the existing retrieval gates using the fixed Cloudflare native @cf/baai/bge-reranker-base model, select the requested final topK, and retain original relevance scores with a separate rerankScore. Preserve original query/rewrite policy, text, scope and citations; honor rerank priority during context selection.

Reason: assess whether a cross-encoder can improve candidate ordering without replacing relevance gates, silently widening scope, changing prompts, or installing a local model. Alternatives: unchanged ranking remains the default; local deployment and a new SDK/dependency were excluded; score replacement and silent provider fallback were rejected.

Failure/resource policy: typed fail-closed errors, 15-second deadline through body consumption, two in-flight calls per process with immediate saturation rejection, no retries, and bounded UTF-8 inputs preserved without truncation. Byte limits are resource bounds, not BGE token accounting; Cloudflare documents 512 input tokens but hosted truncation remains unverified. No custom pools, database change, persistent candidate cache or new query transformation.

Evaluation: frozen saved dev candidate pools and unchanged split/gold; sample fixed before outcomes. Live calls require verified free-only billing protection and remaining quota, at most four synthetic and forty dev calls serially with no retries. Token verification succeeded but billing/subscription reads returned 403, so no hosted inference ran and no reranker or answer-quality improvement is claimed.

## 2026-11-05 — Prompt C and expanded answer profile

Status: user authorized application defaults and dev-only end-to-end evaluation; no push/deployment authorized.

Direction: default to C,15hits,3200 long-document context,5000 total local budget and explicit512-token answer output. Preserve strict A/5/1200/4096 behind RAG_PROFILE=legacy and request-local answerProfile. Preserve shorter48-token rewrite limits. Keep retrieval mode/gates and reranker defaults unchanged; evaluation explicitly uses hybrid with reranking off.

Reason: fixed dev prompt experiment produced32/40adequate with C versus29/40strict, with3improvements and no regressions; C removed B's false extra caveats. Two wrong refusals remain. The larger stratified evaluation is required before claiming broader quality.

Alternatives: retain strict default; adopt B (rejected because it introduced false gap statements). Selection of a dev paper is passed as existing internal documentScope so evaluation never scans held-out document headers. No test-paper reads or changes.

## 2026-11-13 — Hybrid search default; nomic embeddings kept

Status: in the app (`RETRIEVE_MODE` defaults to hybrid).

Direction: hybrid (dense + sparse, RRF) is the default search mode, gate unchanged at 0.63. Keep nomic-embed-text.

Reason: on 570 answerable QASPER dev questions (own paper, top 15, gate on), hybrid put the answer chunk in the model's context for 455 vs 447 for dense; gate-off top 5 357 vs 340. qwen3-embedding 0.6B lost 4–6 points on 139 questions and is 2.3× bigger (639 MB vs 274 MB).

Alternatives: dense default (slightly worse); qwen3-embedding (dropped). Details: eval/ALL-TESTS-AND-RESULTS.md §11–§13, §16.

## 2026-11-14 to 2026-11-16 — Chunking, loader and header experiments not adopted

Status: dropped or not added; the app's loader, 500-character recursive chunks and automatic title header are unchanged.

- Dropping reference-list chunks: top 5 358 → 359 of 570. Dropped (§18).
- Improved PDF loader / section → paragraph chunks: +5 points hybrid top 5 on 116 questions, may be chance. Not added (§19).
- 1,200-character chunks: the gain disappeared when the same amount of text was sent (§20). Dropped.
- "First line › nearest heading" header: hybrid top 5 38 → 34 of 46. Dropped (§22).
- Header read from PDF formatting (v2): looked promising on 46 and 35 questions, but on all 541 ordinary-PDF dev questions hybrid top 5 went 408 → 397 (SEC filings 64 → 56). Dropped (§23–§26).

Reason: none improved search on the full dev sets. Vectors from these tests live only in evaluation collections; app data untouched.

## 2026-11-15 — Batched Qdrant upserts

Status: in the app (`src/retrieval/vectorStore.ts`, test in `tests/vectorStore.test.ts`).

Direction: save chunks to Qdrant in batches of 256, deleting the document's points if a batch fails.

Reason: three SEC filings with 3,178–3,505 chunks failed to ingest because one request exceeded Qdrant's 32 MB limit. All three ingest after the fix.

## 2026-11-17 — Chosen direction: local reranker blend, top 10 chunks to the answer model

Status: chosen by the user; implementation plan approved on 2026-11-24 ("Go ahead") and implemented that day on branch `v2/local-reranker`; committed there on 2026-12-05 (not yet on `main`). In the app the reranker runs in the API process (Node, `@huggingface/transformers`, `src/retrieval/localReranker.ts`), on by default (`RERANK_BACKEND=local|cloudflare|off`); if the model is missing or scoring fails it logs and keeps the search order. Node scores equal the Python reference exactly on identical batches (int8 scores shift slightly with batch composition). App check, retrieval only (`scripts/compare-rerank.ts`, no Cloudflare calls): handbook 58 questions, gold chunk first 54 → 55; large corpus 55 questions, 49 → 53; top 5 and in-context unchanged (all found); 5 questions moved up, none down; ~4–5 s extra per question.

Direction: hybrid search top 20 inside the scoped document(s) → local bge-reranker-v2-m3 (int8, 545 MB, CPU) scores the 20 → order by a 50/50 blend of search rank and reranker rank (each term 1/(60 + rank)) → send the top 10 to the answer model through the usual context assembly.

Reason:
- The blend helped on unseen questions: QASPER, 320 questions not used to pick the weight, top 10 239 → 261, top 5 201 → 215; ordinary PDFs, 541 questions, top 5 407 → 424, top 10 452 → 470.
- Top 10 vs top 15 with the blend, 100 real Cloudflare answers each: graded a tie (correct 66 vs 65), top 15 costs 11% more Neurons (16.6 vs 18.5 per call), about 600 vs 540 answers a day on a 10,000-Neuron allowance.
- Size: nomic (274 MB) + reranker (545 MB) ≈ 820 MB, within the user's 1 GB limit for shipped models.

Costs/limits: about 4–6 s extra per question on this laptop (CPU); one more local model to download and load. Answer quality was graded by Claude on 100 dev questions only; the user is grading the same answers.

Alternatives: reranker alone (similar top 10, less stable at top 5 on QASPER); answer model as reranker (best on 100 questions but one extra Cloudflare call per question, not confirmed on 541); Cloudflare bge-reranker-base (−8 points and request failures, kept off); top 15 (no quality gain, more Neurons).

## 2026-11-17 — One final held-out test run

Status: approved by the user ("Yes, final run now").

Direction: lift the dev-only rule once to measure retrieval only on the held-out test sets (60 QASPER test papers; ordinary-PDF test set, 240 questions), with the chosen setup only (hybrid top 20 → blend 50/50 → top 10), search-only baseline reported alongside. No Cloudflare calls. Test documents go into new evaluation collections; dev collections and app data are untouched.

Rule: nothing is tuned on the test results; they are reported as the final estimate.

## 2026-11-22 — Spaces, and a choice of three answer models

Status: approved by the user ("go ahead with the defaults"); implemented on 2026-11-22, not committed. Typechecks, web build and `pnpm test` pass. Checked in the browser: General migration, model dropdown, create Space, empty-Space refusal vs General answer, retry, sort/group menu, delete Space with counts, old `/c/:id` redirect.

Direction (Spaces):
- A **Space** holds files and any number of **Chats**. A Space must exist before a chat can start. A chat's questions only search that Space's files.
- One Qdrant collection (`QDRANT_COLLECTION`). Every chunk carries a `spaceId` payload field with a keyword index. Every search and document-catalog read filters on it when a Space is given. Existing points are tagged by `set_payload`, so nothing is re-ingested.
- Postgres `spaces` table (migration `002_spaces.sql`). `conversations.space_id` cascades on delete. The JSON document store stays and gains a `spaceId` field, because the evaluation scripts depend on `DOC_STORE_PATH`.
- Existing chats and files move into a **General** Space: chats in the migration, files and chunks at server start (idempotent). A fresh install gets no General Space until something needs one.
- A file belongs to one Space; chats can't move between Spaces. Sort (recent / created) and grouping (by date / flat) happen in the sidebar. Archiving is dropped.
- Deleting a Space deletes its chats, files and chunks after a confirmation that shows the counts. If the Qdrant delete fails, everything is restored.
- An empty Space still allows chatting, with a nudge to add files.
- The old routes (`/ingest`, `/query`, `/conversations`) keep working: `/query` without a `spaceId` searches unfiltered, as the evaluation scripts expect. Ingest and new chats without a Space go to General.

Reason: users group files by subject and expect a chat to answer only from the files they put together.

Direction (models): Qwen3-30B was retired on Cloudflare (HTTP 410). Users pick the answer model per message from a dropdown in the composer: Gemma 4 26B (default), GLM 4.7 Flash, Granite 4.0 Micro. All three use the `messages` API. GLM and Gemma run with `chat_template_kwargs.enable_thinking=false`. `reasoning_effort:"none"` gives HTTP 400 on GLM. Each assistant message records its model. Follow-up rewrites always use the default model.

Reason: in the 100-question comparison (`eval/model-swap-20261122/REPORT.md`), Gemma was correct on 70 vs Qwen's 66, with a 1.6 s median, at about 2× Qwen's Neurons. GLM got 62 with slow tail latency (p90 52 s), and Granite 54 at under a third of Qwen's Neurons.

Alternatives: one collection per Space (rejected: more collections to manage, and a Space's sparse-term statistics would live apart); Postgres document table (deferred: the evaluation scripts would need porting); a single fixed model (rejected by the user).

Known limit: hybrid search counts keyword rarity (IDF) over the whole collection, not per Space. The rank-based fusion (dense weighted 2:1) and the dense-only relevance check limit the effect.

## 2026-11-23 — Full three-model answer run under a daily Neuron cap

Status: requested by the user and started on 2026-11-23. The scheduled task is registered; the run is in progress.

Direction: answer all 1,676 evaluation questions with Granite 4.0 Micro, GLM 4.7 Flash and Gemma 4 26B on Cloudflare. The questions are QASPER dev 610 + test 261 and ordinary PDFs dev 565 + test 240. Prompts are frozen first with the final-test setup (hybrid top 20 → local reranker blend 50/50 → top 10 → `selectPassages` / `buildPrompt`), so all three models answer identical text. Neuron cap: 10,000 on 2026-11-23 (UTC day). From then on, 5,000 per UTC day, run by the Windows scheduled task "LocalCortex full model run" at 06:00 IST (runs on wake if missed). A per-call ledger stops the runner before the day's cap. The cap is raised only when the user asks. Files and how to read them: `eval/full-model-run-20261123/README.md`; live status: `progress.md` there.

Reason: the Nov 22 comparison used 100 questions; the user wants all of them measured. The free tier (10,000 Neurons a day) can't cover the ~92,000 the full run needs in one day.

Alternatives: pay for one day of overage (~$1; not what the user asked); a smaller sample (rejected: the user wants all questions); a Claude-app scheduled task (rejected: needs the app open; Windows Task Scheduler needs only node and the network).

## 2026-11-25 — User accounts: Supabase login + a Cloudflare Worker that holds the answer key

Status: direction chosen by the user ("A. along with supabase login feature"); details approved ("Approve, build it") on 2026-11-25. **The login part is superseded by the Firebase entry below**; the Worker, local API and per-user data parts stand. Branch `v2/accounts`, implemented, not committed. Setup: `worker/README.md`.

Context: LocalCortex keeps running on each user's own computer; it is not hosted. Anything in a local `.env` is readable by that user, so the Cloudflare API token must not ship with the app.

Direction:
- **Login: Supabase Auth.** Email + password signup/login in the app (Google sign-in can be switched on later in the Supabase dashboard without code changes beyond a button). The app ships only the Supabase project URL and the publishable/anon key, which are public by design. The Supabase service-role key is never used by the app.
- **Answers go through a small Cloudflare Worker (`worker/`).** It keeps the Cloudflare API token as a Worker secret (`wrangler secret put`), checks the caller's Supabase access token (signature via Supabase's public JWKS, expiry, issuer), allows only the three answer models, caps `max_tokens`, enforces a per-user daily request limit (Workers KV, approximate), then forwards the request unchanged to the Workers AI REST API and streams the reply back. It mirrors the `/ai/run/<model>` path and response format, so the local API only swaps base URL and bearer token (`CLOUDFLARE_PROXY_URL`). With the proxy set, no Cloudflare credentials are needed locally.
- **Local API:** when `SUPABASE_URL` is set, every route except `/health` and `/auth/config` needs `Authorization: Bearer <Supabase access token>`, verified locally against the JWKS. The token is kept in per-request context (AsyncLocalStorage) so the generation code forwards it to the Worker without changing function signatures. When `SUPABASE_URL` is unset the app runs single-user as today (development and evaluation scripts).
- **Local data per user:** migration `003_users.sql` adds `users` (Supabase user id, email, first/last seen) and a nullable `spaces.user_id`. Chats and files follow their Space. Space, chat and document routes only see the signed-in user's Spaces; other users' ids return 404. The first user to sign in on a machine takes over Spaces created before accounts.
- **Limits (Worker vars):** *(superseded 2026-11-26 by the rolling 24-hour neuron budget below)* `DAILY_LIMIT` = 300 Worker calls per user per UTC day (one question can use several calls: follow-up rewrite, answer, summary steps), `MAX_OUTPUT_TOKENS` = 1024. Over the limit the Worker returns 429 and the app says "daily answer limit reached".
- **MCP server:** single-user only. With login on it has no access token to send and no Space to search, so it is not supported in that mode yet.
- **Counting users:** Supabase's `auth.users` (dashboard, or `SELECT count(*) FROM auth.users`) is the one place that sees every install; the Worker can log usage per user.

Reason: keeps the Cloudflare token off users' machines, lets one account be cut off or limited, and avoids writing password reset, email verification and OAuth by hand.

Alternatives: self-hosted email/password in the local API (rejected: no central user count, Cloudflare token problem unsolved); each user brings their own Cloudflare token (rejected: hard first step for users); hosting the whole app (rejected: the app stays local); Workers AI binding instead of REST forwarding (deferred: different response envelope, would need parser changes).

Not included: deploying the Worker and creating the Supabase project (the user does these with their own accounts), password reset UI, rate limiting of login attempts beyond Supabase's own.

## 2026-11-25 — Login: Firebase Authentication instead of Supabase

Status: decided by the user on 2026-11-25 ("i am switching to firebase"). Supersedes the login part of the entry above. Branch `v2/accounts`, implemented, not committed. Setup: `worker/README.md`.

Reason: the user's Supabase account is at the free plan's limit of two projects, and neither existing project can be paused to free a slot.

Direction:
- The browser uses the Firebase web SDK (`firebase`, email + password; `web/src/state/auth.tsx`). Firebase signs a new user in straight away (no confirmation email yet).
- The local API and the Worker verify Firebase ID tokens against Google's public keys (`https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`, RS256), issuer `https://securetoken.google.com/<project id>`, audience `<project id>`.
- Settings: `FIREBASE_PROJECT_ID` (login on when set) and `FIREBASE_API_KEY` (Firebase's web API key, public by design); Worker var `FIREBASE_PROJECT_ID`. `GET /auth/config` returns `{ enabled, projectId, apiKey, authDomain }`.
- User ids are Firebase uids (opaque strings of up to 128 characters, not uuids), so `users.id` and `spaces.user_id` in migration 003 are `text` (the migration had not been applied anywhere).
- Users are counted in the Firebase console (Authentication → Users).
- Google and GitHub sign-in were added on the same day at the user's request ("theres no sign of login via google/github"): "Continue with Google / GitHub" buttons using `signInWithPopup`. They produce the same Firebase ID token, so the API and Worker are unchanged; each provider is switched on in the Firebase console (GitHub also needs a GitHub OAuth app). One sign-in method per email (Firebase's default).

Alternatives: Clerk (rejected: production instances need your own domain); Auth0 (workable, more setup for the same result); a new Supabase account (rejected: works around the free limit rather than fitting it); login built by hand in the local API (rejected, as in the entry above).

## 2026-11-25 — Remove the hosted Cloudflare reranker

Status: decided by the user on 2026-11-25 ("for the cloud reranker, remove that part of the code"). Branch `v2/accounts`, not committed. Supersedes RERANK-1 (2026-11-02).

Direction: delete the optional Cloudflare `@cf/baai/bge-reranker-base` reranker (`src/retrieval/reranker.ts`, `RERANK_ENABLED`, `rerankConfig`, `RerankingError`, its tests and README section). It was off by default, measured worse than the local reranker (−8 points and request failures, 2026-11-17 entry), and with accounts it would have been the one remaining path that needs a Cloudflare token on users' machines. The generic `RetrievedChunk.rerankScore` field and its use in context assembly stay, for the local reranker.

Alternatives: route it through the accounts Worker (rejected: unused, worse than local, and more Worker surface and per-user quota use); keep it off by default (rejected: dead code that still read local Cloudflare credentials).

Note (merge of main, 2026-12-16): main's local reranker is kept and its `cloudflare` backend dropped, so `RERANK_BACKEND` is `local` or `off`. Original note: the local reranker lives on `v2/local-reranker`, which still contains the Cloudflare backend (`RERANK_BACKEND=cloudflare`); merging the two branches needs that backend dropped there too.

## 2026-11-26 — Per-user neuron budget over a rolling 24 hours, with a usage meter

Status: requested by the user on 2026-11-26 ("tracks the neurons consumed and left, there will only be the rolling period 24 hr limit for every user ... planning for 25 users"). Branch `v2/accounts`, implemented, not committed, Worker not yet redeployed. Supersedes the `DAILY_LIMIT` line in the Supabase entry above.

Direction:
- **Budget in neurons, not calls.** Each user may spend `USER_NEURON_LIMIT` (Worker var, default 400) neurons in any 24-hour window. 400 = Cloudflare's 10,000 free neurons a day / 25 planned users. Costs use Cloudflare's published per-model rates (`NEURON_RATES` in `worker/src/usage.ts`), from the `usage` frame Workers AI sends at the end of every stream.
- **Rolling window.** A call stops counting exactly 24 hours after it was made; there is no midnight reset. The meter shows when the oldest call frees up (`nextFreeAt`) and when everything has (`clearAt`).
- **One Durable Object per user (`UserUsage`, SQLite-backed).** Before forwarding, the Worker reserves the call's estimated cost (input bytes / 3 + `max_tokens`); after the stream it settles the reservation to the real cost (`ctx.waitUntil`); a call Workers AI refuses, or that can't reach it, is cancelled and costs nothing. A Durable Object handles one request at a time and its SQL is synchronous, so check-and-reserve can't race between a user's parallel requests. A call is refused once `used >= limit`, so the last allowed call can overshoot by its own cost. If the ledger can't be reached the Worker fails closed (503).
- **Over the limit:** the Worker returns 429 `{ error: "usage limit reached", usage }` with `Retry-After`; the local API tells it apart from Workers AI being busy, and the app says when the limit frees up.
- **Meter:** Worker `GET /usage` (the user's own token) → local `GET /usage` (model ids mapped to answer-model names) → a "Usage" bar in the sidebar footer that opens a popover: % used, neurons used and left, when the oldest use frees up, per-model breakdown. Refreshed on load, after each answer, when opened and every 5 minutes. Hidden when answers don't go through the proxy.
- `MAX_OUTPUT_TOKENS` stays 1024.

Reason: a call count says nothing about cost (a summary step and a long answer differ several-fold), and the free allowance is counted in neurons. A rolling window spreads use instead of letting everyone hit the limit right after midnight UTC.

Alternatives: Workers KV counter (rejected: eventually consistent, so parallel requests can both pass the check; it was the previous approximate daily limit); per-call count per UTC day (rejected: not tied to neurons, and everyone's limit resets at the same moment); one shared budget (rejected: one heavy user could use everyone's allowance); counting in the local API (rejected: it runs on users' own machines, so it can't be trusted).

Note: while the full evaluation run uses about 5,000 neurons a day on the same Cloudflare account (about 13 more days from 2026-11-26), 25 users × 400 plus the run can exceed the 10,000 free neurons; lower `USER_NEURON_LIMIT` for that period if real users arrive before it ends.

## 2026-11-26 — Name the account's used-up free allocation instead of "busy"

Status: requested by the user on 2026-11-26 after an RCA of repeated "The answer failed partway through." errors. Branch `v2/accounts`, implemented, not committed, Worker not yet redeployed.

Cause found: Workers AI answered 429 with error code 4006 (the account's 10,000 free neurons used up). The full evaluation run and earlier eval runs share the account, and the allocation frees up over about 24 hours rather than at midnight UTC (on 2026-11-24 calls were refused all morning with nothing spent that UTC day), so the run's 5,000-per-UTC-day cap does not leave room for users. The Worker hid the reason, the API said "Cloudflare is busy; try again shortly", and because the failure came after the stream headers the chat showed "failed partway through" with an empty answer.

Direction:
- The Worker reads up to 4 KB of a Workers AI 429 body, only to check for code 4006, and returns 429 `{ error: "cloudflare daily allocation used up" }`. Cloudflare's body is still never passed on.
- The local API recognises that error (and code 4006 directly in a direct-Cloudflare setup) and says the free answer allowance is used up for everyone, resuming within 24 hours.
- A conversation answer that fails before its first token is saved like a pre-stream failure (error text as content, no citations), so the chat shows the reason; the web app shows plain sentences for the allowance, the user's own limit and busy.

Alternatives: pass Cloudflare's error text through (rejected: it names the account); retry automatically (rejected: the allowance takes hours to free up). Still open: keeping the evaluation run's spend from using the users' share (pause it, cap it over a rolling 24 hours, or a separate account), and an account-wide budget guard in the Worker.

## 2026-12-08 — Icon library allowed in the web UI

Status: approved by the user.

Direction: the web UI may use `lucide-react` for icons. Existing hand-written SVGs in `web/src/components/Icons.tsx` stay.

Reason: the user prefers a ready-made icon set for new UI (search, sidebar toggle) over drawing SVGs by hand.

Alternatives: keep inline SVG only (the previous rule). lucide-react icons are bundled at build time and need no network, so the app still works offline.

## 2026-12-10 — Files panel opens from the Files button, docked, closes with ✕

Status: approved by the user.

Direction: the Documents panel opens when the user clicks Files in the Space and closes only with its ✕ button. When open it is a docked card in a third grid column (260 px), not a sliding sheet with a backdrop.

Reason: the user wants the files beside the chat while working, without a modal covering the screen, but not taking space when unused.

Alternatives: always-open panel on chat screens (the original redesign plan, screen 06; dropped as taking space permanently); keep the sliding sheet with backdrop and Escape (the old behaviour).

## 2026-12-15 — Logo: gold shooting star on a black sky

Status: approved by the user.

Direction: the LocalCortex logo is a shooting star: a warm near-white head (`#F6F0E2`) with a curved tail fading from `--accent-hover` to transparent `--accent`, and three small stars (gold and `--accent-cool`) on pure black. Source files are in `design/logo/` (`app-icon.svg`, `favicon.svg`, `logo-mark.svg`, `logo-lockup.svg`); the design sheet is the "LocalCortex logo" canvas. The web UI uses `web/public/favicon.svg` (the 16 px version: head and solid tail, no stars or glow) and `web/public/apple-touch-icon.png` (180 px, rendered from `app-icon.svg` with square corners). The sidebar mark is unchanged for now.

Reason: the domain is localcortex.space and the user wanted the mark to read as space; a shooting star suggests an answer arriving out of the dark. It uses only colours the app already has.

Alternatives: orbit-core marks, an eclipse, a ringed planet, a comet, a document planet, a keyhole sky and others (rejected across four rounds of sketches); the same star in oxblood (replaced by the app's gold at the user's request).

## 2026-12-15 — One accent blend, one type scale, a 4 px spacing grid

Status: approved by the user.

Direction: every accented element uses the same gold → lavender blend, always gold on the left and lavender on the right (`--accent-gradient`: `#fbe6b4` → `#dfe1ff`, brighter than the old `#d2c5a8` / `#c8cbf1`). It fills the send and primary buttons, the headline word, links in answers, the live answer step, the indexing bar, and the borders of focused inputs and the drop zone. The message box border stays neutral grey (lighter while typing): the user found a gold outline on the chatbox too much. Where a browser can't draw a blend (the focus outline, selected text) or the element is too small to show one (dots), plain gold (`--accent`) stands in. Button labels are regular weight (400). Type is IBM Plex Sans in seven sizes (`--text-display` 32 … `--text-caption` 12; answers 16 px); mono is only for code and keyboard hints; Source Serif 4 is removed. Margins, padding and gaps sit on a 4 px scale (4, 8, 12, 16, 24, 32). The logo keeps its own colours.

Reason: the user wanted both brand colours used together everywhere, like the "documents" headline, rather than each colour having its own job, in a brighter shade and always running in one direction; button text read too bold.

Alternatives: sand for "you act" and lavender for "the model works" (rejected by the user); diagonal blend on the round send button (dropped for one direction everywhere); brightness steps A, B and D (C chosen; D faded toward white).

## 2026-12-15 — Sidebar: two columns, Spaces over their chats, no date groups

Status: approved by the user.

Direction: the expanded sidebar sits on two columns. Icons start 20 px from the edge (New Space, each Space's folder, Files, the status dot) and every label starts at 48 px, so a chat title lines up under its Space's name. All rows end on one right edge. A Space row is an open or closed folder and the name in semibold white; clicking either shows or hides its chats (a new chat in the Space is the + button). Its chats have no icon, are regular weight in muted grey, and hang off a thin line dropped from the folder. The open chat is white on a lighter pill. Spaces are 16 px apart. The chat list is one list per Space, newest first; the "Today" / "Previous 7 days" / "Older" labels, the "Grouped by date / One list" option and the "Spaces" heading are removed, and the sort menu keeps only "Recent activity / Date created". The collapsed rail is unchanged.

Reason: the user found it hard to tell Spaces from chats and to see where rows end. Chat titles started left of their Space's name, and rows ended at three different points. Date labels added a third kind of row between them.

Alternatives: a close copy of the Claude desktop app's sidebar (rejected by the user: they wanted its clarity, not its look); keeping date groups as an option (removed at the user's request).

## 2026-12-15 — Remove Llama 3 (local) as an answer model

Status: requested by the user on 2026-12-15 ("remove the llama 3 from the main, and delete that stuff entirely"); removed by reverting `ac9c4e6` (history kept, not rewritten, at the user's choice).

Direction: answers come only from the Cloudflare models again. The "Llama 3 (local)" option, its Ollama `/api/generate` streaming path, the `local` flag on `/models` and `tests/ollamaGeneration.test.ts` are gone. Ollama stays for embeddings (nomic-embed-text); the llama3 tokenizer still counts the context budget.

Alternatives: rewrite `main`'s history to drop the commit (rejected by the user: force-pushing the shared branch would break branches and PRs built on it).

## 2026-12-15 — Firebase login on main, with an avatar menu at the bottom of the sidebar

Status: requested by the user on 2026-12-15 ("Bring login to main"; menu holds "nothing other than" name/email and sign out). Branch `v2/login-avatar`.

Direction:
- **Login only** from the `v2/accounts` WIP (Firebase email/password, Google, GitHub; per-user Spaces, migration `003_users.sql`; `GET /auth/config`; token check on every other route). On when `FIREBASE_PROJECT_ID` is set, single-user as before when it isn't.
- **Not brought over:** the Cloudflare Worker proxy and per-user neuron budget (`worker/`, `/usage`, `UsageMeter`), and the removal of the hosted Cloudflare reranker. Main keeps that reranker as `RERANK_BACKEND=cloudflare`. Both stay on `v2/accounts`.
- **Avatar menu** (`web/src/components/AccountMenu.tsx`, replacing the plain email + "Log out" row): the provider's profile picture (initial when there is none or it fails to load) with name and email at the bottom of the open sidebar, the picture alone in the collapsed rail. Clicking opens a small menu with name, email and Sign out. The menu is `position: fixed` because the sidebar clips overflow for its open/close slide.
- `003_users.sql` keeps its number next to `003_failed_reason.sql`: the shared local database has already applied it under that name, and migrations are tracked by file name.

Alternatives: build the menu with a placeholder user on the design branch (rejected by the user in favour of real login); usage, service health or shortcuts in the menu (not wanted).

## 2026-12-16 — Usage meter moves under the message box, as an orbit

Status: approved by the user on 2026-12-16 from the canvas mock "LocalCortex usage bar" (board "Usage orbit, under the message box"). Branch `v2/accounts`, implemented, not committed.

Direction:
- The usage meter leaves the sidebar footer (too many rows there) and sits on the line under both message boxes, right of the Cloudflare notice, like the context meter under Claude Code's input.
- It is a small ring (the share of the limit left, shrinking as you ask) and a word: "38% left"; from 80% used "12% left · more in 47 min" in the warning colour; at the limit an empty ring and "Limit reached · back at 2:25 PM" in red. Clicking opens a popover upward with a 96 px ring around the shooting star, the percentage, neurons used of the limit, when the oldest use frees up, neurons per answer model, call count and Refresh.
- The ring is one solid, stronger lavender (`--usage-ring: #b4b8ff`), no gold → lavender blend.
- At the limit the composers stop sending and say when answers resume; an unknown or failed usage load never blocks sending.
- Usage state is shared (`web/src/state/usage.tsx`) by the meter and the composers; refreshed on load, after each answer and every 5 minutes as before. Hidden when `/usage` reports `enabled: false`.
- It shows a percentage, not "answers left": answers cost different amounts and the app has no per-answer cost to divide by.

Alternatives: keep the segmented bar in the sidebar footer (rejected: a crowded footer); "stars left" sky of 40 stars and a shooting-star tail bar (drawn, not chosen); a ring around the sidebar logo (rejected: turns the brand mark into a gauge).

## 2026-12-16 — localcortex.space opens on a landing page; the docs move to /docs

Status: approved by the user on 2026-12-16.

Direction: the site root is now the landing page (`landing/`, React + Vite + GSAP, a pnpm workspace package) and the documentation site (`site/`) is built with `SITE_BASE=/docs/` and served under `/docs`. `pnpm build:pages` (`scripts/build-pages.mjs`) builds both into `pages-dist/` (landing at the root, docs in `docs/`), and the "Website" workflow (`.github/workflows/pages.yml`) deploys that folder to GitHub Pages. GitHub Pages only reads the root `404.html`, so it is the docs' 404 page with a small script added: any path outside `/docs` is sent to the same path under `/docs` (old links such as `/quickstart` keep working), and a missing page under `/docs` shows the docs' "Page not found". The landing links to the docs in the same tab and to GitHub in a new one. The docs' look and content are unchanged for now; retheming them comes later.

Reason: the product needs a front page that shows what it does (the 0.63 gate, the answer pipeline, the measured results) before the reader reaches the reference docs, on the domain people already have.

Alternatives: the docs on a subdomain (docs.localcortex.space; rejected: a second Pages site and DNS record for no gain); keep the docs at the root and put the landing page elsewhere (rejected: the root is where visitors land); a client-side redirect page per old docs path (rejected: the single 404 redirect covers every path).

## 2026-12-16 — A Space's icon is a planet, not a folder

Status: approved by the user on 2026-12-16.

Direction: the icon beside each Space in the sidebar is a Fluent UI System Icons planet (from https://www.shadcn.io/icons/fluent; MIT, Microsoft Corporation), in place of the lucide folder / open folder: planet-20-filled while the Space is closed, planet-20-regular (outline) while it is open, switching as it toggles. Both paths are copied into `SpaceIcon` (prop `filled`) in `web/src/components/Icons.tsx` with a 0.65 stroke around Fluent's filled outline, so its lines are as heavy as the stroke-2 lucide icons beside it. The old folder drawing and the lucide import stay as comments. Every other icon is unchanged.

Reason: LocalCortex calls these groups Spaces, not folders; a planet fits the name and the shooting-star logo.

Alternatives: switch every icon to Fluent (tried, then reverted at the user's request, keeping the existing icons); keep the folder.

## 2026-12-17 — Landing page headlines are set in IBM Plex Mono

Status: approved by the user on 2026-12-17.

Direction: on the landing page (`landing/`) the hero title, the section headlines (`.display`) and the instrument title are set in IBM Plex Mono 500 through a `--display` token (`landing/src/styles/tokens.css`); body text stays IBM Plex Sans. Plex Mono is wider, so the display size is a step smaller (`--text-display` 30–58px, hero 34–72px) and headline line lengths are wider in `ch`. The web app's type is unchanged (Plex Mono there stays for code and keyboard hints).

Reason: in Plex Sans the headlines read like the body text; mono ties them to the terminal, the eval numbers and the //-numbered sections, and needs no new font (it was already bundled).

Alternatives (shown side by side): a display serif (Instrument Serif, Fraunces, Newsreader); Plex Sans with an Instrument Serif italic phrase; a grotesk with more character (Bricolage, Space, Schibsted Grotesk); Plex Sans light with one heavy word.

## 2026-12-17 — Landing page: Spaces section, privacy memo, no "How it works"

Status: approved by the user on 2026-12-17.

Direction: on the landing page (`landing/`), the "How it works" section (`Process.tsx`, six stage cards) is removed, and a new //03 "Spaces" section takes its place. It shows three example Spaces you can pick between; the picked one's files are searched and the others are not. It also lists four facts: a chat searches only its own Space, General, an empty Space still chats, and delete shows counts first. The order is now 01 Says no, 02 What it reads, 03 Spaces, 04 Follow one answer, 05 Measured, 06 Library, and the nav's "Pipeline" link is now "Spaces". The upload-time steps (read, split, embed, store, all local) move into the race's Garage note. The Manifesto's "Where your data goes" memo is split into three rows: stays on your machine / sent to write the answer / not used for training. The last row quotes Cloudflare's Workers AI data-usage page ("does not use Customer Content processed by Workers AI to train AI models", checked 2026-12-17) with a link, so it is Cloudflare's commitment, not ours. The footer adds "Design inspired by Parsewave" (plain text, no link).

Reason: the page didn't explain Spaces or say that users' data isn't used for training. "How it works" repeated the race (//03 then) and "What it reads".

Alternatives: keep "How it works", trimmed to the upload steps (rejected by the user); a separate privacy section (the memo was preferred); a Parsewave link (plain text was preferred).

## 2026-12-21 — Demand signal at the limit, website-only analytics

**Decision:**
- **Free only, no spending ceiling.** Answers stay on Cloudflare's free 10,000 neurons a day. Past that, Cloudflare itself refuses (error 4006) and charges nothing. The Worker already tells users that apart from their own cap, so no global ceiling was built.
- **A demand ledger replaces building payments for now.**
  - A single `Demand` Durable Object (`worker/src/demand.ts`) records each refusal at a limit, once per user, UTC day and kind (`user` / `allocation`).
  - It also records who clicked **Notify me** in the usage popover (`POST /interest`), with the email from their Firebase token.
  - `GET /admin/demand` (secret `ADMIN_TOKEN`) returns users who hit a limit in 7/30 days, how many asked, and the list.
  - The ratio "asked ÷ hit the limit" decides whether payments get built.
- **Analytics on the website only.**
  - Cloudflare Web Analytics (cookieless, aggregate) is added to the landing page and docs at build time, and only when `VITE_CF_ANALYTICS_TOKEN` is set (repo variable `CF_ANALYTICS_TOKEN`).
  - The landing privacy memo reads the same variable, so it says "counts visits without cookies" only when the beacon is really there.
  - The app sends no analytics.
- **Clones** are read from GitHub's traffic API by `scripts/github-traffic.sh` and appended weekly to `launch/traffic.csv` (GitHub keeps only 14 days).

**Why:** Before building payments, find out whether anyone wants more than the free cap. Use a signal that costs nothing and keeps no content.

**Alternatives:**
- **Workers Paid with a daily dollar ceiling.** Deferred: the owner chose free only.
- **Bring-your-own Cloudflare token.** Rejected: too much setup for users.
- **"I'd pay" wording.** Rejected: "Notify me" promises exactly what the email is used for.
