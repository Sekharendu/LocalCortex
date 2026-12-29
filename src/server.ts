import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { randomUUID } from "node:crypto";
import multer from "multer";
import { mkdirSync } from "node:fs";
import { extname } from "node:path";
import { unlink } from "node:fs/promises";
import { answerQuestion, answerQuestionStream } from "./rag.js";
import { afterFirstToken } from "./generation/firstToken.js";
import { ingestDocument } from "./ingest/pipeline.js";
import { MAX_INGEST_BYTES, removeOldUploads, UPLOAD_DIR } from "./uploads.js";
import { isSupportedFile, SUPPORTED_EXTENSIONS } from "./ingest/loader.js";
import { UnsupportedFileTypeError } from "./errors.js";
import {
  ensureDocumentBackup,
  listDocuments,
  deleteDocument,
  getDocument,
  addDocument,
  updateDocuments,
  deleteDocumentsWhere,
  restoreDocuments,
  type DocumentRecord,
} from "./documentStore.js";
import {
  deleteByDocumentId,
  deleteBySpaceId,
  ensureSpaceIndex,
  assignUnscopedPoints,
  countUnscopedPoints,
  documentIdCounts,
} from "./retrieval/vectorStore.js";
import { ANSWER_MODELS, DEFAULT_MODEL, isModelKey, type ModelKey } from "./generation/models.js";
import { fetchProxyUsage, newQuestionRun, sendProxyInterest, sendProxyWantMore } from "./generation/llm.js";
import {
  createSpace,
  deleteSpace,
  getOrCreateDefaultSpace,
  getSpace,
  listSpaces,
  renameSpace,
  countChats,
  touchSpace,
  type Space,
} from "./spaceStore.js";
import { embedConfig, retrievalConfig } from "./config.js";
import { postgresReachable } from "./db.js";
import { lockChat } from "./chatLock.js";
import { hasModel } from "./retrieval/ollamaModels.js";
import { badUpload, errorResponse, errorText, reportFailure } from "./httpErrors.js";
import {
  appendMessage,
  failedTurn,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
} from "./conversationStore.js";
import { cutText, headerJson, questionProblem, searchOptionProblem } from "./requestChecks.js";
import type { Citation } from "./types.js";
import { searchRouter } from "./searchRouter.js";
import type { streamedStatus } from "./rag.js";

/** One NDJSON line of POST /conversations/:id/messages (sent when the client asks
 * with Accept: application/x-ndjson). */
type backendStatus =
  | { type: "step"; step: streamedStatus["step"] }
  | { type: "sources"; sources: Citation[] }
  /** Sent once, before the first token: the model that is really answering. */
  | { type: "model"; model: ModelKey }
  | { type: "token"; text: string }
  | { type: "error"; message: string }
  | { type: "done" };
import { authConfigFromEnv, requireAuth, runAs, firebaseVerifier, userOf } from "./auth.js";
import { ensureUser, firstUserId } from "./userStore.js";

const PORT = Number(process.env.PORT ?? 3000);
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";

const app: Express = express();
const DEFAULT_COLLECTION = retrievalConfig.collection;

// Login is on with the hosted Firebase project unless overridden (see src/auth.ts and src/hosted.ts).
const authConfig = authConfigFromEnv();

app.use(express.json());

// ----- multer: write uploads to the app's temp folder; auto-cleaned in the /ingest finally block
mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    // The user's own name isn't used on disk: it can repeat, be too long, or hold odd characters.
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: MAX_INGEST_BYTES },
  // Browsers send file names as UTF-8; the default (latin1) turns "résumé" into "rÃ©sumÃ©".
  defParamCharset: "utf8",
  // Reject what the loader can't read before it's written to disk or ingested; otherwise
  // it fails later as a confusing "502 Ingest failed at stage 'load'".
  fileFilter: (_req, file, cb) => {
    if (isSupportedFile(file.originalname)) return cb(null, true);
    const ext = extname(file.originalname) || "(none)";
    cb(new UnsupportedFileTypeError(`unsupported file type '${ext}' (supported: ${SUPPORTED_EXTENSIONS.join(", ")})`));
  },
});

/** Reads the one uploaded file. A form that's cut off or malformed is the sender's 400, not a 500. */
const receiveFile = (req: Request, res: Response, next: NextFunction): void => {
  upload.single("file")(req, res, (err?: unknown) => (err ? next(badUpload(err)) : next()));
};

/** What Ollama has installed (its /api/tags reply), or null when it can't be reached. */
async function ollamaTags(): Promise<unknown> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * description: Pings a URL with a strict timeout to verify service availability.
 * Utilizes an AbortController to kill hanging network requests.
**/
async function probe(url: string, timeoutMs = 2000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ----- GET /health -------------------------------------------------------------
app.get("/health", async (_req, res) => {
  const [tags, qdrantUp, postgresUp] = await Promise.all([
    ollamaTags(),
    probe(`${QDRANT_URL}/readyz`),
    postgresReachable(),
  ]);

  res.json({
    ollama: tags !== null,
    // Without this model nothing can be uploaded or searched, even with Ollama running.
    embeddingModel: hasModel(tags, embedConfig.model),
    qdrant: qdrantUp,
    postgres: postgresUp,
  });
});

// ----- GET /auth/config (public) -------------------------------------------------
// What the browser needs to show the login screen. Firebase's web API key is public.
app.get("/auth/config", (_req, res) => {
  res.json(
    authConfig
      ? { enabled: true, projectId: authConfig.projectId, apiKey: authConfig.apiKey, authDomain: `${authConfig.projectId}.firebaseapp.com` }
      : { enabled: false },
  );
});

// ----- everything below needs a signed-in user when login is on -------------------
if (authConfig) app.use(requireAuth(firebaseVerifier(authConfig.projectId), ensureUser));

/** The signed-in user's id, or null when login is off. */
const ownerId = (res: Response): string | null => userOf(res)?.id ?? null;

/** The Space if it exists and (with login on) belongs to the caller; else null (a 404). */
async function ownedSpace(res: Response, id: string): Promise<Space | null> {
  const space = await getSpace(id);
  if (!space) return null;
  const user = userOf(res);
  return user && space.userId !== user.id ? null : space;
}

// Search: with login on only one of the caller's own Spaces can be searched.
app.post(
  "/search",
  route(async (req, res, next) => {
    if (!authConfig) return next();
    const spaceId = (req.body as { spaceId?: unknown } | undefined)?.spaceId;
    if (typeof spaceId !== "string") {
      res.status(400).json({ error: "spaceId is required when login is on" });
      return;
    }
    if (!(await ownedSpace(res, spaceId))) return spaceNotFound(res, spaceId);
    next();
  }),
);
app.use(searchRouter);

// ----- POST /ingest ------------------------------------------------------------
// Legacy route: files go to the caller's General Space. The UI uploads to /spaces/:id/ingest.
app.post(
  "/ingest",
  receiveFile,
  route(async (req, res) => {
    try {
      const space = await getOrCreateDefaultSpace(ownerId(res));
      await ingestInto(space.id, req, res);
    } catch (e) {
      if (req.file) await unlink(req.file.path).catch(() => {});
      throw e;
    }
  }),
);

/** Ingests the uploaded file into a Space. Always removes the temp upload. */
async function ingestInto(spaceId: string, req: Request, res: Response): Promise<void> {
  if (!req.file) {
    res.status(400).json({ error: "file upload required (multipart field 'file')" });
    return;
  }

  try {
    const strategy: unknown = req.body?.strategy ?? "recursive";
    if (strategy !== "fixed" && strategy !== "semantic" && strategy !== "recursive") {
      res.status(400).json({ error: "unknown strategy (expected one of: fixed, semantic, recursive)" });
      return;
    }
    const result = await ingestDocument(req.file.path, {
      strategy,
      // One spelling per name: macOS sends "é" as two characters, others as one.
      // Control characters would break the citation header and the prompt.
      // eslint-disable-next-line no-control-regex
      originalName: req.file.originalname.replace(/[\x00-\x1f\x7f]/g, "").normalize("NFC"),
      spaceId,
    });
    if (!result.success && result.badFile) {
      res.status(422).json({ error: result.error });
      return;
    }
    if (!result.success) {
      const msg = reportFailure(`[ingest] failed at ${result.stage}`, result.cause ?? result.error);
      res.status(502).json({ error: `Ingest failed at stage '${result.stage}': ${msg}` });
      return;
    }
    // The Space may have been deleted while this file was being indexed; its delete
    // couldn't see these chunks yet, so remove them here rather than leave orphans.
    if (!(await getSpace(spaceId))) {
      await deleteDocument(result.documentId).catch(() => null);
      await deleteByDocumentId(DEFAULT_COLLECTION, result.documentId).catch(() => {});
      res.status(404).json({ error: `space not found: ${spaceId}` });
      return;
    }
    await touchSpace(spaceId);
    res.json({
      documentId: result.documentId,
      chunkCount: result.chunkCount,
      ...(result.unreadablePages ? { unreadablePages: result.unreadablePages } : {}),
    });
  } finally {
    // always clean the temp upload; never let failed ingests leave garbage on disk
    await unlink(req.file.path).catch(() => {});
  }
}

// ----- POST /query -------------------------------------------------------------
interface QueryBody {
  question?: unknown;
  stream?: unknown;
  topK?: unknown;
  scoreThreshold?: unknown;
  collection?: unknown;
  spaceId?: unknown;
  model?: unknown;
}//declared everything as unknown so as to handle the creash gracefully when user gives an invalid input.
// i first accept everything as it is and manually check for types. this prevents creash.

app.post("/query", route(async (req: Request, res: Response) => {
  const body = req.body as QueryBody;
  const question = body.question;
  const problem = questionProblem(question, "question") ?? searchOptionProblem(body);
  if (problem || typeof question !== "string") {
    res.status(400).json({ error: problem });
    return;
  }
  if (body.model !== undefined && !isModelKey(body.model)) {
    res.status(400).json({ error: `unknown model (expected one of: ${Object.keys(ANSWER_MODELS).join(", ")})` });
    return;
  }

  // With login on, a question searches one of the caller's own Spaces, never another
  // collection (those hold shared benchmark/test data).
  if (authConfig) {
    if (typeof body.spaceId !== "string") {
      res.status(400).json({ error: "spaceId is required when login is on" });
      return;
    }
    if (body.collection !== undefined) {
      res.status(400).json({ error: "collection can't be chosen when login is on" });
      return;
    }
    if (!(await ownedSpace(res, body.spaceId))) return spaceNotFound(res, body.spaceId);
  }

  const controller = new AbortController();
  res.once("close", () => { if (!res.writableEnded) controller.abort(); });
  const opts = {
    signal: controller.signal,
    topK: body.topK as number | undefined,
    scoreThreshold: body.scoreThreshold as number | undefined,
    collection: typeof body.collection === "string" ? body.collection : undefined,
    // Without a spaceId the search covers every Space (evaluation scripts rely on this).
    spaceId: typeof body.spaceId === "string" ? body.spaceId : undefined,
    model: body.model as ModelKey | undefined,
    questionRun: newQuestionRun(),
  };

  const wantStream = body.stream === true;

  if (!wantStream) {
    try {
      const { answer, chunks, citations } = await answerQuestion(question, opts);
      if (!controller.signal.aborted) res.json({ answer, chunks, citations });
    } catch (e) {
      if (controller.signal.aborted) return;
      const msg = reportFailure("[answer] /query", e);
      res.status(503).json({ error: `Failed to answer question: ${msg}` });
    }
    return;
  }

  // Streaming branch -- once we flush headers, status is immutable. Run the
  // retrieval+buildPrompt+citations setup EAGERLY (inside answerQuestionStream's returned
  // promise) and wait for the first token, so a failure before it surfaces as a normal 503
  // JSON envelope before any bytes have been written; a later generation failure
  // surfaces as a trailing `\n\n[generation error: msg]` footer.
  //
  // Citations are emitted as an `X-Citations` response header rather than a trailing
  // SSE event so the streamed body stays pure text/plain tokens for existing clients
  // that just consume tokens -- citation metadata is a side channel clients opt into.
  let tokenStream: AsyncGenerator<string>;
  let citations: { source: string; page?: number }[];
  try {
    const setup = await answerQuestionStream(question, opts);
    tokenStream = await afterFirstToken(setup.tokens);
    citations = setup.citations;
  } catch (e) {
    if (controller.signal.aborted) return;
    const msg = reportFailure("[answer] /query", e);
    res.status(503).json({ error: `Failed to answer question: ${msg}` });
    return;
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  // Citations in a metadata header -- zero body-format change for token-only clients.
  res.setHeader("X-Citations", headerJson(citations));
  res.flushHeaders();

  try {
    for await (const token of tokenStream) {
      if (controller.signal.aborted) break;
      if (!res.write(token)) {
        await drainOrClose(res);
      }
    }
  } catch (e) {
    if (controller.signal.aborted) return;
    const msg = reportFailure("[answer] /query", e);
    res.write(`\n\n[generation error: ${msg}]`);
  } finally {
    res.end();
  }
}));

// ----- GET /documents ----------------------------------------------------------
app.get("/documents", route(async (_req, res) => {
  // Only documents answers can use: the default collection. Benchmark (rag-large) and
  // test collections have records too, but they'd be noise in the UI. Records from before
  // `collection` existed count as default until scripts/reconcile-documents.ts fixes them.
  // With login on, only files in the caller's own Spaces.
  const user = userOf(res);
  const mine = user ? new Set((await listSpaces(user.id)).map((sp) => sp.id)) : null;
  const docs = (await listDocuments()).filter(
    (d) =>
      (d.collection ?? retrievalConfig.collection) === retrievalConfig.collection &&
      (!mine || (d.spaceId !== undefined && mine.has(d.spaceId))),
  );
  // newest first so the operator's recent ingests surface at the top
  docs.sort((a, b) => (a.ingestedAt < b.ingestedAt ? 1 : -1));
  res.json({ documents: docs });
}));

// ----- DELETE /documents/:id ---------------------------------------------------
app.delete("/documents/:id", route(async (req: Request, res: Response) => {
  const id = req.params.id;
  // With login on, another user's file is "not found", like one that doesn't exist.
  if (authConfig) {
    const existing = await getDocument(id);
    if (!existing?.spaceId || !(await ownedSpace(res, existing.spaceId))) {
      res.status(404).json({ error: `document not found: ${id}` });
      return;
    }
  }
  let record: DocumentRecord | null;
  try {
    record = await deleteDocument(id);
  } catch (e) {
    const msg = reportFailure("[documents]", e);
    res.status(500).json({ error: `Document store delete failed: ${msg}` });
    return;
  }
  if (record === null) {
    res.status(404).json({ error: `document not found: ${id}` });
    return;
  }

  try {
    await deleteByDocumentId(record.collection ?? retrievalConfig.collection, id);
  } catch (e) {
    // Roll back the document-store delete so the two stores never drift out of sync.
    // The record is restored; caller can retry once Qdrant recovers.
    try {
      await addDocument(record);
    } catch {
      // best-effort restoration; even if it fails, we surface the original vector error
    }
    const msg = reportFailure("[documents]", e);
    res.status(502).json({ error: `Vector store delete failed; document-store record restored: ${msg}` });
    return;
  }

  res.json({ deleted: record });
}));

// ----- conversations -----------------------------------------------------------
// Express 4 doesn't forward rejected promises from async handlers to the error
// middleware -- a thrown error (e.g. Postgres down) would leave the request hanging.
// It also re-enters the signed-in user's context: middleware such as multer can call the
// next handler from a callback that lost it, and generation reads the user from there.
function route(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const run = () => handler(req, res, next).catch(next);
    const user = userOf(res);
    if (user) runAs(user, run);
    else run();
  };
}

const DEFAULT_TITLE = "New chat";
const TITLE_MAX_CHARS = 60;

function titleFrom(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > TITLE_MAX_CHARS ? `${cutText(t, TITLE_MAX_CHARS - 1)}…` : t;
}

/** Resolves when the socket can take more data -- or when the client goes away, so a
 * disconnect during backpressure can't leave the handler waiting forever. */
function drainOrClose(res: Response): Promise<void> {
  if (res.destroyed || res.writableEnded) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      resolve();
    };
    res.once("drain", done);
    res.once("close", done);
  });
}

/** The conversation if it exists and its Space is the caller's; else null (a 404). */
async function ownedConversation(res: Response, id: string) {
  const conversation = await getConversation(id);
  if (!conversation) return null;
  return (await ownedSpace(res, conversation.spaceId)) ? conversation : null;
}

app.get(
  "/conversations",
  route(async (_req, res) => {
    res.json({ conversations: await listConversations(undefined, userOf(res)?.id) });
  }),
);

app.post(
  "/conversations",
  route(async (req, res) => {
    const raw = (req.body as { title?: unknown } | undefined)?.title;
    const title = typeof raw === "string" && raw.trim() ? titleFrom(raw) : DEFAULT_TITLE;
    const space = await getOrCreateDefaultSpace(ownerId(res));
    res.status(201).json({ conversation: await createConversation(title, space.id) });
  }),
);

app.get(
  "/conversations/:id",
  route(async (req, res) => {
    const conversation = await ownedConversation(res, req.params.id);
    if (!conversation) {
      res.status(404).json({ error: `conversation not found: ${req.params.id}` });
      return;
    }
    res.json({ conversation });
  }),
);

app.patch(
  "/conversations/:id",
  route(async (req, res) => {
    const raw = (req.body as { title?: unknown } | undefined)?.title;
    if (typeof raw !== "string" || raw.trim().length === 0) {
      res.status(400).json({ error: "title is required and must be a non-empty string" });
      return;
    }
    const conversation = (await ownedConversation(res, req.params.id))
      ? await renameConversation(req.params.id, titleFrom(raw))
      : null;
    if (!conversation) {
      res.status(404).json({ error: `conversation not found: ${req.params.id}` });
      return;
    }
    res.json({ conversation });
  }),
);

app.delete(
  "/conversations/:id",
  route(async (req, res) => {
    if (!(await ownedConversation(res, req.params.id)) || !(await deleteConversation(req.params.id))) {
      res.status(404).json({ error: `conversation not found: ${req.params.id}` });
      return;
    }
    res.json({ deleted: req.params.id });
  }),
);

// Streams the answer exactly like POST /query (text/plain body, X-Citations header,
// 503 JSON if setup fails before streaming), and saves both turns.
app.post(
  "/conversations/:id/messages",
  route(async (req, res) => {
    const body = req.body as { content?: unknown; model?: unknown; retry?: unknown } | undefined;
    const content = body?.content;
    const wantsNdjson = req.headers?.accept?.includes("application/x-ndjson");
    const problem = questionProblem(content, "content");
    if (problem || typeof content !== "string") {
      res.status(400).json({ error: problem });
      return;
    }
    if (body?.model !== undefined && !isModelKey(body.model)) {
      res.status(400).json({ error: `unknown model (expected one of: ${Object.keys(ANSWER_MODELS).join(", ")})` });
      return;
    }
    const model: ModelKey = body?.model ?? DEFAULT_MODEL;
    const controller = new AbortController();
    res.once("close", () => { if (!res.writableEnded) controller.abort(); });
    const chat = await ownedConversation(res, req.params.id);
    if (!chat) {
      res.status(404).json({ error: `conversation not found: ${req.params.id}` });
      return;
    }
    const release = await lockChat(chat.id, controller.signal);
    if (!release) {
      res.status(409).json({ error: "This chat is still answering the previous question. Wait for it to finish, or stop it." });
      return;
    }
    try {
      // Read again: the previous answer may have been saved while we waited.
      const conversation = await getConversation(chat.id);
      if (!conversation) {
        res.status(404).json({ error: `conversation not found: ${chat.id}` });
        return;
      }
      await answerInChat({
        res, conversation, content, model, controller,
        wantsNdjson: Boolean(wantsNdjson),
        retry: body?.retry === true,
      });
    } finally {
      release();
    }
  }),
);

/**
 * Saves the question, streams the answer and saves it. The caller holds the chat's lock.
 * A retry answers the saved question again and replaces its failed answer.
 */
async function answerInChat({ res, conversation, content, model, controller, wantsNdjson, retry }: {
  res: Response;
  conversation: NonNullable<Awaited<ReturnType<typeof getConversation>>>;
  content: string;
  model: ModelKey;
  controller: AbortController;
  wantsNdjson: boolean;
  retry: boolean;
}): Promise<void> {
  const turn = retry ? failedTurn(conversation.messages, content) : null;
  const replaces = turn?.failedIds ?? [];
  // Only completed turns go into memory; a half-written or failed answer would mislead.
  const history = conversation.messages
    .slice(0, turn?.questionIndex)
    .filter((m) => m.status === null)
    .map((m) => ({ role: m.role, content: m.content }));

  if (!turn) await appendMessage(conversation.id, { role: "user", content });
  if (conversation.messages.length === 0 && conversation.title === DEFAULT_TITLE) {
    await renameConversation(conversation.id, titleFrom(content));
  }

  // NDJSON mode: one JSON event per line. Headers go out now, before retrieval, so
  // the steps stream live; from here on failures are "error" lines, not a 503.
  const send = async (event: backendStatus) => {
    if (!res.write(JSON.stringify(event) + "\n")) await drainOrClose(res);
  };
  const onStep = wantsNdjson ? (event: streamedStatus) => { void send(event); } : undefined;
  if (wantsNdjson) {
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
  }

  // Disconnect cancellation is registered before loading/saving the conversation.

  // The proxy may answer with Granite instead (free limits), so save the model that really ran.
  const questionRun = newQuestionRun();
  const usedModel = () => questionRun.answeredBy ?? model;

  let tokens: AsyncGenerator<string>;
  let citations: Citation[];
  try {
    ({ tokens, citations } = await answerQuestionStream(content, {
      history,
      signal: controller.signal,
      spaceId: conversation.spaceId,
      model,
      questionRun,
      onStep
    }));
    // Plain text has no error lines, so its headers wait until the answer has really started.
    if (!wantsNdjson) tokens = await afterFirstToken(tokens);
  } catch (e) {
    if (controller.signal.aborted) {
      await appendMessage(conversation.id, { role: "assistant", content: "", citations: [], status: "interrupted", model: usedModel() }, replaces);
      if (wantsNdjson && !res.writableEnded) res.end();
      return;
    }
    const msg = reportFailure(`[answer] conversation ${conversation.id}`, e);
    await appendMessage(conversation.id, { role: "assistant", content: "", status: "error", model: usedModel(), failedReason: msg }, replaces);
    if (wantsNdjson) {
      await send({ type: "error", message: `Failed to answer question: ${msg}` });
      res.end();
    } else {
      res.status(503).json({ error: `Failed to answer question: ${msg}` });
    }
    return;
  }

  if (wantsNdjson) {
    await send({ type: "sources", sources: citations });
  } else {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-Citations", headerJson(citations));
    res.flushHeaders();
  }

  let answer = "";
  let status: "interrupted" | "error" | null = null;
  let msg = "";
  try {
    for await (const token of tokens) {
      if (controller.signal.aborted) break;
      if (wantsNdjson && !answer) await send({ type: "model", model: usedModel() });
      answer += token;
      if (wantsNdjson) await send({ type: "token", text: token });
      else if (!res.write(token)) await drainOrClose(res);
      if (controller.signal.aborted) break;
    }
    if (controller.signal.aborted) status = "interrupted";
    else if (wantsNdjson) await send({ type: "done" });
  } catch (e) {
    if (controller.signal.aborted) {
      status = "interrupted";
    } else {
      status = "error";
      msg = reportFailure(`[answer] conversation ${conversation.id}`, e);
      if (wantsNdjson) await send({ type: "error", message: `Generation failed: ${msg}` });
      else res.write(`\n\n[generation error: ${msg}]`);
    }
  } finally {
    try {
      await appendMessage(conversation.id, { role: "assistant", content:answer, citations, status, model: usedModel(), failedReason: msg || null }, replaces);
    } catch (e) {
      // e.g. the chat was deleted while answering. The response is already under way,
      // so there's no status left to report this with.
      // eslint-disable-next-line no-console
      console.error(`[messages] could not save the answer for ${conversation.id}: ${errorText(e)}`);
    }
    if (!res.writableEnded) res.end();
  }
}

// ----- models --------------------------------------------------------------------
app.get("/models", (_req, res) => {
  res.json({
    models: Object.entries(ANSWER_MODELS).map(([key, m]) => ({ key, label: m.label, description: m.description })),
    default: DEFAULT_MODEL,
  });
});

// ----- usage -------------------------------------------------------------------------
// The signed-in user's neuron budget, kept by the answer proxy (worker/src/usage.ts).
// `{ enabled: false }` when no one is signed in.
app.get(
  "/usage",
  route(async (_req, res) => {
    const user = userOf(res);
    if (!user) return void res.json({ enabled: false });
    try {
      const usage = await fetchProxyUsage(user.accessToken);
      if (usage && usage.byModel && typeof usage.byModel === "object") {
        // The Worker keys usage by Cloudflare model id; the UI shows the app's model names.
        const labels = new Map(Object.values(ANSWER_MODELS).map((m) => [m.id as string, m.label]));
        usage.byModel = Object.fromEntries(
          Object.entries(usage.byModel as Record<string, unknown>).map(([id, n]) => [labels.get(id) ?? id, n]),
        );
      }
      res.set("cache-control", "no-store").json(usage ?? { enabled: false });
    } catch (e) {
      res.status(502).json({ error: reportFailure("[usage]", e) });
    }
  }),
);

// "Notify me" at the usage limit: the proxy records the user (and the email on their token) as
// wanting to hear about a paid plan. Nothing else is sent.
app.post(
  "/usage/interest",
  route(async (_req, res) => {
    const user = userOf(res);
    if (!user) return void res.status(404).json({ error: "not available without sign-in" });
    try {
      const sent = await sendProxyInterest(user.accessToken);
      if (!sent) return void res.status(404).json({ error: "not available without the LocalCortex proxy" });
      res.json({ ok: true });
    } catch (e) {
      res.status(502).json({ error: reportFailure("[usage]", e) });
    }
  }),
);

// The answer to "Would you want more Gemma?" under the switch notice: a yes or no, nothing else.
app.post(
  "/usage/want-more",
  route(async (req, res) => {
    const user = userOf(res);
    if (!user) return void res.status(404).json({ error: "not available without sign-in" });
    const want = (req.body as { want?: unknown } | undefined)?.want;
    if (typeof want !== "boolean") return void res.status(400).json({ error: "want must be true or false" });
    try {
      const sent = await sendProxyWantMore(user.accessToken, want);
      if (!sent) return void res.status(404).json({ error: "not available without the LocalCortex proxy" });
      res.json({ ok: true });
    } catch (e) {
      res.status(502).json({ error: reportFailure("[usage]", e) });
    }
  }),
);

// ----- spaces ------------------------------------------------------------------------
// A Space holds files and chats; a chat only searches its own Space's files.
const SPACE_NAME_MAX_CHARS = 80;

function spaceNameFrom(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  return name ? cutText(name, SPACE_NAME_MAX_CHARS) : null;
}

/** The Space's documents in the collection answers use, newest first. */
async function spaceDocuments(spaceId: string): Promise<DocumentRecord[]> {
  const docs = (await listDocuments()).filter(
    (d) => d.spaceId === spaceId && (d.collection ?? DEFAULT_COLLECTION) === DEFAULT_COLLECTION,
  );
  return docs.sort((a, b) => (a.ingestedAt < b.ingestedAt ? 1 : -1));
}

async function withCounts(space: Space, chatCount?: number) {
  return {
    ...space,
    chatCount: chatCount ?? (await countChats(space.id)),
    documentCount: (await spaceDocuments(space.id)).length,
  };
}

function spaceNotFound(res: Response, id: string) {
  res.status(404).json({ error: `space not found: ${id}` });
}

app.get(
  "/spaces",
  route(async (_req, res) => {
    const [spaces, docs] = await Promise.all([listSpaces(userOf(res)?.id), listDocuments()]);
    const docCounts = new Map<string, number>();
    for (const d of docs) {
      if (!d.spaceId || (d.collection ?? DEFAULT_COLLECTION) !== DEFAULT_COLLECTION) continue;
      docCounts.set(d.spaceId, (docCounts.get(d.spaceId) ?? 0) + 1);
    }
    res.json({ spaces: spaces.map((s) => ({ ...s, documentCount: docCounts.get(s.id) ?? 0 })) });
  }),
);

app.post(
  "/spaces",
  route(async (req, res) => {
    const name = spaceNameFrom((req.body as { name?: unknown } | undefined)?.name);
    if (!name) {
      res.status(400).json({ error: "name is required and must be a non-empty string" });
      return;
    }
    res.status(201).json({ space: { ...(await createSpace(name, ownerId(res))), chatCount: 0, documentCount: 0 } });
  }),
);

app.get(
  "/spaces/:id",
  route(async (req, res) => {
    const space = await ownedSpace(res, req.params.id);
    if (!space) return spaceNotFound(res, req.params.id);
    res.json({ space: await withCounts(space) });
  }),
);

app.patch(
  "/spaces/:id",
  route(async (req, res) => {
    const name = spaceNameFrom((req.body as { name?: unknown } | undefined)?.name);
    if (!name) {
      res.status(400).json({ error: "name is required and must be a non-empty string" });
      return;
    }
    const space = (await ownedSpace(res, req.params.id)) ? await renameSpace(req.params.id, name) : null;
    if (!space) return spaceNotFound(res, req.params.id);
    res.json({ space: await withCounts(space) });
  }),
);

// Deletes the Space, its chats, its files and their chunks. If the chunks can't be
// deleted, nothing is: the file records are put back and the Space and chats are kept.
app.delete(
  "/spaces/:id",
  route(async (req, res) => {
    const id = req.params.id;
    const space = await ownedSpace(res, id);
    if (!space) return spaceNotFound(res, id);
    const chats = await countChats(id);
    let removed: DocumentRecord[] = [];
    let vectorError: unknown = null;
    let found: boolean;
    try {
      found = await deleteSpace(id, async () => {
        removed = await deleteDocumentsWhere((d) => d.spaceId === id);
        const collections = new Set([DEFAULT_COLLECTION, ...removed.map((d) => d.collection ?? DEFAULT_COLLECTION)]);
        try {
          for (const c of collections) await deleteBySpaceId(c, id);
        } catch (e) {
          vectorError = e;
          await restoreDocuments(removed).catch(() => {});
          throw e;
        }
      });
    } catch (e) {
      if (!vectorError) throw e;
      const msg = reportFailure("[spaces]", e);
      res.status(502).json({ error: `Vector store delete failed; space kept: ${msg}` });
      return;
    }
    if (!found) return spaceNotFound(res, id);
    res.json({ deleted: id, chats, documents: removed.length });
  }),
);

app.get(
  "/spaces/:id/conversations",
  route(async (req, res) => {
    if (!(await ownedSpace(res, req.params.id))) return spaceNotFound(res, req.params.id);
    res.json({ conversations: await listConversations(req.params.id) });
  }),
);

app.post(
  "/spaces/:id/conversations",
  route(async (req, res) => {
    const space = await ownedSpace(res, req.params.id);
    if (!space) return spaceNotFound(res, req.params.id);
    const raw = (req.body as { title?: unknown } | undefined)?.title;
    const title = typeof raw === "string" && raw.trim() ? titleFrom(raw) : DEFAULT_TITLE;
    res.status(201).json({ conversation: await createConversation(title, space.id) });
  }),
);

app.get(
  "/spaces/:id/documents",
  route(async (req, res) => {
    if (!(await ownedSpace(res, req.params.id))) return spaceNotFound(res, req.params.id);
    res.json({ documents: await spaceDocuments(req.params.id) });
  }),
);

app.post(
  "/spaces/:id/ingest",
  receiveFile,
  route(async (req, res) => {
    if (!(await ownedSpace(res, req.params.id))) {
      if (req.file) await unlink(req.file.path).catch(() => {});
      return spaceNotFound(res, req.params.id);
    }
    await ingestInto(req.params.id, req, res);
  }),
);

// ----- 404 (no route matched) ---------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ error: `route not found: ${req.method} ${req.path}` });
});

// ----- centralized error middleware ---------------------------------------------
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // Mid-stream failures can't change the status any more; log and close.
  if (res.headersSent) {
    // eslint-disable-next-line no-console
    console.error(`[unhandled after headers sent] ${errorText(err)}`);
    if (!res.writableEnded) res.end();
    return;
  }
  const known = errorResponse(err);
  if (known) {
    res.status(known.status).json({ error: known.error });
    return;
  }
  // eslint-disable-next-line no-console
  console.error(`[unhandled] ${errorText(err)}`);
  // The details stay in the log: an unexpected error can name tables, paths or addresses.
  res.status(500).json({ error: "something went wrong on the server; the API log has the details" });
});

// Re-export getDocument for completeness/tests if needed elsewhere
export { getDocument };

/**
 * Files indexed before Spaces existed have no spaceId: put their chunks and records in the
 * General Space (created here if needed). Idempotent; runs on every start.
 */
async function assignPreSpaceData(): Promise<void> {
  const collection = DEFAULT_COLLECTION;
  const isUnscoped = (d: DocumentRecord) => !d.spaceId && (d.collection ?? collection) === collection;
  const [records, points] = await Promise.all([listDocuments(), countUnscopedPoints(collection)]);
  await ensureSpaceIndex(collection);
  const unscopedRecords = records.filter(isUnscoped).length;
  if (!unscopedRecords && !points) return;
  const general = await getOrCreateDefaultSpace(authConfig ? await firstUserId() : null);
  const moved = await assignUnscopedPoints(collection, general.id);
  await updateDocuments((d) => (isUnscoped(d) ? { ...d, spaceId: general.id } : null));
  // eslint-disable-next-line no-console
  console.log(`[spaces] moved ${unscopedRecords} file(s) and ${moved} chunk(s) from before Spaces into "${general.name}"`);
}

/**
 * Chunks in the collection with no record answer questions but aren't in the Files panel. Only
 * reported, never deleted: another checkout may share the collection.
 */
async function warnAboutUnlistedChunks(): Promise<void> {
  const counts = await documentIdCounts(DEFAULT_COLLECTION);
  const known = new Set((await listDocuments()).map((d) => d.id));
  const unlisted = [...counts.keys()].filter((id) => !known.has(id));
  if (!unlisted.length) return;
  // eslint-disable-next-line no-console
  console.warn(
    `[documents] ${unlisted.length} document(s) in '${DEFAULT_COLLECTION}' are searchable but not in the document list. ` +
      "To see and list them: npx tsx scripts/reconcile-documents.ts",
  );
}

/** Upkeep that must not stop the API from starting. */
async function startupChecks(): Promise<void> {
  const failed = (what: string) => (e: unknown) => console.error(`[startup] ${what} failed:`, errorText(e));
  await removeOldUploads().catch(failed("removing old uploads"));
  await ensureDocumentBackup().catch(failed("backing up the document list"));
  await warnAboutUnlistedChunks().catch(failed("checking for unlisted documents"));
}

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`local-rag API listening on http://localhost:${PORT}${authConfig ? " (login on)" : ""}`);
  void assignPreSpaceData()
    .catch((e) => {
      // eslint-disable-next-line no-console
      console.error("[spaces] could not assign files from before Spaces (retried on next start):", errorText(e));
    })
    .then(startupChecks);
});

export { app };
