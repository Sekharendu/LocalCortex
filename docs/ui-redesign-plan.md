# UI redesign: implementation plan

Status: plan only, nothing implemented. Designs: pen.dev file `localcortex`, screens 01–04 and
"Sidebar A — Spaces tree". Audit of the running app: 2026-12-04, Playwright at 1440×900
against `pnpm dev` + `web` on :5174 (General Space: 3 files, 6 chats).

The finalised set:

1. Sidebar A (Spaces tree)
2. Composer states
3. New-chat screen with "Files in this Space" and starter questions
4. Offline / starting state
5. Answer footer: model label and time taken
6. Progress steps while answering
7. Sources with passages

Items 1–5 need **no API changes**. Items 6–7 need one protocol addition (§6). Three bugs
found in the audit come first (§0), because the redesign would otherwise inherit them.

---

## 0. Bugs found in the audit (fix first)

**B1. A failed answer loses its reason.** Asking a question while Cloudflare answered
`HTTP 429` showed "The answer failed partway through." with no answer text at all. Why:

- `src/server.ts:479` writes `[generation error: …]` into the response but saves
  `content: answer` (empty), so the reason never reaches Postgres or the server log.
- `web/src/state/chat.tsx` (after the final refetch) sees a saved `error` row and drops
  the footer text it had (`if (streamError && !savedError)`).
- `Message.tsx` then shows the fixed sentence "failed partway through".

Fix:
- Add `migrations/00N_message_error.sql` with `ALTER TABLE messages ADD COLUMN error text`
  (a new file; never edit an applied one).
- Save `error: msg` alongside the partial answer, and `console.error` it with the
  conversation id.
- Return `error` in `GET /conversations/:id`.
- Add `error: string | null` to `web/src/types.ts` `Message`.
- `MessageView` shows `message.error`.

**B2. A rate limit reads like a crash.** Map HTTP 429 from Cloudflare (where
`GenerationError` is raised in the generation client) to a plain sentence: "Cloudflare's
rate limit was reached. Wait a minute or pick another model." Keep the status code in
the log.

**B3. Wrong wording when nothing streamed.** When `status === "error"` and `content` is
empty, say "Couldn't answer: <reason>", not "failed partway through". Keep "partway
through" only when partial text exists.

---

## 1. Sidebar A

**Today** (`web/src/components/Sidebar.tsx`, `web/src/lib/groups.ts`):
- Every Space is expanded, each with its own chevron, a filter menu (sort/group), ⋯ and +.
- Chats are split into Today / Previous 7 days / Older.
- The Files button and health line sit in the footer.
- The screenshot shows 4 Spaces and 3 date headers stacked into one long list.

**Change:**

| Design element | Implementation |
|---|---|
| Header: mark + name, search, collapse | Search filters the already-loaded `chats` by title, client-side (all chats are loaded at start; no endpoint needed). Collapse is a new `localStorage` flag plus a narrow rail layout in `styles.css`. |
| One "New chat" row at the top | Goes to `/s/<current space>`. It replaces the per-Space + buttons. "New Space" moves to the + beside the "Spaces" label. |
| Only the current Space open | The open Space is the one in the route. Others are collapsed. Drop `COLLAPSED_KEY`; clicking a collapsed Space navigates to it. |
| "Files N" row inside the open Space | Opens the Files panel. The count comes from `space.documentCount` (already on `Space`), so no documents fetch is needed for the label. Show "Indexing…" in place of N while uploads run (logic from `FilesButton`). Remove `FilesButton` from the footer. |
| 5 latest chats with short times, then "Show all N" | Sort by `updatedAt`. N = `space.chatCount`. "Show all" expands in place, kept per Space for the session. Add `shortTime(iso)` to `lib/format.ts`: `2h` / `Mon` / `Nov 28`. |
| No date headers, no filter menu | Delete `groupByRecency`, `ChatListView`, `arrangeChats`, `VIEWS_KEY` and the filter `Menu`. `groups.ts` goes away or shrinks to `latestChats(chats, n)`. |
| Rename / Delete Space, chat actions | Move to one ⋯ menu shown on hover / focus / right-click (`Menu.tsx` already exists). Keep the delete confirmation modal as is. |
| Footer: health dot + text, settings | Keep `HealthStatus`. Settings has no screen yet: leave the icon out until it does. |
| Active chat = grey pill, bright text | CSS only. No accent colour on sidebar chrome. |

Keep the streaming indicator on `ChatItem` (a chat answering in the background).

---

## 2. Composer states (`web/src/components/Composer.tsx`, `styles.css` ~L781)

- **Hint:** "↵ send · ⇧↵ new line" is always visible today. Show it only on
  `.composer:focus-within` and while the textarea is empty (CSS plus one class).
- **Send button:**
  - Replace the `↗` glyph with an up-arrow SVG in `Icons.tsx`.
  - Accent fill only when `canSend`; neutral when disabled.
  - Today it looks the same in both states.
- **Answering:** Stop as now (`streamPhase === "receiving"`).
- **Revealing:**
  - Today "Show full answer" replaces Stop.
  - Design: show it beside Stop while receiving, as soon as `answerReveal` falls behind.
  - In the `revealing` phase show only "Show full answer", because the server has finished.
  - Expose `reveal.pending` (or a `behind` flag) on `ActiveStream`.
- **Busy in another chat:** placeholder stays "Answering in another chat…", and the
  textarea becomes `disabled`, not only the button.

---

## 3. New-chat screen (`ChatView.tsx` `EmptyState`)

**Today:**
- A Space name line, "Explore your documents", the composer, then one sentence.
- That sentence is either "no files yet, Add files" or a Cloudflare notice.

**Change:**
- **Files in this Space** below the composer:
  - Use `useDocuments().documents` (already loaded for the current Space).
  - Show up to 5 rows: icon, name, chunk count or date; then "+ Add files" and
    "Manage" (opens the panel).
  - Empty Space: keep today's "no files yet" line with the Add files button.
- **Starter questions** (2–3 chips): use no LLM call and invent nothing.
  - Build them from the file list: `Summarise <latest file>` (the summarise path in
    `src/summarise.ts` already handles this phrasing before retrieval), plus
    `What does <file> cover?`.
  - A click sends at once.
- The Cloudflare privacy sentence moves under the composer as small text, the same as
  the in-chat disclaimer.

---

## 4. Offline / starting state

**Today:**
- Health is polled inside `Sidebar.tsx` (`useHealth`).
- When the API is down, the main area is blank, with a red toast "Couldn't load the
  answer models: Can't reach the API. Is `pnpm dev` running?" and no retry. Spaces are
  empty and nothing explains why.

**Change:**
- Move `useHealth` into a small `HealthProvider` (or into `ChatProvider`) so the main area
  can read it.
- Poll every 5 s while anything is down; every 30 s when everything is up.
- When the API is unreachable, or a service is down **and** Spaces failed to load, render
  a status panel in `main`:
  - one row per service (API, Ollama, Qdrant, Postgres), each with a dot and a state;
  - one line on what to run (`docker compose up -d`, `pnpm dev`);
  - a "Retry now" button that re-polls and, on success, calls `refreshSpaces()`,
    `refreshChats()` and the models load.
- Dim the sidebar tree.
- Suppress the models toast while the status panel is showing (same cause).
- "Starting": the first poll has not returned yet. Show the same panel with neutral
  dots instead of a blank page.
- Optional: `/health` does not cover answer generation. Add
  `generation: "configured" | "missing"` from config (Cloudflare credentials present),
  with **no** network call to Cloudflare on every poll.

---

## 5. Model label and time per answer

- No API change. `Message.model` is already stored (`migrations/002_spaces.sql`) and
  returned. Map the key to its label with `models`.
- Time taken = assistant `createdAt` − preceding user `createdAt`. The assistant row is
  saved when the stream ends, so this is the full answer time. While live, use
  `stream.startedAt`.
- Render "Gemma 4 26B · 14 s" in `answer-meta`, next to Copy.
- Older answers with `model: null` show no label.

---

## 6. Progress steps and sources with passages (API change)

### Why the current protocol cannot carry them

- **Steps:**
  - `answerQuestionStream` finishes rewrite → search → rerank → context assembly
    *before* the route flushes headers (the eager-setup contract, so failures are a
    clean `503`).
  - Nothing is sent while those steps run, so the client can only show "Thinking… Ns".
  - Faking steps on client timers would be dishonest; for example, rewrite only runs on
    follow-ups.
- **Passages:**
  - Citations ride in the `X-Citations` header and are deduped to `{source, page}`.
  - Ten passages of ~400 chars is ~5 KB of JSON. nginx's default `proxy_buffer_size`
    (4–8 KB) would turn that into a 502 "upstream sent too big header" in the Docker
    app.
  - So passages must go in the body.

### Proposal: opt-in NDJSON events on the same route

`POST /conversations/:id/messages` with `Accept: application/x-ndjson` returns one JSON
object per line. Without that header, behaviour stays exactly as today: text/plain, the
`X-Citations` header, curl recipes, `scripts/smoke-test.ts` and AGENTS.md's contract all
unchanged.

```
{"type":"step","step":"rewrite","detail":"Tell me more about Sekharendu Dey."}
{"type":"step","step":"search","detail":{"files":3}}
{"type":"step","step":"rerank"}
{"type":"sources","sources":[{"n":1,"source":"…pdf","page":1,"section":"Projects","documentId":"…","chunkIndex":4,"snippet":"…"}]}
{"type":"step","step":"generate"}
{"type":"token","text":"Sekharendu "}
…
{"type":"error","message":"Cloudflare's rate limit was reached…","stage":"generate"}
{"type":"done","messageId":"…"}
```

**Server:**
- `retrieveForQuestion` / `answerQuestionStream` take an optional
  `onStep(step, detail?)`. They call it at each stage boundary: rewrite only when it
  runs; search; rerank only when on; context; generate. The summarise path emits
  `step: "read", detail: <file>`. Behaviour is identical when no callback is given.
- On the NDJSON path the route checks body/model/404 as now (still plain 400/404 JSON),
  then flushes headers **before** setup and writes events as they happen.
- A setup failure becomes an `error` event with its `stage`. That is the cost of early
  flushing, and the reason it is opt-in.
- The user message and the assistant `error` row are saved exactly as today.

**Sources:**
- Build them from `chunks` (what cleared the gate, the same set citations use today),
  not deduped by page.
- `snippet` is `text` cut to ~400 chars at a word boundary.
- `section` is already in the Qdrant payload but not mapped onto `RetrievedChunk`
  (`src/retrieval/retriever.ts:16`). Add it there.
- Store sources in the existing `messages.citations` jsonb with extra optional fields.
  No migration; old rows keep `{source, page}`, and the UI falls back to a filename chip.

**Lifetimes and races** (AGENTS.md review rules):
- `onStep` can fire after the client disconnected. Write only if `!res.writableEnded`
  and not aborted.
- Keep using `drainOrClose` for backpressure on every write.
- No new pooled resources, no extra Postgres connections; the one `appendMessage` at the
  end is unchanged.
- The client keeps its single live stream (`streamRef`).

**Client** (`web/src/api.ts`, `state/chat.tsx`, `Message.tsx`):
- `sendMessage` sends the Accept header and parses lines. Reuse the buffered line
  splitting idea from `parseNdjsonStream` (`src/generation/llm.ts`, tested in
  `tests/ndjson.test.ts`); objects split across reads must work.
- Add `steps` and `sources` to `ActiveStream`. `token` events feed `answerReveal` as
  now.
- `error` replaces the `[generation error: …]` footer parsing on this path.
- `LiveAnswer` renders the step list (✓ done, ● current) in place of "Thinking…".
  Collapse it to one line ("Searched 3 files · 9 s") once tokens arrive; it stays
  expandable on the saved message only if steps are stored (not proposed for v1).
- `Citations` becomes numbered source cards: `n`, file, page/section, and an expandable
  snippet.

### Numbered markers: a deliberate deviation

The design shows `[1]` markers inside the answer. AGENTS.md records why `[n]` tags were
removed from the prompt: llama3 then opened answers with "According to [1]" and appended
made-up "Source:" lines. v1 numbers **the source cards only**. Inline markers need a
measured experiment (prompt tags with the current models, then
`scripts/check-answer-style.ts` and `scripts/test-hallucination.ts`) and their own
decision entry.

---

## 7. Docs and records

- `docs/decisions.md`: add an entry for the approved UI direction:
  - Sidebar A chosen over B (flat list with Space filter) and C (Space switcher plus
    list);
  - opt-in NDJSON over flushing headers early for every client, or a second endpoint;
  - no inline markers for now.
  - The file already has uncommitted edits on this branch; append, don't rewrite.
- AGENTS.md "Web UI":
  - Fix the accent. It says oxblood `#e08f7c`; `styles.css` uses `--accent: #d2c5a8`.
  - Describe the new sidebar.
  - Add the NDJSON variant to "API contract".

## 8. Order of work and checks

1. §0 bug fixes. Add a vitest case for the 429 message mapping; check by hand that a
   forced generation error survives a reload.
2. §2 Composer, §5 answer footer, §3 new-chat screen. Frontend only, small.
3. §1 Sidebar A. Frontend only; the largest UI change.
4. §4 Offline state. Check by stopping the API and the containers in turn.
5. §6 NDJSON steps and sources:
   - unit-test the client line parser, as for `answerReveal.test.ts`;
   - add a route-level check that text/plain is unchanged without the Accept header
     (`scripts/smoke-test.ts` still passes);
   - re-run `scripts/check-answer-style.ts` if any prompt text changes.
6. §7 docs.

Checks for every step: `pnpm run typecheck`, `pnpm typecheck:web`, `pnpm test`, and a
Playwright pass over the same screens as this audit. The web package has no component
tests; its pure helpers are tested from `tests/`.

### Not covered by this audit

- A successful live stream could not be captured on 2026-12-04: Cloudflare returned
  429. The thinking and streaming states were read from code, and a finished answer from
  existing chats.
