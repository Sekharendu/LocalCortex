import { useState, useEffect } from "react";
import { Search, X } from "lucide-react";
import { useChat } from "../state/chat";
import { chatPath } from "../lib/route";

interface SearchProps {
  onClose(): void;
  onNavigate(path: string): void;
}

export function ChatSearchModal({ onClose, onNavigate }: SearchProps) {
  const { spaces, chats } = useChat();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  const results = chats.filter((chat) => chat.title.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="modal-backdrop search-backdrop" onMouseDown={(e) => e.currentTarget === e.target && onClose()}>
      <div className="modal search-modal" role="dialog" aria-modal="true" aria-label="Search chats">
        <div className="search-field">
          <Search size={16} aria-hidden="true" />
          <input
            autoFocus
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats…"
          />
          <button className="icon-btn search-close" onClick={onClose} aria-label="Close search">
            <X size={16} />
          </button>
        </div>
        <ul className="search-results">
          {results.map((chat) => (
            <li key={chat.id}>
              <button
                className="search-result"
                onClick={() => {
                  onNavigate(chatPath(chat.spaceId, chat.id));
                  onClose();
                }}
              >
                <span className="search-result-title">{chat.title}</span>
                <span className="search-result-space">{spaces.find((space) => space.id === chat.spaceId)?.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
