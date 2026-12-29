<div align="center">

# LocalCortex

**Private answers from your own documents. Your files stay yours.**

[![CI](https://github.com/Sekharendu/LocalCortex/actions/workflows/ci.yml/badge.svg)](https://github.com/Sekharendu/LocalCortex/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Add PDFs, Word files, Markdown or plain text, then ask questions in a chat.<br>
Files are stored, indexed and searched on your computer. Only the passages an answer needs are sent to write it.

**[Website](https://localcortex.space)** · **[Docs](https://localcortex.space/docs/)** · **[Quick start](#quick-start)** · **[Results](#measured-not-promised)**

![LocalCortex demo: upload a handbook, ask questions, get answers with sources, and a refusal for an off-topic question](media/localcortex-demo.gif)

<sub>Recorded on V1, when a local llama3 wrote the answers. V2 has a new interface and answers in seconds.</sub>

</div>

---

## Why LocalCortex

- **Your files stay on your computer.** So do the search index, the reranker and your saved chats. The app listens only on `127.0.0.1`, sends no analytics and bundles its own fonts.
- **You know what leaves.** Answers are written by a model on Cloudflare Workers AI, which gets your question and the passages chosen for it, not your library. [The full list](#what-leaves-your-machine) is below.
- **It says when it doesn't know.** If your files hold nothing relevant, no passages are sent and it tells you so.
- **Answers you can check.** Sources come from the search, not from the model, so it can't invent one.
- **Separate Spaces.** Each Space has its own files and chats, and a chat only searches its own Space.
- **Free to use.** No Cloudflare account or API key. Sign in with Google or GitHub and you get a free usage budget every 24 hours.

## Measured, not promised

**The right passage reaches the model for 84% of questions**, measured on 1,580 questions with a labelled answer passage. On 471 held-out questions, never used for tuning, it was 85%.

| Answer passage in the top 10 | Search alone | With the local reranker |
|---|---|---|
| Full set (1,580 questions) | 80.4% | **84.3%** |
| Held-out research papers (QASPER, 237) | 78.9% | **82.7%** |
| Held-out ordinary PDFs (234) | 86.3% | **87.6%** |

These runs searched inside each question's own document with the relevance check off, so they measure ranking only.

Whole answers are harder. Each model answered the same 1,676 questions from the same passages:

| Answer model | Right | Right when the passage was in the prompt | Average time |
|---|---|---|---|
| **Gemma 4 26B** (default) | **66%** | 73% | 3.1 s |
| GLM 4.7 Flash | 59% | 65% | 4.6 s |
| Granite 4.0 Micro | 53% | 58% | 2.7 s |

This is a rough automatic grade that matches numbers and key words, so treat the percentages as approximate. Financial filings are the weakest area: the best model got about a third of those questions right.

More detail: [V2 results](https://localcortex.space/docs/evaluation/v2-results), [how quality is measured](https://localcortex.space/docs/evaluation/measuring-quality), [what was tried and dropped](https://localcortex.space/docs/evaluation/what-we-tried), and the raw [ranking](eval/full-model-run-20261123/topk.md) and [held-out](eval/final-test-20261117/README.md) reports.

## How it works

```mermaid
flowchart LR
    subgraph machine["Your computer"]
        direction LR
        F["Your files<br/>.pdf .docx .md .txt"] --> C["Split<br/>by headings"]
        C --> E["Embed<br/>nomic-embed-text"]
        E --> Q[("Qdrant<br/>hybrid search")]
        U["Your question"] --> Q
        Q -->|top 20| R["Rerank<br/>bge-reranker-v2-m3"]
        P[("Postgres<br/>chats")]
    end
    R -->|top 10| L["Cloudflare Workers AI<br/>Gemma, GLM or Granite"]
    P -->|recent turns| L
    L --> A["Answer + sources"]
```

1. **Read and split.** Files become text, keeping PDF line breaks and Word headings, and are split along headings and paragraphs. In files without headings, such as a resume, each chunk is embedded with its title and section.
2. **Index.** Ollama embeds each chunk with `nomic-embed-text`. Qdrant stores that vector next to a BM25-style keyword vector.
3. **Search.** A relevance threshold (0.63) decides whether your files cover the question at all. If they do, hybrid search returns the 20 best passages.
4. **Rerank.** A local reranker reads the question against each passage. Its order is blended 50/50 with the search order, and the top 10 go on.
5. **Build the context.** A small file goes in whole. A longer one gives its best passages and their neighbours, within a 5,000-token budget.
6. **Answer.** The model you picked answers, streamed as it is written.

Follow-ups that point back, like *"what about part-timers?"*, are first rewritten into full questions so the search understands them. The docs go deeper on [retrieval](https://localcortex.space/docs/how-it-works/retrieval), [reranking](https://localcortex.space/docs/how-it-works/reranking) and [answering](https://localcortex.space/docs/how-it-works/answering).

## Quick start

**You need** Docker with Compose v2, an internet connection, and a Google or GitHub account to sign in. There is nothing to configure.

Open Docker Desktop first and wait until it says it's running. Then:

```bash
git clone https://github.com/Sekharendu/LocalCortex.git
cd LocalCortex
docker compose --profile app up -d --build
```

Open **http://localhost:8080**, sign in, add a file and ask about it. Use `localhost`, not `127.0.0.1`: sign-in only works on `localhost`.

The first run downloads about 2 GB, once: the embedding model (274 MB), the reranker (about 570 MB), the container images and the app's packages.

`docker compose --profile app down` stops the app and keeps your files and chats. Adding `-v` deletes them.

> [!TIP]
> Try the sample handbook, `data/eval-corpus.docx`. Ask *"How many vacation days do I get per year?"*, then *"And after five years?"*, then something it can't know, like *"What is the capital of France?"*

<details>
<summary><b>Run it for development</b> (hot reload, Node.js 26+ and pnpm)</summary>

```bash
# 1. Start Qdrant, Ollama and Postgres only
docker compose up -d

# 2. Pull the embedding model (one time)
docker exec -it local-rag-ollama ollama pull nomic-embed-text

# 3. Install dependencies and create the database tables
pnpm install
pnpm db:migrate

# 4. Run the API and the chat UI (two terminals)
pnpm dev        # API on http://localhost:3000
pnpm dev:web    # UI  on http://localhost:5173
```

Then open **http://localhost:5173**.

- **Reranker:** `pnpm dev` doesn't download the model. Point `RERANK_MODEL_DIR` at a copy ([how to get one](https://localcortex.space/docs/quickstart)) or set `RERANK_BACKEND=off`. Without the model, the app logs it and keeps the search order.
- **Settings:** `pnpm dev` doesn't read `.env`, so set variables in your shell.
- **Data:** development and the Docker app keep separate files and collections (`rag` and `localcortex-app`) but share one Postgres database.

</details>

## Using it

- **Add files** from the message box or the **Files** panel. A file with no readable text, such as a scanned PDF, is refused with the reason.
- **Pick the model** in the message box: Gemma is the most accurate, Granite the fastest and cheapest.
- **Ask, follow up or stop.** Answers stream in with their sources underneath. Stopping keeps the partial answer.
- **Get a summary** by typing "Summarise" and a file's name.
- **Watch your budget** in the meter under the message box. You get 400 neurons (Cloudflare's usage unit) per rolling 24 hours. An answer costs about 30 with Gemma, 18 with GLM and 5 with Granite. Gemma and GLM together answer 3 questions per 24 hours; after that Granite does. All users also share a daily limit, so on a busy day everyone moves to Granite early, or answers can pause.

More in [Using the app](https://localcortex.space/docs/using-the-app) and [Accounts and usage](https://localcortex.space/docs/accounts).

## What leaves your machine

| Stays on your computer | Sent out |
|---|---|
| Your original files | Your question |
| The search index and embeddings | The passages chosen for the answer, which can be the whole of a small file |
| The reranker and its scores | Recent chat turns, for follow-ups |
| Your saved chats | Your sign-in: Firebase stores your email, display name and sign-in method |

- Answers go through the hosted LocalCortex Worker ([source](worker/README.md)), which checks your sign-in and counts your usage, then on to Cloudflare Workers AI. Follow-ups are rewritten there too.
- When nothing in your files is relevant, the question is sent without any passages.
- **Summaries send more.** Summarising a file sends its text, in parts if it is long.
- Cloudflare describes how it handles this data in its [Workers AI data policy](https://developers.cloudflare.com/workers-ai/platform/data-usage/).

## API

Everything the UI does goes through a JSON API at `localhost:3000` in development and `localhost:8080/api` in the Docker app. Except for `/health` and `/auth/config`, every route needs `Authorization: Bearer <Firebase ID token>`; see [signing in](https://localcortex.space/docs/reference/api#signing-in).

| Method | Path | What it does |
|---|---|---|
| `GET` | `/health` | Whether Ollama, Qdrant and Postgres are reachable, and whether the search model is installed |
| `GET` | `/auth/config` | Whether sign-in is on, and its public settings |
| `GET` `POST` | `/spaces` | List Spaces, or create one |
| `GET` `PATCH` `DELETE` | `/spaces/:id` | Read, rename or delete a Space with its files and chats |
| `GET` | `/spaces/:id/documents` | List a Space's files |
| `POST` | `/spaces/:id/ingest` | Upload a file (`multipart/form-data`, field `file`) |
| `GET` `POST` | `/spaces/:id/conversations` | List or start chats in a Space |
| `GET` `PATCH` `DELETE` | `/conversations/:id` | Read, rename or delete a chat |
| `POST` | `/conversations/:id/messages` | Send a message and stream the answer |
| `POST` | `/search` | Find passages without writing an answer (needs `spaceId`) |
| `POST` | `/query` | Ask a one-off question (needs `spaceId`); `stream: true` streams it |
| `DELETE` | `/documents/:id` | Delete a file and its passages |
| `GET` | `/models` | The answer models to choose from |
| `GET` | `/usage` | Your usage over the last 24 hours |
| `POST` | `/usage/want-more` | Say whether you'd want more Gemma questions |

```bash
curl -s localhost:3000/query \
  -H "authorization: Bearer $ID_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"question":"How many vacation days do I get?","spaceId":"YOUR-SPACE-ID"}'
```

Streamed answers are `text/plain`, with their sources in an `X-Citations` header. Errors are JSON `{ error }`. Every route, body and status code is in the [API reference](https://localcortex.space/docs/reference/api).

<details>
<summary><b>MCP server</b> (doesn't work with sign-in on yet)</summary>

LocalCortex includes a local stdio MCP server with six tools: `localcortex_health`, `localcortex_list_documents`, `localcortex_search`, `localcortex_ask`, `localcortex_ingest` and `localcortex_delete_document`.

**It can't sign in yet.** Sign-in is on by default, so the API refuses every tool except the health check. There is no setting to turn sign-in off; you would have to empty `firebaseProjectId` in `src/hosted.ts`. Search and file tools then work, but `localcortex_ask` still doesn't, because the hosted answer service only serves signed-in users. Sign-in support is on the [roadmap](https://localcortex.space/docs/project/roadmap).

To try it, run `pnpm install` and `pnpm build`, start the API, and add this to your MCP client:

```json
{
  "mcpServers": {
    "localcortex": {
      "command": "node",
      "args": ["C:/path/to/LocalCortex/dist/mcp.js"],
      "env": { "LOCALCORTEX_API_URL": "http://localhost:8080/api" }
    }
  }
}
```

A cloud assistant connected this way receives the passages it retrieves.

</details>

## Configuration

The defaults work as they are. These are the settings you're most likely to change:

| Variable | Default | Purpose |
|---|---|---|
| `GENERATION_MODEL` | `gemma-4-26b` | Default answer model, also used to rewrite follow-ups. Or `glm-4.7-flash`, `granite-4.0-micro` |
| `RERANK_BACKEND` | `local` | `off` skips the reranker |
| `RETRIEVE_MODE` | `hybrid` | `hybrid` (meaning + keywords) or `dense` (meaning only) |
| `RETRIEVE_SCORE_THRESHOLD` | `0.63` | How relevant a passage must be before anything is sent |
| `MAX_INGEST_BYTES` | `52428800` | Upload size limit (50 MB) |
| `MAX_DOCUMENT_CHARS` | `2000000` | Most text one file may hold; a longer file is refused with a request to split it |

The Docker app only passes through the variables listed under `api` in `docker-compose.yml`. To set another one there, add it to that list.

<details>
<summary><b>All environment variables</b></summary>

| Variable | Default | Purpose |
|---|---|---|
| **Services** | | |
| `PORT` | `3000` | API port |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama |
| `QDRANT_URL` | `http://localhost:6333` | Qdrant |
| `QDRANT_COLLECTION` | `rag` | Default collection |
| `DATABASE_URL` | `postgres://localcortex:localcortex@localhost:5433/localcortex` | Postgres |
| `DOC_STORE_PATH` | `./data/documents.json` | File records |
| `SPARSE_STATS_PATH` | `./data/sparse-stats.json` | Corpus statistics for the keyword vectors |
| **Answers and sign-in** | | |
| `CLOUDFLARE_PROXY_URL` | hosted service | Answer Worker. Set it only to use your own ([`worker/`](worker/README.md)) |
| `FIREBASE_PROJECT_ID` / `FIREBASE_API_KEY` | hosted project | Sign-in project. Set both to use your own |
| `CLOUDFLARE_GEN_TIMEOUT_MS` | `180000` | Answer timeout |
| `QUERY_REWRITE` | on | Rewrite follow-ups into full questions. `0` turns it off |
| `REWRITE_TIMEOUT_MS` | `60000` | Rewrite timeout; a fallback search is used after it |
| `SUMMARY_MAX_CALLS` | `12` | Most model calls one file summary can use |
| **Embedding and indexing** | | |
| `OLLAMA_EMBED_MODEL` / `OLLAMA_EMBED_DIM` | `nomic-embed-text` / `768` | Embedding model and its dimension. Change both together |
| `OLLAMA_EMBED_PREFIXES` | on | nomic-embed-text's task prefixes. `0` turns them off |
| `INGEST_CONTEXT_HEADERS` | `auto` | Embed title and section with chunks of files without headings. `1` always, `0` never |
| **Search** | | |
| `RETRIEVE_FUSION` | `rrf` | How hybrid results are combined: `rrf` or `dbsf` |
| `RETRIEVE_FOLLOWUP_FLOOR` | `0.57` | Score a follow-up must reach on its own when it isn't rewritten |
| `RETRIEVE_TOP_K` | `15` | Passages used when the reranker is off |
| `RERANK_CANDIDATES` | `20` | Passages the reranker reads |
| `RERANK_TOP_K` | `10` | Passages kept after reranking |
| `RERANK_ENABLED` | on | `0` is the same as `RERANK_BACKEND=off` |
| `RERANK_MODEL_DIR` | set by Docker | Reranker model folder. Set it yourself for `pnpm dev` |
| **Context** | | |
| `RAG_PROFILE` | `new` | `legacy` restores the older prompt and smaller limits |
| `RETRIEVE_EXPAND_CONTEXT` | on | Whole small files and neighbouring passages. `0` for plain passages |
| `WHOLE_DOC_MAX_TOKENS` | `1000` | Files up to this size go in whole |
| `CHUNKED_DOC_MAX_TOKENS` | `3200` | Most tokens from one longer file |
| `CONTEXT_TITLE_CHUNK` | on | Include a long file's opening passage. `0` turns it off |
| `OLLAMA_NUM_CTX` | `5000` | Total token budget (the name is from V1) |
| `ANSWER_RESERVE_TOKENS` | `512` | Part of the budget kept for the answer |
| **MCP server** | | |
| `LOCALCORTEX_API_URL` | `http://localhost:3000` | API the MCP server calls |
| `MCP_API_TIMEOUT_MS` | `600000` | Its request timeout |

Changing the embedding model, its prefixes or `INGEST_CONTEXT_HEADERS` changes the vectors, so add your files again afterwards. More in the [configuration reference](https://localcortex.space/docs/reference/configuration).

</details>

## Development

```bash
docker compose --profile test up -d qdrant-test postgres-test   # throwaway services for the tests
pnpm test                  # tests that need a service skip when it's down
pnpm run typecheck         # API
pnpm typecheck:web         # chat UI
pnpm build && pnpm start   # run the API from dist/
```

The tests never use the app's Qdrant or Postgres. They use the test services on ports 6433 and 5434, or the ones in `TEST_QDRANT_URL` and `TEST_DATABASE_URL`, and refuse to run if those are the app's.

<details>
<summary><b>Evaluation scripts</b></summary>

Index the sample handbook first. This needs Qdrant and Ollama running, but no sign-in:

```bash
npx tsx scripts/ingest-large-corpus.ts --file data/eval-corpus.txt --collection rag
npx tsx scripts/evaluate-retrieval.ts
```

| Script | Measures |
|---|---|
| `scripts/evaluate-retrieval.ts` | Recall@1/3/5 and MRR against `data/eval-set.json` |
| `scripts/calibrate-threshold.ts` | Where the relevance threshold should sit |
| `scripts/compare-chunking.ts` | Chunking strategies side by side |
| `scripts/compare-rerank.ts` | Search order against reranked order |
| `scripts/evaluate-followups.ts` | Follow-up search and off-topic leaks |

The answer-quality scripts (`check-answers.ts`, `check-answer-style.ts`, `test-hallucination.ts`) and `smoke-test.ts` date from before sign-in and don't sign in, so they fail against the hosted service. The V2 benchmark lives in [`eval/`](eval/full-model-run-20261123/README.md).

</details>

<details>
<summary><b>Project layout</b></summary>

```
LocalCortex/
├── src/
│   ├── ingest/           # read files, split them, index them
│   ├── retrieval/        # embeddings, Qdrant, hybrid search, reranker, context
│   ├── generation/       # prompts, answer models, follow-up rewriting, refusals
│   ├── mcp/, mcp.ts      # MCP server
│   ├── rag.ts            # search → prompt → answer
│   ├── summarise.ts      # file summaries
│   ├── server.ts         # Express API
│   ├── auth.ts, hosted.ts            # sign-in and the hosted service's public settings
│   ├── conversationStore.ts, spaceStore.ts, userStore.ts, db.ts   # Postgres
│   └── documentStore.ts  # file records (JSON)
├── web/                  # chat UI: React 19 + Vite
├── worker/               # Cloudflare Worker: checks sign-in, tracks usage, calls the models
├── landing/              # localcortex.space
├── site/                 # localcortex.space/docs
├── migrations/           # Postgres schema
├── scripts/              # evaluation and maintenance
├── eval/                 # benchmark runs and reports
├── tests/                # vitest
├── data/                 # sample files and question sets
└── docker-compose.yml    # Qdrant, Ollama and Postgres; the whole app with --profile app
```

Why things are built this way, and what was dropped, is in [`docs/decisions.md`](docs/decisions.md).

</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Symptom | Likely cause | Fix |
|---|---|---|
| `failed to connect to the docker API` | Docker isn't running yet | Open Docker Desktop, wait until it's running, then try again |
| The first start sits at "Waiting" | It's downloading the two local models | Watch it with `docker compose --profile app logs -f models reranker-model` |
| Sign-in fails | The app is open on `127.0.0.1` | Open `http://localhost:8080` instead |
| "Your 24-hour usage limit is used up" | You've spent your free budget | The meter shows when it frees up. Granite costs the least per answer |
| "Today's free answer allowance is used up for everyone" | The shared daily limit was reached | Try again later; it frees up within 24 hours |
| Answers fail but `/health` is fine | `/health` checks only the local services | Check your internet connection, then sign out and in again |
| `/health` shows a service as `false` | That container is down or starting | `docker compose ps`, then `docker compose up -d` |
| `relation "conversations" does not exist` | Database tables not created | `pnpm db:migrate` |
| Adding a file fails at stage `'embed'` | The embedding model is missing | `docker exec -it local-rag-ollama ollama pull nomic-embed-text` |
| `Embedding dimension mismatch` | Model changed without its dimension | Set both `OLLAMA_EMBED_MODEL` and `OLLAMA_EMBED_DIM` |
| Log says `[rerank] … using search order` | The reranker model is missing or failed | Answers still work. Check `RERANK_MODEL_DIR` |
| In development, the file list doesn't match the answers | `data/documents.json` drifted from Qdrant | Stop the API, run `npx tsx scripts/reconcile-documents.ts`, then again with `--apply`. If the app says the list is damaged, add `--rebuild` |

More in the [troubleshooting guide](https://localcortex.space/docs/reference/troubleshooting).

</details>

---

<div align="center">
<sub>MIT licensed. Built with Qdrant, Ollama, Postgres, bge-reranker-v2-m3, Cloudflare Workers AI, LangChain text splitters, Express and React.</sub>
</div>
