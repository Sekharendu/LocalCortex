import { smallTalkReply } from "./generation/greeting.js";
import { retrieve, type RetrievedChunk, type RetrieveOptions } from "./retrieval/retriever.js";
import { buildPrompt, type HistoryMessage } from "./generation/promptBuilder.js";
import { generate, generateStream, LEGACY_RAG_SYSTEM_PROMPT, type QuestionRun } from "./generation/llm.js";
import { PARTIAL_ANSWER_SYSTEM_PROMPT, C_SYSTEM_PROMPT, type PromptVariant } from "./generation/promptVariants.js";
import { needsRewrite, rewriteFollowUp } from "./generation/rewrite.js";
import { countTokens } from "./generation/tokens.js";
import { assembleContext } from "./retrieval/context.js";
import { contextConfig, retrievalConfig, rewriteConfig, rerankConfig, answerSettings, answerConfig, type AnswerProfile } from "./config.js";
import { rerankLocal } from "./retrieval/localReranker.js";
import { expandAcronyms } from "./retrieval/acronyms.js";
import type { Citation } from "./types.js";
import { missingFileReply, resolveDocumentScope, scopeQuestion, type DocumentScope } from "./retrieval/documentScope.js";
import type { ModelKey } from "./generation/models.js";
import { planSummary, prepareSummary, messageSetup, type SummarySetup } from "./summarise.js";

export interface RetrieveForQuestionResult {
  documentScope: DocumentScope;
  prompt: string;
  /** Selected with the user template so generation cannot mix prompt variants. */
  systemPrompt: string;
  chunks: RetrievedChunk[];
  /** What the prompt's Context block holds (src/retrieval/context.ts). */
  passages: RetrievedChunk[];
  /** For follow-ups: the standalone question retrieval searched with, when rewriting succeeded. */
  searchQuestion?: string;
}

export interface AskOptions extends Omit<RetrieveOptions, "previousQuestion"> {
  /** Earlier turns of the conversation, oldest first. Follow-ups are rewritten into a
   * standalone question for retrieval, and the model sees the history to resolve "it". */
  history?: HistoryMessage[];
  /** Experimental answer instructions; omitted preserves the production prompt. */
  promptVariant?: PromptVariant;
  /** Request-local old/new presets; no shared config mutation. */
  answerProfile?: AnswerProfile;
  /** Evaluation may pin temperature without changing the provider default. */
  temperature?: number;
  /** Cancels rewriting, reranking and generation, e.g. when the user presses Stop. */
  signal?: AbortSignal;
  /** Called as each pipeline stage starts (rewrite, search, rerank, context, generate);
   * the chat route turns these into live NDJSON "step" lines. */
  onStep?(event: streamedStatus): void;
  /** Answer model key (src/generation/models.ts); the default model when omitted. */
  model?: ModelKey;
  /** Shared by every model call for this question; `answeredBy` is filled in as it runs. */
  questionRun?: QuestionRun;
}

export interface AnswerResult {
  answer: string;
  chunks: RetrievedChunk[];
  citations: Citation[];
}

/**
 * Streaming setup result: the eager work is done (retrieve + buildPrompt), so citations
 * are known up front. The tokens generator is the lazy half -- the model hasn't been
 * called yet when setup resolves. Routes that want streamed tokens and the citations
 * digest in one call get both without doubling the retrieve/embed cost.
 */
export interface StreamSetup {
  tokens: AsyncGenerator<string>;
  citations: Citation[];
}

/**
 * Derive the distinct { source, page } pairs from a retrieved-chunks array, in
 * first-appearance order. Only sources for chunks that cleared the retrieval threshold
 * (i.e. were actually included in the prompt context) appear here -- we never invent
 * citations for chunks that didn't make the cut. The key uses a NUL sentinel so
 * page === undefined compares distinctly from page === 0 (which wouldn't happen in
 * practice but keeps the contract honest).
 */
function buildCitations(chunks: RetrievedChunk[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const c of chunks) {
    const key = `${c.source}\0${c.page ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: c.source, ...(c.page !== undefined ? { page: c.page } : {}) });
  }
  return out;
}

export interface streamedStatus{
  type: "step",
  step:"rerank"|"search"|"rewrite"|"context"|"generate"
}

/**
 * Shared orchestrator prep: retrieve chunks for the question, build the prompt via
 * the prompt builder. Pulled out so the streaming and non-streaming variants of
 * answerQuestion don't duplicate retrieve+buildPrompt logic -- both end up with
 * { prompt, chunks } and then choose their generation path.
 *
 * Returned chunks are also the source of the citations digest (deduped { source, page }).
 */
export async function retrieveForQuestion(
  question: string,
  options: AskOptions = {},
): Promise<RetrieveForQuestionResult> {
  const { history = [], signal, answerProfile, onStep, temperature: _temperature, promptVariant: requestedVariant, model, questionRun, ...retrieveOptions } = options;
  const settings = answerSettings(answerProfile);
  const promptVariant = requestedVariant ?? settings.promptVariant;
  const requestedTopK = retrieveOptions.topK;
  retrieveOptions.topK ??= settings.topK;
  signal?.throwIfAborted();
  // Only a question that refers back is searched together with an earlier one; mixing a
  // standalone question with the previous topic buried its own answer. "hi" or "thanks"
  // is not a question this one could be following up on.
  const previousQuestion = needsRewrite(question)
    ? [...history].reverse().find((m) => m.role === "user" && !smallTalkReply(m.content))?.content
    : undefined;
  const scopeText = scopeQuestion(question, history.filter(m => m.role === "user").map(m => m.content));
  let documentScope = retrieveOptions.documentScope ?? await resolveDocumentScope(
    scopeText,
    retrieveOptions.collection ?? retrievalConfig.collection,
    retrieveOptions.spaceId,
  );
  // A document carried over from an earlier question is a preference, not a limit. Not
  // when this question asks for a revision of it: another revision is a wrong answer.
  const inheritedScope = retrieveOptions.documentScope === undefined && scopeText !== question
    && scopeText.endsWith(`\n${question}`) && documentScope.status === "resolved";
  const namedExactly = retrieveOptions.documentScope === undefined && retrieveOptions.scoreThreshold === undefined
    && scopeText === question && documentScope.match === "exact";
  retrieveOptions.documentScope = documentScope;
  const rerankBackend = rerankConfig.enabled ? rerankConfig.backend : "off";
  // Local reranking: search top 20 -> blend -> top 10 (unless the caller asked for a k).
  const finalTopK = rerankBackend === "local"
    ? requestedTopK ?? rerankConfig.finalTopK
    : retrieveOptions.topK ?? retrievalConfig.topK;
  if (rerankBackend === "local") retrieveOptions.topK = Math.max(rerankConfig.candidateLimit, finalTopK);
  signal?.throwIfAborted();
  const search = async (text: string, extra: Partial<RetrieveOptions> = {}): Promise<RetrievedChunk[]> => {
    const found = await retrieve(text, { ...retrieveOptions, ...extra });
    if (found.length > 0) return found;
    signal?.throwIfAborted();
    // "What does config.txt say?" resembles nothing in config.txt, so it misses the gate.
    // The user named that file exactly: read its best chunks, never another file's. The
    // prompt still refuses when they hold no answer. A caller's own threshold stands.
    if (namedExactly) return retrieve(text, { ...retrieveOptions, ...extra, scoreThreshold: 0, followupFloor: 0 });
    if (!inheritedScope && documentScope.match !== "loose") return found;
    documentScope = { status: "unrestricted", references: [] };
    retrieveOptions.documentScope = documentScope;
    return retrieve(text, { ...retrieveOptions, ...extra });
  };
  let chunks: RetrievedChunk[];
  let searchQuestion: string | undefined;
  if (documentScope.documentIds?.length === 0) {
    chunks = [];
  } else if (previousQuestion === undefined) {
    onStep?.({
      "type":"step",
      "step": "search"
    });
    chunks = await search(question);
  } else {
    // A follow-up: search with its standalone form, gated like any first question. If
    // rewriting is off or fails, fall back to previous + current question with the
    // follow-up floor.
    if(rewriteConfig.enabled){
      onStep?.({
      "type":"step",
      "step": "rewrite"
      });
      searchQuestion = (await rewriteFollowUp(history, question, signal, {
        // Granite questions aren't counted, so their rewrite mustn't use up a Gemma one.
        ...(model === "granite-4.0-micro" ? { model } : {}),
        ...(questionRun ? { question: { id: questionRun.id } } : {}),
      })) ?? undefined;
      signal?.throwIfAborted();
    } 
    
  
    onStep?.({
      "type":"step",
      "step": "search"
    });
    chunks = searchQuestion
      ? await search(searchQuestion)
      : await search(question, { previousQuestion });
  }
  signal?.throwIfAborted();
  if (rerankBackend !== "off" && chunks.length > 0) {
    onStep?.({
      "type":"step",
      "step": "rerank"
    });
    const rerankQuestion = searchQuestion
      ? expandAcronyms(searchQuestion)
      : previousQuestion?.trim()
        ? `${expandAcronyms(previousQuestion)}\n${expandAcronyms(question)}`
        : expandAcronyms(question);
    // Failures keep the search order (logged).
    chunks = await rerankLocal(rerankQuestion, chunks, finalTopK, signal);
    signal?.throwIfAborted();
  }
  // The model still sees the user's own words plus the history. It reads the assembled
  // passages (whole small documents, or hits plus neighbours); citations still come from
  // the chunks retrieval returned.
  let passages; 
    if(contextConfig.expand && chunks.length > 0){
      onStep?.({
        "type": "step",
        "step":'context'
      });
      passages = await assembleContext(chunks, {
          collection: retrieveOptions.collection ?? retrievalConfig.collection,
          budgetTokens: contextBudget(question, history, promptVariant, settings.numCtx),
          wholeMaxTokens: contextConfig.wholeDocMaxTokens,
          chunkedMaxTokens: settings.chunkedDocMaxTokens,
          titleChunk: contextConfig.titleChunk,
        })
     }else 
     {
      passages = chunks;
    }
  signal?.throwIfAborted();
  const prompt = buildPrompt(question, passages, history, promptVariant);
  const systemPrompt = systemForVariant(promptVariant);
  return { prompt, systemPrompt, chunks, passages, searchQuestion, documentScope };
}

/** Retained llama3 template overhead estimate; approximate for hosted Qwen generation. */
const TEMPLATE_OVERHEAD_TOKENS = 32;
function systemForVariant(variant: PromptVariant): string {
  return variant === "concise" ? C_SYSTEM_PROMPT : variant === "partial" ? PARTIAL_ANSWER_SYSTEM_PROMPT : LEGACY_RAG_SYSTEM_PROMPT;
}

/** llama3 tokens left for context passages in this request's num_ctx window. */
export function contextBudget(question: string, history: HistoryMessage[], variant: PromptVariant = answerSettings().promptVariant, numCtx = contextConfig.numCtx): number {
  // The prompt with one empty passage is everything except the passages themselves.
  const skeleton = buildPrompt(question, [{ text: "", source: "", score: 0 }], history, variant);
  const systemPrompt = systemForVariant(variant);
  return (
    numCtx -
    TEMPLATE_OVERHEAD_TOKENS -
    countTokens(systemPrompt) -
    countTokens(skeleton) -
    contextConfig.answerReserveTokens
  );
}

/**
 * One place that ties retrieval and generation together (non-streaming). Returns the
 * full answer text plus the citations digest built from the chunks that cleared the
 * retrieval threshold for this question. Non-streaming callers (POST /query default)
 * get { answer, chunks, citations }; consumers that don't care about citations can
 * ignore the field -- it's additive.
 *
 * Why two functions instead of one with a stream flag: a single function returning
 * `Promise<AnswerResult> | AsyncGenerator<string>` is unergonomic to type and to
 * call. Two single-purpose functions, both sharing retrieveForQuestion, keeps the
 * type system honest while centralizing the retrieve+buildPrompt+citations logic.
 */
export async function answerQuestion(
  question: string,
  opts: AskOptions = {},
): Promise<AnswerResult> {
  const summary = await summarySetup(question, opts, false);
  if (summary) {
    let answer = "";
    for await (const t of summary.tokens) answer += t;
    return { answer: answer.trim(), chunks: [], citations: summary.citations };
  }
  const { prompt, systemPrompt, chunks, documentScope } = await retrieveForQuestion(question, opts);
  const missing = chunks.length === 0 ? missingFileReply(documentScope) : null;
  if (missing) return { answer: missing, chunks, citations: [] };
  opts.onStep?.({
    "type":"step",
    "step":"generate"
  })
  const answer = await generate(prompt, { signal: opts.signal, system: systemPrompt, maxTokens: answerConfig.maxOutputTokens, model: opts.model, question: opts.questionRun, ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}) });
  return { answer, chunks, citations: buildCitations(chunks) };
}

/**
 * Streaming variant: retrieve + buildPrompt EAGERLY (the await), compute citations
 * up front from the retrieved chunks, then return a token-streaming generator. The
 * eager setup is critical -- it lets callers (the /query streaming route) catch
 * pre-stream infrastructure failures (Qdrant down, Ollama embed down) BEFORE
 * flushing response headers, so they can return a normal 503 JSON envelope. A lazy
 * generator returning AsyncGenerator<string> would force those errors to surface
 * mid-stream as footers since the generator doesn't run until the first iteration --
 * by which point the route has already committed to a 200 + streaming headers.
 *
 * Citations are computed at setup time (cheap: a dedup pass over the chunk array)
 * and returned in the StreamSetup object; the route sets them in an HTTP response
 * header BEFORE flushing the token stream so clients reading just the body bytes
 * see the same answer text as before, and clients wanting citation metadata read
 * the header -- zero body-format change, citations in a metadata side channel.
 */
export async function answerQuestionStream(
  question: string,
  opts: AskOptions = {},
): Promise<StreamSetup> {
  const summary = await summarySetup(question, opts, true);
  if (summary) return summary;
  const { prompt, systemPrompt, chunks, documentScope } = await retrieveForQuestion(question, opts);
  const missing = chunks.length === 0 ? missingFileReply(documentScope) : null;
  if (missing) return messageSetup(missing);
  opts.onStep?.({
    "type":"step",
    "step":"generate"
  })
  return {
    tokens: generateStream(prompt, opts.signal, { system: systemPrompt, maxTokens: answerConfig.maxOutputTokens, model: opts.model, question: opts.questionRun, ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}) }),
    citations: buildCitations(chunks),
  };
}

/**
 * "Summarise <document>" requests (src/summarise.ts), handled before retrieval: they name
 * a document, so the relevance gate does not apply. null for every other message, which
 * then takes the normal path unchanged. Eager like retrieveForQuestion: the document
 * listing and chunk reads happen here, so a Qdrant outage is a pre-stream failure.
 * An explicit documentScope (evaluation) is a retrieval constraint: skip summaries then.
 * A bare greeting or thanks (src/generation/greeting.ts) gets its fixed reply here too.
 */
async function summarySetup(question: string, opts: AskOptions, stream: boolean): Promise<SummarySetup | null> {
  if (opts.documentScope) return null;
  const collection = opts.collection ?? retrievalConfig.collection;
  opts.signal?.throwIfAborted();
  const reply = smallTalkReply(question);
  if (reply) return messageSetup(reply);
  const plan = await planSummary(question, opts.history ?? [], { collection, spaceId: opts.spaceId });
  if (!plan) return null;
  if (plan.kind === "message") return messageSetup(plan.text);
  return prepareSummary(plan.doc, question, { collection, stream, signal: opts.signal, model: opts.model, questionRun: opts.questionRun });
}
