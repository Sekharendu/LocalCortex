// Mirrors the API's shapes (src/conversationStore.ts, src/types.ts on the server).

export type stepName = "rewrite" | "search" | "rerank" | "context" | "generate";

export interface Citation {
  source: string;
  page?: number;
}

export type MessageRole = "user" | "assistant";
/** null = complete */
export type MessageStatus = "interrupted" | "error" | null;

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  citations: Citation[] | null;
  status: MessageStatus;
  /** Answer model key for assistant messages; null for questions and older answers. */
  model: string | null;
  createdAt: string;
  failedReason: string | null;
}

export interface ConversationSummary {
  id: string;
  spaceId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation extends ConversationSummary {
  messages: Message[];
}

export interface Health {
  ollama: boolean;
  /** Whether the model that uploads and searches need is installed in Ollama. */
  embeddingModel: boolean;
  qdrant: boolean;
  postgres: boolean;
}

export interface DocumentRecord {
  id: string;
  source: string;
  ingestedAt: string;
  chunkCount: number;
  collection?: string;
  spaceId?: string;
}

/** A Space holds files and chats; its chats only search its own files. */
export interface Space {
  id: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  chatCount: number;
  documentCount: number;
}

export interface AnswerModel {
  key: string;
  label: string;
  description: string;
  /** Set by the picker while answers have moved to Granite; the server never sends it. */
  disabled?: boolean;
}

/** The longest question the API takes (src/requestChecks.ts MAX_QUESTION_CHARS). */
export const MAX_QUESTION_CHARS = 8_000;

/** What the loader can read (src/ingest/loader.ts SUPPORTED_EXTENSIONS). */
export const SUPPORTED_EXTENSIONS = [".txt", ".md", ".pdf", ".docx"];


export type StreamEvent =
  | { type: "step"; step: stepName }
  | { type: "sources"; sources: Citation[] }
  | { type: "model"; model: string }
  | { type: "token"; text: string }
  | { type: "error"; message: string }
  | { type: "done" };

