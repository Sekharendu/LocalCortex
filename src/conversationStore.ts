import { pool, withTransaction } from "./db.js";
import type { Citation } from "./types.js";

export type MessageRole = "user" | "assistant";
export type MessageStatus = "interrupted" | "error";

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  citations: Citation[] | null;
  /** null = complete */
  status: MessageStatus | null;
  /** Answer model key for assistant messages (null for user messages and older answers). */
  model: string | null;
  /** Why generation failed (null: the answer didn't fail, user messages, older answers). */
  failedReason: string | null;
  createdAt: string;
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

// An id that isn't a UUID can't exist; answering "not found" avoids a Postgres
// "invalid input syntax for type uuid" error turning a bad URL into a 500.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ConversationRow {
  id: string;
  space_id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
}

interface MessageRow {
  id: string;
  role: MessageRole;
  content: string;
  citations: Citation[] | null;
  status: MessageStatus | null;
  model: string | null;
  failed_reason: string | null;
  created_at: Date;
}

function toSummary(r: ConversationRow): ConversationSummary {
  return { id: r.id, spaceId: r.space_id, title: r.title, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString() };
}

function toMessage(r: MessageRow): Message {
  return {
    id: r.id,
    role: r.role,
    content: r.content,
    citations: r.citations,
    status: r.status,
    model: r.model,
    failedReason: r.failed_reason,
    createdAt: r.created_at.toISOString(),
  };
}

const CONV_COLUMNS = "id, space_id, title, created_at, updated_at";

export async function createConversation(title: string, spaceId: string): Promise<ConversationSummary> {
  const { rows } = await pool.query<ConversationRow>(
    `INSERT INTO conversations (title, space_id) VALUES ($1, $2) RETURNING ${CONV_COLUMNS}`,
    [title, spaceId],
  );
  return toSummary(rows[0]);
}

/** Most recently active first; only one Space's chats when `spaceId` is given. */
/** Most recently active first; `spaceId` limits to one Space, `userId` to that user's Spaces. */
export async function listConversations(spaceId?: string, userId?: string): Promise<ConversationSummary[]> {
  if (spaceId !== undefined && !UUID_RE.test(spaceId)) return [];
  const { rows } = userId === undefined
    ? await pool.query<ConversationRow>(
        `SELECT ${CONV_COLUMNS} FROM conversations WHERE $1::uuid IS NULL OR space_id = $1::uuid ORDER BY updated_at DESC`,
        [spaceId ?? null],
      )
    : await pool.query<ConversationRow>(
        `SELECT ${CONV_COLUMNS} FROM conversations
          WHERE ($1::uuid IS NULL OR space_id = $1::uuid)
            AND space_id IN (SELECT id FROM spaces WHERE user_id = $2::text)
          ORDER BY updated_at DESC`,
        [spaceId ?? null, userId],
      );
  return rows.map(toSummary);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  if (!UUID_RE.test(id)) return null;
  const conv = await pool.query<ConversationRow>(
    `SELECT ${CONV_COLUMNS} FROM conversations WHERE id = $1`,
    [id],
  );
  if (conv.rows.length === 0) return null;
  const msgs = await pool.query<MessageRow>(
    "SELECT id, role, content, citations, status, model, failed_reason, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at, id",
    [id],
  );
  return { ...toSummary(conv.rows[0]), messages: msgs.rows.map(toMessage) };
}

/**
 * On a retry: the saved question to answer again and the failed answers to replace.
 * Null when the question isn't the last one saved, or already has a complete answer.
 */
export function failedTurn(
  messages: Pick<Message, "id" | "role" | "content" | "status">[],
  content: string,
): { questionIndex: number; failedIds: string[] } | null {
  const questionIndex = messages.map((m) => m.role).lastIndexOf("user");
  if (questionIndex < 0 || messages[questionIndex].content !== content) return null;
  const answers = messages.slice(questionIndex + 1);
  if (answers.some((m) => m.status === null)) return null;
  return { questionIndex, failedIds: answers.map((m) => m.id) };
}

/**
 * Appends a message and bumps the conversation's updated_at in one transaction.
 * `replaces` are earlier messages of this chat to delete with it (a retried answer).
 */
export async function appendMessage(
  conversationId: string,
  message: { role: MessageRole; content: string; citations?: Citation[] | null; status?: MessageStatus | null; model?: string | null; failedReason?: string | null },
  replaces: string[] = [],
): Promise<Message> {
  return withTransaction(async (client) => {
    if (replaces.length) {
      await client.query("DELETE FROM messages WHERE conversation_id = $1 AND id::text = ANY($2::text[])", [conversationId, replaces]);
    }
    const { rows } = await client.query<MessageRow>(
      `INSERT INTO messages (conversation_id, role, content, citations, status, model, failed_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, role, content, citations, status, model, failed_reason, created_at`,
      [
        conversationId,
        message.role,
        message.content,
        message.citations ? JSON.stringify(message.citations) : null,
        message.status ?? null,
        message.model ?? null,
        message.failedReason ?? null,
      ],
    );
    await client.query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conversationId]);
    return toMessage(rows[0]);
  });
}

export async function renameConversation(id: string, title: string): Promise<ConversationSummary | null> {
  if (!UUID_RE.test(id)) return null;
  const { rows } = await pool.query<ConversationRow>(
    `UPDATE conversations SET title = $2, updated_at = now() WHERE id = $1 RETURNING ${CONV_COLUMNS}`,
    [id, title],
  );
  return rows.length ? toSummary(rows[0]) : null;
}

/** Deletes the conversation and (via ON DELETE CASCADE) its messages. */
export async function deleteConversation(id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  const { rowCount } = await pool.query("DELETE FROM conversations WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}
