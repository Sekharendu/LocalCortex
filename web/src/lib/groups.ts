import type { ConversationSummary } from "../types";

/** How a Space sorts its chats (the sidebar's sort menu). */
export interface ChatListView {
  sort: "updated" | "created";
}

export const DEFAULT_VIEW: ChatListView = { sort: "updated" };

const timeOf = (chat: ConversationSummary, sort: ChatListView["sort"]) =>
  new Date(sort === "created" ? chat.createdAt : chat.updatedAt).getTime();

/** Newest first by last activity or by creation. */
export function sortChats(chats: ConversationSummary[], sort: ChatListView["sort"]): ConversationSummary[] {
  return [...chats].sort((a, b) => timeOf(b, sort) - timeOf(a, sort));
}
