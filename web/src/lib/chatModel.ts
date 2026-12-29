// The model the user picked for a chat. While switched the saved answers say Granite, so without
// this a chat would stay on Granite after Gemma comes back.
const chatKey = (id: string) => `localcortex.chatModel.${id}`;

export function chatModel(id: string): string | null {
  try {
    return localStorage.getItem(chatKey(id));
  } catch {
    return null; // storage blocked: the chat falls back to its last answer's model
  }
}

export function saveChatModel(id: string, model: string | null): void {
  try {
    if (model === null) localStorage.removeItem(chatKey(id));
    else localStorage.setItem(chatKey(id), model);
  } catch {
    // Storage blocked; see chatModel.
  }
}
