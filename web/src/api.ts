import type { AnswerModel, Conversation, ConversationSummary, DocumentRecord, Health, Space, StreamEvent } from "./types";

const BASE = "/api";

/** A non-2xx response. `message` is the server's `{ error }` text when it sent one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_DOWN = "Can't reach LocalCortex. Start it with `docker compose --profile app up -d`, then try again.";

/** fetch, with a dropped or refused connection reported in the app's own words. */
async function reach(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, init);
  } catch (e) {
    if (e instanceof TypeError) throw new ApiError(0, API_DOWN);
    throw e; // aborted by the caller
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string") return new ApiError(res.status, body.error);
  } catch {
    // Not JSON. Every API error is JSON, so a bare 5xx comes from the proxy in front
    // (nginx or Vite) failing to reach the API at all.
    if (res.status >= 500) return new ApiError(res.status, API_DOWN);
  }
  return new ApiError(res.status, `${res.status} ${res.statusText}`);
}

// ----- login ---------------------------------------------------------------------
// With login on, every call carries the signed-in user's access token. The auth state
// (state/auth.tsx) registers where to get it and what to do when the server says the
// session is no longer valid.
type TokenProvider = () => Promise<string | null>;
let tokenProvider: TokenProvider = async () => null;
let onUnauthorized: () => void = () => {};

export function setAuthHandlers(handlers: { token: TokenProvider; unauthorized: () => void }): void {
  tokenProvider = handlers.token;
  onUnauthorized = handlers.unauthorized;
}

/** fetch for API paths: adds the access token, and reports a 401 to the auth state. */
async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await tokenProvider();
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  const res = await reach(path, { ...init, headers });
  if (res.status === 401) onUnauthorized();
  return res;
}

export interface AuthConfig {
  enabled: boolean;
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
}

export async function getAuthConfig(): Promise<AuthConfig> {
  const res = await reach("/auth/config");
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as AuthConfig;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers,
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

export async function getHealth(): Promise<Health> {
  return request<Health>("/health");
}

export async function listConversations(): Promise<ConversationSummary[]> {
  return (await request<{ conversations: ConversationSummary[] }>("/conversations")).conversations;
}

export async function createConversation(spaceId: string): Promise<Conversation> {
  const { conversation } = await request<{ conversation: ConversationSummary }>(`/spaces/${encodeURIComponent(spaceId)}/conversations`, {
    method: "POST",
    body: "{}",
  });
  return { ...conversation, messages: [] };
}

export async function getConversation(id: string, signal?: AbortSignal): Promise<Conversation> {
  return (await request<{ conversation: Conversation }>(`/conversations/${encodeURIComponent(id)}`, { signal })).conversation;
}

export async function renameConversation(id: string, title: string): Promise<ConversationSummary> {
  return (
    await request<{ conversation: ConversationSummary }>(`/conversations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    })
  ).conversation;
}

export async function deleteConversation(id: string): Promise<void> {
  await request(`/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export interface MessageStream {
  events: AsyncIterable<StreamEvent>;
}

function parseStatus(buffer: string, piece: string): { events: StreamEvent[]; rest: string }{
  const parts = (buffer + piece).split("\n");
  const events: StreamEvent[] = [];
  const rest = parts.pop()?? "";
  for(const part of parts){
    part!="" && events.push(JSON.parse(part) as StreamEvent);
  }
  return {events, rest};
}
/**
 * Sends a message and resolves once the answer starts streaming. Failures before the
 * stream starts (400/404/503) reject with an ApiError; aborting `signal` stops the
 * answer server-side too (the server cancels generation when the connection drops).
 * `retry` answers the last question again instead of adding it a second time.
 */
export async function sendMessage(id: string, content: string, model: string, signal: AbortSignal, retry = false): Promise<MessageStream> {
  const res = await apiFetch(`/conversations/${encodeURIComponent(id)}/messages`, {
    method: "POST",
    headers: {"accept":"application/x-ndjson","content-type":"application/json"},
    body: JSON.stringify({ content, model, retry }),
    signal,
  });
  if (!res.ok) throw await errorFrom(res);
  if (!res.body) throw new ApiError(res.status, "The response had no body to stream.");

  const body = res.body;
  async function* tokens() {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    try {
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        if (text) {
          const {events, rest} = parseStatus(buffer, text);
          buffer = rest;  
          for(const event of events){
            if(event.type == "error") throw new Error(event.message);
            yield event;
          } 
        }
      }
      const tail = decoder.decode();
        const {events} = parseStatus(buffer,tail+"\n");
        for(const event of events){
          if(event.type == "error") throw new Error(event.message);
          yield event;
        }
    } finally {
      reader.releaseLock();
    }
  }
  return { events: tokens()};
}

export async function listDocuments(spaceId: string): Promise<DocumentRecord[]> {
  return (await request<{ documents: DocumentRecord[] }>(`/spaces/${encodeURIComponent(spaceId)}/documents`)).documents;
}

export interface UploadResult {
  documentId: string;
  chunkCount: number;
  /** Only when some pages of a PDF had no text to index. */
  unreadablePages?: { count: number; total: number };
}

/** Uploads and indexes one file. Resolves when indexing is done, which can take a while. */
export async function uploadDocument(spaceId: string, file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/ingest`, { method: "POST", body: form });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as UploadResult;
}

export async function deleteDocument(id: string): Promise<void> {
  await request(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function listModels(): Promise<{ models: AnswerModel[]; default: string }> {
  return request<{ models: AnswerModel[]; default: string }>("/models");
}

/** The signed-in user's neuron budget over a rolling 24 hours (kept by the answer proxy). */
export type Usage =
  | { enabled: false }
  | {
      enabled: true;
      limit: number;
      used: number;
      remaining: number;
      windowHours: number;
      /** When the oldest call in the window drops out (ISO), or null with nothing used. */
      nextFreeAt: string | null;
      /** When everything used so far has dropped out (ISO), or null. */
      clearAt: string | null;
      calls: number;
      /** Neurons per answer model name. */
      byModel: Record<string, number>;
      /** Gemma and GLM questions; `switched` says why Granite answers now. Older proxies omit it. */
      premium?: { limit: number; used: number; nextFreeAt: string | null; switched: "user" | "everyone" | null };
    };

export async function getUsage(): Promise<Usage> {
  return request<Usage>("/usage");
}

/** "Notify me" at the usage limit: the proxy notes this account (and its email) as wanting more. */
export async function notifyInterest(): Promise<void> {
  await request<{ ok: true }>("/usage/interest", { method: "POST" });
}

/** The yes or no to "Would you want more Gemma?". Nothing else is sent. */
export async function sendWantMore(want: boolean): Promise<void> {
  await request<{ ok: true }>("/usage/want-more", { method: "POST", body: JSON.stringify({ want }) });
}

export async function listSpaces(): Promise<Space[]> {
  return (await request<{ spaces: Space[] }>("/spaces")).spaces;
}

export async function getSpace(id: string): Promise<Space> {
  return (await request<{ space: Space }>(`/spaces/${encodeURIComponent(id)}`)).space;
}

export async function createSpace(name: string): Promise<Space> {
  return (await request<{ space: Space }>("/spaces", { method: "POST", body: JSON.stringify({ name }) })).space;
}

export async function renameSpace(id: string, name: string): Promise<Space> {
  return (
    await request<{ space: Space }>(`/spaces/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name }) })
  ).space;
}

/** Deletes the Space with its chats, files and their chunks. */
export async function deleteSpace(id: string): Promise<{ chats: number; documents: number }> {
  return request<{ chats: number; documents: number }>(`/spaces/${encodeURIComponent(id)}`, { method: "DELETE" });
}
