import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import * as api from "../api";
import { getHealth } from "../api";
import { DEFAULT_VIEW, sortChats, type ChatListView } from "../lib/groups";
import { chatPath, spacePath } from "../lib/route";
import { besideSidebar } from "../lib/besideSidebar";
import { API_BACK_EVENT, useChat } from "../state/chat";
import { useDocuments } from "../state/documents";
import type { ConversationSummary, Health, Space } from "../types";
import {
  CheckIcon,
  CloseIcon,
  FilterIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  SpaceIcon,
} from "./Icons";
// import { Folder, FolderOpen, Library, RotateCw, Search, PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import { Library, RotateCw, Search, PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import { AccountMenu } from "./AccountMenu";
import { SidebarResizer } from "./SidebarResizer";
import { Menu, MenuHeading } from "./Menu";
import { ConfirmDialog, NameDialog } from "./Modal";

const HEALTH_POLL_MS = 30_000;
const HEALTH_POLL_DOWN_MS = 5_000;



function useHealth() {
  const [health, setHealth] = useState<Health | "unreachable" | null>(null);
  const [checking, setChecking] = useState(false);
  const alive = useRef(true);
  const wasDown = useRef(false);
  const check = useCallback(async () => {
    setChecking(true);
    try {
      const h = await getHealth();
      if (!alive.current) return;
      setHealth(h);
      if (wasDown.current) window.dispatchEvent(new Event(API_BACK_EVENT));
      wasDown.current = false;
    } catch {
      if (!alive.current) return;
      setHealth("unreachable");
      wasDown.current = true;
    } finally {
      if (alive.current) setChecking(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void check();
    return () => {
      alive.current = false;
    };
  }, [check]);
  const pollMs = health === "unreachable" ? HEALTH_POLL_DOWN_MS : HEALTH_POLL_MS;
  useEffect(() => {
    const t = setInterval(() => void check(), pollMs);
    return () => clearInterval(t);
  }, [check, pollMs]);
  return { health, checking, check };
}

const SERVICES = [
  { key: "ollama", name: "Ollama", role: "Models" },
  { key: "qdrant", name: "Qdrant", role: "Search index" },
  { key: "postgres", name: "Postgres", role: "Chats" },
] as const;

// Green: everything up. Yellow: some services down. Red: API unreachable or all three down.
// Clicking opens a list of each service with a "Check again" button. The list is
// position: fixed so the sidebar's overflow: hidden (for its slide) can't clip it.
function HealthStatus({ compact = false }: { compact?: boolean }) {
  const { health, checking, check } = useHealth();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onResize = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  if (health === null) return null;
  const unreachable = health === "unreachable";
  const down = unreachable ? ["API"] : SERVICES.filter((s) => !health[s.key]).map((s) => s.name);
  const noModel = !unreachable && health.ollama && !health.embeddingModel;
  const ok = down.length === 0 && !noModel;
  const level = ok ? "ok" : unreachable || down.length === 3 ? "error" : "down";
  const label = ok ? "All services running" : down.length ? `${down.join(", ")} unreachable` : "Search model missing";

  function toggle() {
    if (buttonRef.current) setPos(besideSidebar(buttonRef.current, "bottom"));
    setOpen((o) => !o);
  }

  return (
    <div className="health-root" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={compact ? "icon-btn health-btn-compact" : "docs-btn health-btn"}
        aria-label={compact ? `Services: ${label}` : undefined}
        title={compact ? label : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <span className="health-icon" aria-hidden="true">
          <span className={`health-dot ${level}`} />
        </span>
        {!compact && <span className="docs-btn-label">{label}</span>}
      </button>
      {open && (
        <div className="menu health-menu" role="dialog" aria-label="Service status" style={pos}>
          <div className="health-menu-title">Services</div>
          {unreachable ? (
            <p className="health-menu-note">Can't reach the LocalCortex API. Is it running?</p>
          ) : (
            <ul className="health-list">
              {SERVICES.map((s) => (
                <li key={s.key} className="health-row">
                  <span className={`health-dot ${health[s.key] ? "ok" : "error"}`} aria-hidden="true" />
                  <span className="health-name">{s.name}</span>
                  <span className="health-role">{s.role}</span>
                  <span className={health[s.key] ? "health-state" : "health-state is-down"}>
                    {health[s.key] ? "Running" : "Down"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {noModel && (
            <p className="health-menu-note">
              The search model isn't installed, so uploads and answers won't work. Run{" "}
              <code>docker exec local-rag-ollama ollama pull nomic-embed-text</code>
            </p>
          )}
          <div className="menu-sep" role="separator" />
          <button type="button" className="menu-item" onClick={() => void check()} disabled={checking} autoFocus>
            <RotateCw size={15} className={checking ? "spin" : undefined} aria-hidden="true" />
            {checking ? "Checking…" : "Check again"}
          </button>
        </div>
      )}
    </div>
  );
}

export function FilesButton({ compact = false }: { compact?: boolean }) {
  const { spaceId, documents, loaded, uploads, setPanelOpen } = useDocuments();
  const indexing = uploads.some((u) => u.spaceId === spaceId && (u.status === "indexing" || u.status === "queued"));
  if (!spaceId) return null;
  if (compact) {
    const label = indexing ? "Files in this Space (indexing…)" : loaded ? `Files in this Space (${documents.length})` : "Files in this Space";
    return (
      <button className="icon-btn" onClick={() => setPanelOpen(true)} aria-label={label} title={label}>
        {indexing ? <span className="spinner spinner-sm" aria-hidden="true" /> : <Library size={18} strokeWidth={1.75} />}
      </button>
    );
  }
  return (
    // While indexing, the spinner takes the icon's place and the label says so: the
    // label plus a separate "Indexing…" didn't fit the row and wrapped.
    <button className={indexing ? "docs-btn indexing" : "docs-btn"} onClick={() => setPanelOpen(true)} title="Files in this Space">
      {indexing ? (
        <span className="docs-btn-icon" aria-hidden="true">
          <span className="spinner" />
        </span>
      ) : (
        <Library size={16} />
      )}
      <span className="docs-btn-label">{indexing ? "Indexing files…" : "Files in this Space"}</span>
      {!indexing && loaded && <span className="docs-btn-meta">{documents.length}</span>}
    </button>
  );
}

// Per-browser sidebar preferences. Storage can be unavailable (private windows), so
// every read and write is allowed to fail.
const VIEWS_KEY = "localcortex.chatViews";
const COLLAPSED_KEY = "localcortex.collapsedSpaces";

function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // preferences just won't survive a reload
  }
}

/** Follows a link in-app unless the user asked for a new tab. */
function inApp(e: MouseEvent, go: () => void) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  go();
}

interface ChatItemProps {
  chat: ConversationSummary;
  active: boolean;
  streaming: boolean;
  onOpen(): void;
  onRename(title: string): void;
  onDelete(): void;
}

function ChatItem({ chat, active, streaming, onOpen, onRename, onDelete }: ChatItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(chat.title);
  const inputRef = useRef<HTMLInputElement>(null);

  // Enter commits and unmounts the input, which can fire blur too; act only once.
  const settled = useRef(false);

  useEffect(() => {
    if (editing) {
      settled.current = false;
      inputRef.current?.select();
    }
  }, [editing]);

  function finish(saveIt: boolean) {
    if (settled.current) return;
    settled.current = true;
    const title = draft.trim();
    setEditing(false);
    if (saveIt && title && title !== chat.title) onRename(title);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  }

  if (editing) {
    return (
      <li className="chat-item editing">
        <input
          ref={inputRef}
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => finish(true)}
          aria-label="Chat title"
        />
      </li>
    );
  }

  return (
    <li className={active ? "chat-item active" : "chat-item"}>
      <a
        href={chatPath(chat.spaceId, chat.id)}
        onClick={(e) => inApp(e, onOpen)}
        aria-current={active ? "page" : undefined}
        title={chat.title}
      >
        <span className="chat-title">{chat.title}</span>
        {streaming && <span className="chat-live" aria-label="Answering" />}
      </a>
      <div className="chat-actions">
        <button
          className="icon-btn icon-btn-sm"
          aria-label={`Rename "${chat.title}"`}
          title="Rename"
          onClick={() => {
            setDraft(chat.title);
            setEditing(true);
          }}
        >
          <PencilIcon width={15} height={15} />
        </button>
        <button className="icon-btn icon-btn-sm" aria-label={`Delete "${chat.title}"`} title="Delete" onClick={onDelete}>
          <TrashIcon width={15} height={15} />
        </button>
      </div>
    </li>
  );
}

function ViewOption({ selected, label, onSelect }: { selected: boolean; label: string; onSelect(): void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={selected} className="menu-item" onClick={onSelect}>
      <span className="menu-label">{label}</span>
      {selected && <CheckIcon width={15} height={15} />}
    </button>
  );
}

interface SpaceSectionProps {
  space: Space;
  chats: ConversationSummary[];
  active: boolean;
  activeChatId: string | null;
  collapsed: boolean;
  view: ChatListView;
  onToggle(): void;
  onView(view: ChatListView): void;
  onNavigate(path: string): void;
  onRename(): void;
  onDelete(): void;
  onDeleteChat(chat: ConversationSummary): void;
}

function SpaceSection(props: SpaceSectionProps) {
  const { space, chats, active, activeChatId, collapsed, view, onToggle, onView, onNavigate } = props;
  const { stream, rename } = useChat();
  const sorted = useMemo(() => sortChats(chats, view.sort), [chats, view.sort]);

  return (
    <section className={active ? "space active" : "space"}>
      <div className="space-head">
        {/* Folder and name are one toggle: open folder = chats shown. (A new chat in
            this Space is the + button.) */}
        <button className="space-toggle" onClick={onToggle} aria-expanded={!collapsed} title={collapsed ? `Show chats in ${space.name}` : `Hide chats in ${space.name}`}>
          {/* collapsed ? <Folder size={16} aria-hidden="true" /> : <FolderOpen size={16} aria-hidden="true" /> */}
          <SpaceIcon size={16} filled={collapsed} />
          <span className="space-name">{space.name}</span>
        </button>
        <div className="space-actions">
          <Menu label="Sort chats" icon={<FilterIcon width={15} height={15} />}>
            {(close) => (
              <>
                <MenuHeading>Sort by</MenuHeading>
                <ViewOption selected={view.sort === "updated"} label="Recent activity" onSelect={() => (onView({ ...view, sort: "updated" }), close())} />
                <ViewOption selected={view.sort === "created"} label="Date created" onSelect={() => (onView({ ...view, sort: "created" }), close())} />
              </>
            )}
          </Menu>
          <Menu label={`${space.name} options`} icon={<MoreIcon width={15} height={15} />}>
            {(close) => (
              <>
                <button type="button" role="menuitem" className="menu-item" onClick={() => (close(), props.onRename())}>
                  <PencilIcon width={15} height={15} /> <span className="menu-label">Rename Space</span>
                </button>
                <button type="button" role="menuitem" className="menu-item danger" onClick={() => (close(), props.onDelete())}>
                  <TrashIcon width={15} height={15} /> <span className="menu-label">Delete Space</span>
                </button>
              </>
            )}
          </Menu>
          <button className="icon-btn icon-btn-sm" aria-label={`New chat in ${space.name}`} title="New chat" onClick={() => onNavigate(spacePath(space.id))}>
            <PlusIcon width={15} height={15} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-chats">
          {chats.length === 0 && <p className="list-empty">No chats yet.</p>}
          {sorted.length > 0 && (
            <ul>
              {sorted.map((c) => (
                <ChatItem
                  key={c.id}
                  chat={c}
                  active={c.id === activeChatId}
                  streaming={stream?.conversationId === c.id}
                  onOpen={() => onNavigate(chatPath(space.id, c.id))}
                  onRename={(title) => void rename(c.id, title)}
                  onDelete={() => props.onDeleteChat(c)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
 
interface SidebarProps {
  activeSpaceId: string | null;
  activeChatId: string | null;
  open: boolean;
  onClose(): void;
  sidebarOpen: boolean;
  onToggleOpen(): void;
  onNavigate(path: string, opts?: { replace?: boolean }): void;
  onNewSpace(): void;
  setDisplaySearchBox(): void;
}

type SpaceDelete = { space: Space; chats: number; documents: number };

export function Sidebar({ activeSpaceId, activeChatId, open, onClose, sidebarOpen, onToggleOpen, onNavigate, onNewSpace, setDisplaySearchBox }: SidebarProps) {
  useEffect(()=>{
    const onKey = (e:globalThis.KeyboardEvent)=>{
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()=="k") {
        e.preventDefault();
        setDisplaySearchBox();
      }
    }
    window.addEventListener("keydown",onKey);
    return ()=>{
      window.removeEventListener("keydown", onKey);
    }
  },[])
  const { spaces, chats, remove, renameSpace, removeSpace, setNotice } = useChat();
  const [views, setViews] = useState<Record<string, ChatListView>>(() => load(VIEWS_KEY, {}));
  const [collapsed, setCollapsed] = useState<string[]>(() => load(COLLAPSED_KEY, []));
  const [pendingDelete, setPendingDelete] = useState<ConversationSummary | null>(null);
  const [renaming, setRenaming] = useState<Space | null>(null);
  const [deletingSpace, setDeletingSpace] = useState<SpaceDelete | null>(null);
  const [spaceDeleteBusy, setSpaceDeleteBusy] = useState(false);

  const chatsBySpace = useMemo(() => {
    const by = new Map<string, ConversationSummary[]>();
    for (const c of chats) by.set(c.spaceId, [...(by.get(c.spaceId) ?? []), c]);
    return by;
  }, [chats]);

  function setView(spaceId: string, view: ChatListView) {
    const next = { ...views, [spaceId]: view };
    setViews(next);
    save(VIEWS_KEY, next);
  }

  function toggle(spaceId: string) {
    const next = collapsed.includes(spaceId) ? collapsed.filter((id) => id !== spaceId) : [...collapsed, spaceId];
    setCollapsed(next);
    save(COLLAPSED_KEY, next);
  }

  async function confirmDeleteChat() {
    if (!pendingDelete) return;
    const { id, spaceId } = pendingDelete;
    setPendingDelete(null);
    await remove(id);
    if (id === activeChatId) onNavigate(spacePath(spaceId));
  }

  // Ask with fresh counts: the list's counts can be behind uploads made since.
  async function askDeleteSpace(space: Space) {
    try {
      const fresh = await api.getSpace(space.id);
      setDeletingSpace({ space, chats: fresh.chatCount, documents: fresh.documentCount });
    } catch {
      setDeletingSpace({ space, chats: chatsBySpace.get(space.id)?.length ?? space.chatCount, documents: space.documentCount });
    }
  }

  async function confirmDeleteSpace() {
    if (!deletingSpace || spaceDeleteBusy) return;
    const { space } = deletingSpace;
    setSpaceDeleteBusy(true);
    const error = await removeSpace(space.id);
    setSpaceDeleteBusy(false);
    setDeletingSpace(null);
    if (error) {
      setNotice(`Couldn't delete ${space.name}: ${error}`);
      return;
    }
    if (space.id === activeSpaceId) onNavigate("/", { replace: true });
  }

  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  // The rail's new-chat button targets the Space you're in, else the first one.
  const railSpace = spaces.find((s) => s.id === activeSpaceId) ?? spaces[0];
  const railSpaceId = railSpace?.id;
  const railSpaceName = railSpace?.name ?? "";
  if (!sidebarOpen && !open) {
    return (
      <aside className="sidebar rail" aria-label="Spaces and chats">
        <a className="rail-brand" href="/" onClick={(e) => inApp(e, () => onNavigate("/"))} aria-label="LocalCortex home" title="LocalCortex">
          <span className="brand-mark" aria-hidden="true" />
        </a>
        <button className="icon-btn" onClick={onToggleOpen} aria-label="Expand sidebar" title="Expand sidebar">
          <PanelLeftOpen size={18} strokeWidth={1.75} />
        </button>
        {railSpaceId && (
          <button className="icon-btn" onClick={() => onNavigate(spacePath(railSpaceId))} aria-label={`New chat in ${railSpaceName}`} title={`New chat in ${railSpaceName}`}>
            <SquarePen size={18} strokeWidth={1.75} />
          </button>
        )}
        <button className="icon-btn" onClick={setDisplaySearchBox} aria-label="Search chats" title="Search chats (Ctrl+K)">
          <Search size={18} strokeWidth={1.75} />
        </button>
        <div className="rail-foot">
          <HealthStatus compact />
          <FilesButton compact />
          <AccountMenu compact />
        </div>
      </aside>
    );
  }
  return (
    <>
      <aside className={open ? "sidebar open" : "sidebar"} aria-label="Spaces and chats">
        <div className="sidebar-head">
          <a className="brand" href="/" onClick={(e) => inApp(e, () => onNavigate("/"))}>
            <span className="brand-mark" aria-hidden="true" />
            LocalCortex
          </a>
          <div className="sidebar-head-actions">
            <button className="icon-btn" aria-label="Search chats" title="Search chats (Ctrl+K)" onClick={setDisplaySearchBox}>
              <Search size={18} strokeWidth={1.75} />
            </button>
            <button className="icon-btn sidebar-desktop" onClick={onToggleOpen} aria-label="Collapse sidebar" title="Collapse sidebar">
              <PanelLeftClose size={18} strokeWidth={1.75} />
            </button>
            <button className="icon-btn drawer-close" onClick={onClose} aria-label="Close sidebar">
              <CloseIcon />
            </button>
          </div>
        </div>

        <button className="new-chat" onClick={onNewSpace}>
          <PlusIcon width={16} height={16} />
          New Space
        </button>

        <nav className="chat-list">
          {spaces.map((s) => (
            <SpaceSection
              key={s.id}
              space={s}
              chats={chatsBySpace.get(s.id) ?? []}
              active={s.id === activeSpaceId}
              activeChatId={activeChatId}
              collapsed={collapsed.includes(s.id)}
              view={{ sort: views[s.id]?.sort ?? DEFAULT_VIEW.sort }}
              onToggle={() => toggle(s.id)}
              onView={(v) => setView(s.id, v)}
              onNavigate={onNavigate}
              onRename={() => setRenaming(s)}
              onDelete={() => void askDeleteSpace(s)}
              onDeleteChat={setPendingDelete}
            />
          ))}
        </nav>

        <div className="sidebar-foot">
          <HealthStatus />
          <FilesButton />
          <AccountMenu />
        </div>
        <SidebarResizer />
      </aside>

      {pendingDelete && (
        <ConfirmDialog
          title="Delete chat?"
          confirmLabel="Delete"
          danger
          onConfirm={() => void confirmDeleteChat()}
          onCancel={() => setPendingDelete(null)}
        >
          <p>
            <strong>{pendingDelete.title}</strong> and all its messages will be deleted. This can't be undone.
          </p>
        </ConfirmDialog>
      )}

      {renaming && (
        <NameDialog
          title="Rename Space"
          label="Name"
          initial={renaming.name}
          confirmLabel="Rename"
          onSubmit={async (name) => {
            if (name !== renaming.name) await renameSpace(renaming.id, name);
            setRenaming(null);
            return null;
          }}
          onCancel={() => setRenaming(null)}
        />
      )}

      {deletingSpace && (
        <ConfirmDialog
          title="Delete Space?"
          confirmLabel={spaceDeleteBusy ? "Deleting…" : "Delete Space"}
          danger
          onConfirm={() => void confirmDeleteSpace()}
          onCancel={() => !spaceDeleteBusy && setDeletingSpace(null)}
        >
          <p>
            <strong>{deletingSpace.space.name}</strong> will be deleted with its{" "}
            {plural(deletingSpace.chats, "chat")} and {plural(deletingSpace.documents, "file")}. The files are removed from
            search too. This can't be undone.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
