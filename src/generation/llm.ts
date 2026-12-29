import { randomUUID } from "node:crypto";
import { answerConfig } from "../config.js";
import { C_SYSTEM_PROMPT } from "./promptVariants.js";
import { GenerationError } from "../errors.js";
import { answerModel, DEFAULT_MODEL, modelKeyOf, type ModelKey } from "./models.js";
import { currentUser } from "../auth.js";
import { HOSTED } from "../hosted.js";
export { PARTIAL_ANSWER_SYSTEM_PROMPT } from "./promptVariants.js";

/** Cloudflare id of the default answer model. */
export const GENERATION_MODEL = answerModel(DEFAULT_MODEL).id;
const GEN_TIMEOUT_MS = Number(process.env.CLOUDFLARE_GEN_TIMEOUT_MS ?? 180_000);

// Baseline instructions are unchanged; the provider template keeps them in the system role.
export const LEGACY_RAG_SYSTEM_PROMPT = `You are a strict retrieval-augmented assistant. You answer questions using ONLY the context provided in the user's prompt. You do not use any outside or general knowledge to answer questions.

If the context does not contain enough information, you explicitly say "The provided context is insufficient to answer this question."
If no context was provided at all, you explicitly say "I could not find any relevant information in the knowledge base to answer this question."
You never speculate, fabricate, or guess.

When you can answer, start with the answer itself, as if you simply know it. Answer in full sentences and include any conditions, limits or exceptions the context gives (for example "Yes, up to three days per week, with your manager's approval." rather than just "Yes."). Do not mention the context, the passages, or any file names, and do not describe how you found the answer (no "According to...", "Based on the provided context...", "The answer would be..."). Do not add a sources line: the user is shown the sources separately. Never answer with just a name or a bare yes/no: when the question asks who or what someone or something is, describe them with the key facts the context gives (for a person: their role, work and background).`;


export const RAG_SYSTEM_PROMPT = answerConfig.profile === "legacy" ? LEGACY_RAG_SYSTEM_PROMPT : C_SYSTEM_PROMPT;

// Legacy parser retained for existing consumers/tests; hosted generation uses SSE below.
interface GenerateResponse {
  response?: string;
  done?: boolean;
  error?: string;
}

/**
 * Parse a newline-delimited JSON stream of GenerateResponse objects from an async
 * iterable of byte chunks. Exported separately from generateStream so unit tests
 * can feed it crafted byte sequences without mocking fetch.
 *
 * Buffer handling: maintain `buf` across reads, append each decoded chunk, split on
 * '\n', parse every complete line, and carry any trailing incomplete line over to
 * be prepended to the next chunk. A naive JSON.parse(chunk) implementation fails
 * here in two ways: (1) a single JSON object split across two chunks hits the
 * parser mid-key, (2) two complete objects concatenated in one chunk with no
 * newline between would make the second object unreachable by chunk-and-parse.
 *
 * Malformed complete lines throw GenerationError -- a corrupt stream is a real bug
 * signal, matching the project's fail-loud-on-infrastructure philosophy, not
 * something to silently swallow.
 */
export async function* parseNdjsonStream(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<GenerateResponse> {
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  for await (const chunk of chunks) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line.trim().length === 0) continue;
      let parsed: GenerateResponse;
      try {
        parsed = JSON.parse(line) as GenerateResponse;
      } catch (e) {
        throw new GenerationError(
          `Ollama stream returned a malformed JSON line: ${line.slice(0, 200)}`,
          { cause: e },
        );
      }
      yield parsed;
    }
  }
  // Flush decoder's trailing bytes.
  buf += decoder.decode();
  if (buf.trim().length > 0) {
    let parsed: GenerateResponse;
    try {
      parsed = JSON.parse(buf) as GenerateResponse;
    } catch (e) {
      throw new GenerationError(
        `Ollama stream ended with a malformed JSON line: ${buf.slice(0, 200)}`,
        { cause: e },
      );
    }
    yield parsed;
  }
}


/**
 * One user question. Rewriting, summary notes and the answer are separate model calls; they
 * share this id so the proxy counts one question and keeps one model for all of them.
 */
export interface QuestionRun {
  readonly id: string;
  /** The model that really answered: the proxy may use Granite once a free limit is reached. */
  answeredBy?: ModelKey;
}

export const newQuestionRun = (): QuestionRun => ({ id: randomUUID() });

export interface GenerateOptions {
  system?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Explicit API cap; defaults to 512. Shorter rewrite/custom limits remain supported. */
  maxTokens?: number;
  temperature?: number;
  /** Answer model key (src/generation/models.ts); the default model when omitted. */
  model?: ModelKey;
  /** The question this call belongs to; without it the proxy doesn't count or switch the call. */
  question?: QuestionRun;
}

/** Leftover reasoning, if a model emits it despite enable_thinking=false. */
const stripThink = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^[\s\S]*?<\/think>/, "");

type Completion = {
  success?: boolean;
  error?: unknown;
  errors?: unknown[];
  choices?: { message?: { content?: unknown }; delta?: { content?: unknown }; finish_reason?: string | null }[];
  usage?: unknown;
  response?: unknown;
};

function completion(value: unknown): Completion {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new GenerationError("Cloudflare returned an invalid completion");
  }
  const envelope = value as Completion & { result?: unknown };
  if (envelope.success === false || envelope.error || envelope.errors?.length) {
    throw new GenerationError("Cloudflare reported an inference error");
  }
  if ("result" in envelope) return completion(envelope.result);
  return envelope;
}

/**
 * Where answer requests go: always the LocalCortex Worker (worker/), which holds the Cloudflare
 * token itself and is called with the signed-in user's Firebase ID token. No install ever needs
 * a Cloudflare account or secret.
 */
function endpoint(modelId: string): { url: string; token: string } {
  const proxy = proxyBase();
  if (!proxy) throw new GenerationError("No LocalCortex proxy is configured (CLOUDFLARE_PROXY_URL)");
  const token = currentUser()?.accessToken;
  if (!token) throw new GenerationError("Answering through the LocalCortex proxy needs a signed-in user");
  return { url: `${proxy}/ai/run/${modelId}`, token };
}

/**
 * The LocalCortex proxy's base URL, validated: CLOUDFLARE_PROXY_URL when set (an override, e.g.
 * a local `wrangler dev`), otherwise the hosted Worker (src/hosted.ts). Null only when neither is.
 */
export function proxyBase(): string | null {
  const proxy = (process.env.CLOUDFLARE_PROXY_URL?.trim() || HOSTED.proxyUrl).replace(/\/+$/, "");
  if (!proxy) return null;
  let base: URL;
  try { base = new URL(proxy); } catch { throw new GenerationError("CLOUDFLARE_PROXY_URL is not a valid URL"); }
  const local = base.hostname === "localhost" || base.hostname === "127.0.0.1";
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) {
    throw new GenerationError("CLOUDFLARE_PROXY_URL must use https (http only for localhost)");
  }
  return proxy;
}

type RefusalKind = "limit" | "allocation" | null;

function failureHint(status: number, kind: RefusalKind = null): string {
  if (kind === "allocation") return " (today's free Cloudflare answer allowance is used up for everyone; answers resume once it frees up, within 24 hours)";
  if (status === 401) return " (sign in again)";
  if (status === 403) return " (answers need a Google or GitHub sign-in; sign out and sign in with one of them)";
  if (kind === "limit") return " (your 24-hour usage limit is used up; the usage meter under the message box shows when it frees up)";
  if (status === 429) return " (Cloudflare is busy; try again shortly)";
  return "";
}

/**
 * Why a 429 was refused: the user's own budget (the Worker's `usage limit reached`), the shared
 * daily allowance (the Worker's `cloudflare daily allocation used up`: its global cap, or
 * Cloudflare's own free allocation), or neither. Reads at most 4 KB, looks only at `error`.
 */
async function refusalKind(response: Response): Promise<RefusalKind> {
  try {
    const body = JSON.parse((await response.text()).slice(0, 4096)) as { error?: unknown };
    if (body.error === "usage limit reached") return "limit";
    if (body.error === "cloudflare daily allocation used up") return "allocation";
    return null;
  } catch {
    return null;
  }
}

/**
 * The signed-in user's neuron budget from the proxy (GET /usage), or null when answers don't go
 * through the proxy. Throws GenerationError if the proxy can't be reached or refuses.
 */
export async function fetchProxyUsage(token: string, timeoutMs = 10_000): Promise<Record<string, unknown> | null> {
  const proxy = proxyBase();
  if (!proxy) return null;
  let response: Response;
  try {
    response = await fetch(`${proxy}/usage`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new GenerationError("LocalCortex proxy unreachable");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new GenerationError(`LocalCortex proxy returned HTTP ${response.status}${failureHint(response.status)}`);
  }
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    throw new GenerationError("LocalCortex proxy sent an unreadable usage reply");
  }
}

/** POSTs to the proxy as this user. False when there is no proxy. */
async function postToProxy(path: string, token: string, body?: unknown, timeoutMs = 10_000): Promise<boolean> {
  const proxy = proxyBase();
  if (!proxy) return false;
  let response: Response;
  try {
    response = await fetch(`${proxy}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new GenerationError("LocalCortex proxy unreachable");
  }
  await response.body?.cancel().catch(() => {});
  if (!response.ok) throw new GenerationError(`LocalCortex proxy returned HTTP ${response.status}${failureHint(response.status)}`);
  return true;
}

/**
 * Tells the proxy this user wants to hear about a paid plan ("Notify me" at the usage limit).
 * The proxy takes the email from the signed-in user's token. False when there is no proxy.
 */
export const sendProxyInterest = (token: string): Promise<boolean> => postToProxy("/interest", token);

/** Records this user's yes/no to "Would you want more Gemma?". False when there is no proxy. */
export const sendProxyWantMore = (token: string, want: boolean): Promise<boolean> => postToProxy("/want-more", token, { want });

/** Per-call ownership: timeout covers headers AND body; callers always dispose. */
function request(prompt: string, stream: boolean, opts: GenerateOptions) {
  opts.signal?.throwIfAborted();
  if (!prompt.trim()) throw new GenerationError("Generation requires a non-empty prompt");
  // Resolved now, while the caller's request context (the signed-in user) is current.
  const model = answerModel(opts.model);
  const target = endpoint(model.id);
  const timeoutMs = opts.timeoutMs ?? GEN_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new GenerationError("Cloudflare generation timeout must be positive");
  if (opts.maxTokens !== undefined && (!Number.isInteger(opts.maxTokens) || opts.maxTokens < 1)) {
    throw new GenerationError("Generation output limit must be a positive integer");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, controller.signal]) : controller.signal;
  return {
    controller,
    signal,
    dispose() { clearTimeout(timer); controller.abort(); },
    async fetch() {
      // Messages API: Cloudflare applies each model's own chat template.
      const response = await fetch(target.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${target.token}`,
          ...(opts.question ? { "x-localcortex-question": opts.question.id } : {}),
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: opts.system ?? RAG_SYSTEM_PROMPT },
            { role: "user", content: prompt },
          ],
          stream,
          max_tokens: opts.maxTokens ?? answerConfig.maxOutputTokens,
          ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
          ...model.extra,
        }),
        signal,
      });
      if (!response.ok) {
        // Do not echo provider bodies: they may contain sensitive request data.
        const kind = response.status === 429 ? await refusalKind(response) : null;
        if (response.status !== 429) await response.body?.cancel().catch(() => {});
        throw new GenerationError(`LocalCortex proxy returned HTTP ${response.status}${failureHint(response.status, kind)}`);
      }
      if (opts.question) opts.question.answeredBy = modelKeyOf(response.headers.get("x-localcortex-model")) ?? opts.question.answeredBy;
      return response;
    },
  };
}

function generationFailure(error: unknown, caller: AbortSignal | undefined, timeout: AbortSignal): never {
  // Cancellation is not a recoverable rewrite failure and must not start more work.
  if (caller?.aborted) throw new GenerationError("Generation cancelled");
  if (timeout.aborted) throw new GenerationError("Cloudflare generation timed out");
  if (error instanceof GenerationError) throw error;
  // Raw fetch/JSON errors can include URLs or response fragments; never propagate them.
  throw new GenerationError("Cloudflare generation failed while sending or reading the response");
}

export async function generate(prompt: string, opts: GenerateOptions = {}): Promise<string> {
  const call = request(prompt, false, opts);
  try {
    const response = await call.fetch();
    const data = completion(await response.json());
    const content = data.choices?.[0]?.message?.content;
    const raw = typeof content === "string" ? content : typeof data.response === "string" ? data.response : "";
    const text = stripThink(raw).trim();
    if (!text) throw new GenerationError("Cloudflare returned no generated text");
    return text;
  } catch (error) {
    return generationFailure(error, opts.signal, call.controller.signal);
  } finally {
    call.dispose();
  }
}

/** Incremental SSE framing; handles split UTF-8, CRLF, comments and multiline data. */
async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "";
  let data: string[] = [];
  let eventSize = 0;
  const maxEventBytes = 1024 * 1024;
  try {
    for (;;) {
      const part = await reader.read();
      buffer += part.done ? decoder.decode() : decoder.decode(part.value, { stream: true });
      if (buffer.length > maxEventBytes) throw new GenerationError("Cloudflare stream event exceeded the size limit");
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        if (line === "") {
          if (data.length || event) yield { event, data: data.join("\n") };
          event = ""; data = []; eventSize = 0;
        } else if (line.startsWith("event:")) {
          event = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const value = line.slice(5).replace(/^ /, "");
          data.push(value);
          eventSize += value.length;
          if (eventSize > maxEventBytes) throw new GenerationError("Cloudflare stream event exceeded the size limit");
        }
      }
      if (part.done) {
        if (buffer.trim() || data.length || event) throw new GenerationError("Cloudflare stream ended with an incomplete event");
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function* generateStream(
  prompt: string,
  signal?: AbortSignal,
  options: Pick<GenerateOptions, "system" | "maxTokens" | "temperature" | "model" | "question"> = {},
): AsyncGenerator<string> {
  const call = request(prompt, true, { ...options, signal });
  let hasText = false;
  let finished = false;
  // Holds back the start of the answer until it's clear it isn't a <think> block.
  let head = "";
  let headDone = false;
  try {
    const response = await call.fetch();
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      await response.body?.cancel().catch(() => {});
      throw new GenerationError("Cloudflare did not return an SSE generation stream");
    }
    for await (const frame of sseEvents(response.body)) {
      if (frame.event === "error") throw new GenerationError("Cloudflare reported a streaming inference error");
      if (!frame.data) continue;
      if (frame.data.trim() === "[DONE]") { finished = true; break; }
      let value: unknown;
      try { value = JSON.parse(frame.data); }
      catch { throw new GenerationError("Cloudflare returned malformed stream JSON"); }
      const data = completion(value);
      // Text is in choices[0].delta.content. Frames with no choices carry usage, and the
      // last one is {"response":"","usage":…}; finish_reason may stay null, so [DONE] ends it.
      let text: string | undefined;
      if (Array.isArray(data.choices) && data.choices.length > 0) {
        const choice = data.choices[0];
        if (choice?.finish_reason !== undefined && choice.finish_reason !== null && typeof choice.finish_reason !== "string") {
          throw new GenerationError("Cloudflare returned an invalid stream finish reason");
        }
        const content = choice?.delta?.content;
        if (content !== undefined && content !== null && typeof content !== "string") {
          throw new GenerationError("Cloudflare returned invalid stream text");
        }
        text = content ?? undefined;
      } else if (typeof data.response === "string") {
        text = data.response;
      } else if (data.usage === undefined) {
        throw new GenerationError("Cloudflare returned an invalid stream completion");
      }
      if (!text) continue;
      if (!headDone) {
        head += text;
        const trimmed = head.trimStart();
        if ("<think>".startsWith(trimmed) || (trimmed.startsWith("<think>") && !trimmed.includes("</think>"))) continue;
        text = trimmed.startsWith("<think>") ? stripThink(trimmed).trimStart() : head;
        headDone = true;
        if (!text) continue;
      }
      hasText ||= text.trim().length > 0;
      yield text;
    }
    if (!finished) throw new GenerationError("Cloudflare generation stream ended before completion");
    // A very short answer that looked like the start of "<think>" (e.g. "<") is still an answer.
    if (!headDone && head.trim() && !head.trimStart().startsWith("<think>")) { hasText = true; yield head; }
    if (!hasText) throw new GenerationError("Cloudflare returned no generated text");
  } catch (error) {
    generationFailure(error, signal, call.controller.signal);
  } finally {
    call.dispose();
  }
}
