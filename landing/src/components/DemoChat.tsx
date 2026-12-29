import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { demoFiles, demoMeta, demoTurns, type DemoTurn } from "../data/demo";
import { reducedMotion } from "../lib/glyphs";
import { useReveal } from "../lib/useReveal";
import { scrollToId } from "../lib/scroll";

// A replica of the app's chat screen (web/src: Sidebar, Message, Composer, styles.css)
// playing answers recorded from the real app. Class names mirror the app's with an `ad-`
// prefix, so they can't collide with the landing page's own `.chip`, `.brand`, `.sheet`.

/** The app's thinking labels (web/src/lib/steps.ts), in the order the server sends them. */
const STEP_LABEL = {
  rewrite: "Ears up, decoding you…",
  search: "Prowling your documents…",
  rerank: "Sniffing out the best…",
  context: "Piling up the finds…",
  generate: "Purring out an answer…",
} as const;
type Step = keyof typeof STEP_LABEL;

/** Time per thinking step, compressed: the real answer time is shown under each answer. */
const STEP_MS = 520;
/** Typing the picked question into the composer, per character. */
const TYPE_MS = 18;
/** The question measured in the app used 3% of a day's free allowance. */
const USAGE_PER_ANSWER = 3;

type Phase = "typing" | "thinking" | "answering" | "done";

/** The steps the server reports: a follow-up is rewritten first; a question stopped at the relevance gate skips rerank and context. */
function stepsFor(turn: DemoTurn): Step[] {
  const steps: Step[] = turn.after ? ["rewrite", "search"] : ["search"];
  if (turn.passages > 0) steps.push("rerank", "context");
  steps.push("generate");
  return steps;
}

const EMPTY_CHIPS = 3;

/** Questions that can be asked now: not asked yet, and a follow-up only once its first question is answered. Hidden ones are typed-only. */
export function offered(turns: DemoTurn[], asked: string[], busy: boolean) {
  const answered = busy ? asked.slice(0, -1) : asked;
  return turns.filter((t) => !asked.includes(t.id) && (!t.after || answered.includes(t.after)));
}

/** web/src/lib/format.ts formatDuration: "16s", "1m 05s". */
/** The line under an answer about what was sent; none when every file went whole. */
function sentNote(turn: DemoTurn): string | null {
  if (turn.passages === 0) return "0 passages sent. Nothing in these files matched, so the model was only told to say so.";
  if (!turn.sentWhole) {
    return `${turn.passages} passage${turn.passages === 1 ? "" : "s"} of these files sent to write this. The rest stayed on this computer.`;
  }
  if (turn.sources.length >= demoFiles.length) return null;
  return turn.sources.length === 1
    ? "Only this file was sent; the others stayed on this computer."
    : "Only these files were sent; the others stayed on this computer.";
}

function formatSeconds(s: number) {
  const total = Math.max(1, Math.round(s));
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, "0")}s`;
}

const byId = new Map(demoTurns.map((t) => [t.id, t]));
const SPACE = demoMeta.space;

interface Chat {
  id: number;
  asked: string[];
}

const STOP = new Set("a an and are at can do does for get how i in is it me my of on our per s the to us we what when where which who why will with you".split(" "));

/** The words that carry the meaning: "Can I work from home?" -> ["work","from","home"]. */
function keywords(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

/**
 * A typed question that is one of the recorded ones: it holds at least 80% of that
 * question's keywords, in any order, and not many more ("capital of France" plays the
 * France answer). Anything else gets no answer: the demo never makes one up.
 */
export function matchQuestion(text: string, turns: DemoTurn[]): DemoTurn | null {
  const typed = new Set(keywords(text));
  if (typed.size === 0) return null;
  for (const t of turns) {
    const want = keywords(t.question);
    const hits = want.filter((w) => typed.has(w)).length;
    if (want.length > 0 && hits / want.length >= 0.8 && typed.size <= want.length + 2) return t;
  }
  return null;
}

/** The files panel starts open, except on phones, where it would cover the whole chat. */
const notPhone = () => typeof window === "undefined" || window.matchMedia("(min-width: 769px)").matches;

export function DemoChat() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("done");
  const [step, setStep] = useState(0);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<ReactNode>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [filesOpen, setFilesOpen] = useState(notPhone);
  const nextId = useRef(1);
  const thread = useRef<HTMLDivElement>(null);

  const active = chats.find((c) => c.id === activeId) ?? null;
  const asked = active?.asked ?? [];
  const busy = phase !== "done";
  const open = offered(demoTurns, asked, busy);
  const chips = open.filter((t) => !t.hidden);
  const first = asked.length ? byId.get(asked[0])! : null;
  const live = asked.length ? byId.get(asked[asked.length - 1])! : null;
  const answeredCount = chats
    .flatMap((c) => c.asked.map((id, i) => ({ id, live: busy && c.id === activeId && i === c.asked.length - 1 })))
    .filter((a) => !a.live && byId.get(a.id)!.passages > 0).length;
  const usage = Math.min(100, answeredCount * USAGE_PER_ANSWER);
  const cited = new Set(asked.filter((_, i) => !(busy && i === asked.length - 1)).flatMap((id) => byId.get(id)!.sources.map((s) => s.source)));

  /** Add the question to the open chat, or start a chat with it (the app creates a chat on its first message). */
  const send = (id: string) => {
    const target = activeId ?? nextId.current++;
    setChats((cs) => {
      const chat = cs.find((c) => c.id === target) ?? { id: target, asked: [] };
      return [{ ...chat, asked: [...chat.asked, id] }, ...cs.filter((c) => c.id !== target)];
    });
    setActiveId(target);
    setStep(0);
    setPhase(reducedMotion() ? "answering" : "thinking");
  };

  const ask = (id: string) => {
    if (busy) return;
    setNotice(null);
    if (reducedMotion()) return send(id);
    setPending(id);
    setTyped("");
    setPhase("typing");
  };

  const submitDraft = () => {
    if (busy || !draft.trim()) return;
    const match = matchQuestion(draft, open);
    if (match) {
      setDraft("");
      setNotice(null);
      send(match.id);
      return;
    }
    setNotice(
      <>
        This demo only plays answers recorded from the real app, so it won't make one up for that. Pick a question below, or{" "}
        <button type="button" className="ad-notice-link" onClick={() => scrollToId("close")}>
          run LocalCortex
        </button>{" "}
        to ask about your own files.
      </>,
    );
  };

  const newChat = () => {
    if (busy) return;
    setActiveId(null);
    setDraft("");
    setNotice(null);
    setDrawer(false);
  };

  const openChat = (id: number) => {
    if (busy) return;
    setActiveId(id);
    setNotice(null);
    setDrawer(false);
  };

  const needsApp = (what: string) =>
    setNotice(
      <>
        {what} needs LocalCortex running on your computer; the demo keeps its sample files.{" "}
        <button type="button" className="ad-notice-link" onClick={() => scrollToId("close")}>
          Run it
        </button>
      </>,
    );

  // Type the picked question into the composer, then send it.
  useEffect(() => {
    if (phase !== "typing" || !pending) return;
    const text = byId.get(pending)!.question;
    if (typed.length < text.length) {
      const t = setTimeout(() => setTyped(text.slice(0, typed.length + 1)), TYPE_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      setPending(null);
      setTyped("");
      send(pending);
    }, 260);
    return () => clearTimeout(t);
    // send reads activeId, which can't change while typing (switching is disabled while busy)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, pending, typed]);

  // Walk the thinking steps; the answer starts streaming after the last one.
  useEffect(() => {
    if (phase !== "thinking" || !live) return;
    const last = stepsFor(live).length - 1;
    const t = setTimeout(() => (step < last ? setStep(step + 1) : setPhase("answering")), STEP_MS);
    return () => clearTimeout(t);
  }, [phase, step, live]);

  // Keep the newest words in view while the thread grows (scrolls the thread only, never the page).
  const hasThread = asked.length > 0;
  useEffect(() => {
    const el = thread.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight });
    const inner = el.firstElementChild;
    const observer = new ResizeObserver(() => el.scrollTo({ top: el.scrollHeight }));
    if (inner) observer.observe(inner);
    return () => observer.disconnect();
  }, [hasThread, activeId]);

  const title = first?.question ?? null;
  const empty = asked.length === 0;
  const rail = !sidebarOpen && !drawer;

  // A new chat offers only the first few questions, so its screen fits without a scrollbar; the rest appear once one is asked.
  const shown = empty ? chips.slice(0, EMPTY_CHIPS) : chips;
  const suggestions = (
    <div className="ad-suggest" role="group" aria-label="Questions you can ask">
      {shown.map((t) => (
        <button key={t.id} type="button" className="ad-suggest-chip" disabled={busy} onClick={() => ask(t.id)}>
          {t.after ? <span className="ad-suggest-tag">follow-up</span> : null}
          {t.question}
        </button>
      ))}
      {chips.length === 0 && !busy ? (
        <button type="button" className="ad-suggest-chip" onClick={newChat}>
          <PlusIcon size={14} />
          Start a new chat
        </button>
      ) : null}
    </div>
  );

  const foot = (sub: ReactNode) => (
    <div className="ad-composer-foot">
      {sub}
      <UsagePill share={usage} />
    </div>
  );

  const composer = (
    <Composer
      value={phase === "typing" ? typed : draft}
      typing={phase === "typing"}
      streaming={phase === "thinking" || phase === "answering"}
      onChange={setDraft}
      onSubmit={submitDraft}
      onAddFiles={() => needsApp("Adding your own files")}
    />
  );

  const filesButton = (compact: boolean) => (
    <button
      type="button"
      className={`ad-docs-btn${compact ? " compact" : ""}${filesOpen ? " on" : ""}`}
      onClick={() => {
        setFilesOpen((o) => !o);
        setDrawer(false);
      }}
      aria-pressed={filesOpen}
      aria-label={compact ? "Files in this Space" : undefined}
      title="Files in this Space"
    >
      <span className="ad-docs-icon"><LibraryIcon /></span>
      {compact ? null : (
        <>
          <span className="ad-docs-label">Files in this Space</span>
          <span className="ad-docs-meta">1</span>
        </>
      )}
    </button>
  );

  return (
    <div className={["app-demo", rail && "collapsed", filesOpen && "with-files"].filter(Boolean).join(" ")}>
      {rail ? (
        <aside className="ad-sidebar ad-rail" aria-label="Sidebar (demo)">
          <span className="ad-rail-brand"><BrandMark /></span>
          <button type="button" className="ad-icon-btn" onClick={() => setSidebarOpen(true)} aria-label="Expand sidebar" title="Expand sidebar">
            <PanelOpenIcon />
          </button>
          <button type="button" className="ad-icon-btn" onClick={newChat} disabled={busy} aria-label="New chat" title="New chat">
            <PenIcon />
          </button>
          <span className="ad-icon-btn" aria-hidden="true"><SearchIcon /></span>
          <div className="ad-rail-foot">
            <span className="ad-rail-health" title="All services running"><span className="ad-health-dot" /></span>
            {filesButton(true)}
            <span className="ad-avatar" title="Sample user">S</span>
          </div>
        </aside>
      ) : (
        <aside className={`ad-sidebar${drawer ? " open" : ""}`} aria-label="Sidebar (demo)">
          <div className="ad-sidebar-head">
            <span className="ad-brand">
              <BrandMark />
              LocalCortex
            </span>
            <span className="ad-row">
              <span className="ad-icon-btn" aria-hidden="true"><SearchIcon /></span>
              <button type="button" className="ad-icon-btn ad-collapse" onClick={() => setSidebarOpen(false)} aria-label="Collapse sidebar" title="Collapse sidebar">
                <PanelCloseIcon />
              </button>
              <button type="button" className="ad-icon-btn ad-drawer-close" onClick={() => setDrawer(false)} aria-label="Close sidebar">
                <CloseIcon />
              </button>
            </span>
          </div>
          <button type="button" className="ad-new-space" onClick={() => needsApp("Making a new Space")}>
            <PlusIcon />
            New Space
          </button>
          <div className="ad-space">
            <div className="ad-space-head">
              <span className="ad-space-toggle">
                <PlanetIcon />
                <span className="ad-space-name">{SPACE}</span>
              </span>
              <span className="ad-row ad-space-actions">
                <span className="ad-icon-btn sm" aria-hidden="true"><FilterIcon /></span>
                <span className="ad-icon-btn sm" aria-hidden="true"><MoreIcon /></span>
                <button type="button" className="ad-icon-btn sm" onClick={newChat} disabled={busy} aria-label="New chat" title="New chat">
                  <PlusIcon size={15} />
                </button>
              </span>
            </div>
            <div className="ad-space-chats" data-lenis-prevent>
              {chats.length ? (
                chats.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ad-chat-item${c.id === activeId ? " active" : ""}`}
                    onClick={() => openChat(c.id)}
                    disabled={busy && c.id !== activeId}
                    aria-current={c.id === activeId ? "page" : undefined}
                  >
                    <span className="ad-chat-title">{byId.get(c.asked[0])!.question}</span>
                    {busy && c.id === activeId ? <span className="ad-chat-live" /> : null}
                  </button>
                ))
              ) : (
                <p className="ad-list-empty">No chats yet.</p>
              )}
            </div>
          </div>
          <div className="ad-sidebar-foot">
            <div className="ad-docs-btn static">
              <span className="ad-docs-icon"><span className="ad-health-dot" /></span>
              <span className="ad-docs-label">All services running</span>
            </div>
            {filesButton(false)}
            <div className="ad-account">
              <span className="ad-avatar">S</span>
              <span className="ad-account-text">
                <span className="ad-account-name">Sample user</span>
                <span className="ad-account-email">you@example.com</span>
              </span>
              <span className="ad-account-chevron"><ChevronsIcon /></span>
            </div>
          </div>
        </aside>
      )}
      {drawer ? <div className="ad-backdrop" onClick={() => setDrawer(false)} /> : null}

      <section className="ad-main" aria-label="Chat (demo)">
        <div className="ad-topbar">
          <button type="button" className="ad-icon-btn ad-mobile" onClick={() => setDrawer(true)} aria-label="Open sidebar">
            <MenuIcon />
          </button>
          <ol className="ad-breadcrumb">
            {title ? (
              <>
                <li>
                  <button type="button" className="ad-crumb-link" onClick={newChat} disabled={busy} title={`New chat in ${SPACE}`}>
                    {SPACE}
                  </button>
                </li>
                <li className="ad-crumb-sep" aria-hidden="true">/</li>
                <li className="ad-crumb-current">{title}</li>
              </>
            ) : (
              <li className="ad-crumb-current">{SPACE}</li>
            )}
          </ol>
          {demoMeta.placeholder ? <span className="ad-badge">placeholder answers</span> : null}
          <button type="button" className="ad-icon-btn ad-mobile" onClick={newChat} disabled={busy || empty} aria-label="New chat">
            <PenIcon />
          </button>
        </div>

        {notice ? (
          <div className="ad-notice" role="status">
            <span>{notice}</span>
            <button type="button" className="ad-icon-btn sm" onClick={() => setNotice(null)} aria-label="Dismiss">
              <CloseIcon size={15} />
            </button>
          </div>
        ) : null}

        {empty ? (
          <div className="ad-empty">
            <div className="ad-empty-inner">
              <p className="ad-greeting">{SPACE}</p>
              <p className="ad-h1">
                Explore your <span>documents</span>
              </p>
              {composer}
              {foot(<p className="ad-empty-sub">Answers use your documents. Questions, selected passages and relevant chat history are sent to Cloudflare.</p>)}
              {suggestions}
            </div>
          </div>
        ) : (
          <>
            <div ref={thread} className="ad-thread" data-lenis-prevent aria-live="polite">
              <div className="ad-thread-inner" key={activeId ?? 0}>
                {asked.map((id, i) => (
                  <Turn
                    key={id}
                    turn={byId.get(id)!}
                    phase={i === asked.length - 1 ? phase : "done"}
                    step={step}
                    onDone={() => setPhase("done")}
                  />
                ))}
              </div>
            </div>
            <div className="ad-dock">
              {suggestions}
              {composer}
              {foot(<p className="ad-disclaimer">Cloudflare receives questions, selected passages and relevant chat history. Answers can still be wrong.</p>)}
            </div>
          </>
        )}
      </section>

      {filesOpen ? (
        <FilesPanel
          cited={cited}
          onClose={() => setFilesOpen(false)}
          onUpload={() => needsApp("Uploading your own files")}
          onDelete={() => needsApp("Deleting files")}
        />
      ) : null}
    </div>
  );
}

function Turn({ turn, phase, step, onDone }: { turn: DemoTurn; phase: Phase; step: number; onDone: () => void }) {
  const steps = stepsFor(turn);
  return (
    <>
      <div className="ad-turn ad-turn-user">
        <div className="ad-bubble">{turn.question}</div>
      </div>
      <div className="ad-turn">
        {phase === "thinking" ? (
          <ul className="ad-thinking">
            {steps.slice(0, step + 1).map((s, i) => (
              <li key={s} className={i === step ? "current" : undefined}>
                <span className="ad-marker" aria-hidden="true">{i === step ? <span className="ad-thinking-dot" /> : <CheckIcon />}</span>
                <span className="ad-step-text">{STEP_LABEL[s]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Reply turn={turn} live={phase === "answering"} onDone={onDone} />
        )}
      </div>
    </>
  );
}

function Reply({ turn, live, onDone }: { turn: DemoTurn; live: boolean; onDone: () => void }) {
  const shown = useReveal(turn.answer, live, onDone);
  const finished = shown.length === turn.answer.length;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = () => {
    navigator.clipboard?.writeText(turn.answer).then(() => setCopied(true), () => {});
  };
  return (
    <>
      <div className={finished ? undefined : "ad-streaming"}>
        <Answer text={shown} />
      </div>
      {finished ? (
        <>
          <div className="ad-answer-meta">
            <button type="button" className="ad-icon-btn sm" onClick={copy} aria-label={copied ? "Copied" : "Copy answer"} title={copied ? "Copied" : "Copy"}>
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
            {turn.sources.length > 0 ? (
              <ul className="ad-citations" aria-label="Sources">
                {turn.sources.map((s) => (
                  <li key={`${s.source}#${s.page ?? ""}`} className="ad-chip">
                    <FileIcon />
                    {s.page ? `${s.source} · p.${s.page}` : s.source}
                  </li>
                ))}
              </ul>
            ) : null}
            <span className="ad-answer-info">
              {demoMeta.model} · {formatSeconds(turn.seconds)}
            </span>
          </div>
          {sentNote(turn) ? <p className="ad-sent">{sentNote(turn)}</p> : null}
        </>
      ) : null}
    </>
  );
}

const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="ad-markdown">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </div>
  );
});

/** The app's composer. Typed text plays a recorded answer only if it is one of the recorded questions. */
function Composer({
  value,
  typing,
  streaming,
  onChange,
  onSubmit,
  onAddFiles,
}: {
  value: string;
  typing: boolean;
  streaming: boolean;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onAddFiles: () => void;
}) {
  const canSend = !typing && !streaming && value.trim() !== "";
  return (
    <form
      className="ad-composer"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <textarea
        rows={1}
        value={value}
        readOnly={typing || streaming}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder="Ask about the Falcon files…"
        aria-label="Message"
      />
      <span className="ad-composer-actions">
        <button type="button" className="ad-add-files" onClick={onAddFiles} aria-label="Add files" title="Add files">
          <PlusIcon />
        </button>
        <span className="ad-model-btn" aria-hidden="true">
          {demoMeta.model}
          <ChevronDownIcon />
        </span>
        <span className="ad-spacer" />
        <span className="ad-composer-hint">↵ send · ⇧↵ new line</span>
        <button
          type="submit"
          className={`ad-send${streaming ? " stop" : canSend || typing ? "" : " off"}`}
          disabled={!canSend}
          aria-label={streaming ? "Answering" : "Send"}
        >
          {streaming ? <span className="ad-stop-square" /> : <ArrowUpIcon />}
        </button>
      </span>
    </form>
  );
}

/** web/src/components/DocumentsPanel.tsx: the Space's files, as a card on the right. */
function FilesPanel({ cited, onClose, onUpload, onDelete }: { cited: Set<string>; onClose: () => void; onUpload: () => void; onDelete: () => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <aside className="ad-sheet" aria-label="Files (demo)">
      <header className="ad-sheet-head">
        <h3 className="ad-sheet-title">
          <span className="ad-sheet-title-text">Files in {SPACE}</span>
          <span className="ad-count-badge">{demoFiles.length}</span>
        </h3>
        <button type="button" className="ad-icon-btn sm" onClick={onClose} aria-label="Close files" title="Close">
          <CloseIcon size={15} />
        </button>
      </header>
      <div className="ad-sheet-body" data-lenis-prevent>
        <button type="button" className="ad-dropzone" onClick={onUpload}>
          <UploadIcon />
          <span className="ad-dropzone-title">
            Drop files or <span className="ad-dropzone-link">browse</span>
          </span>
          <span className="ad-dropzone-sub">.txt  .md  .pdf  .docx  ·  up to 50 MB</span>
        </button>
        <ul className="ad-doc-list">
          {demoFiles.map((f) => {
            const asking = confirming === f.name;
            const meta = [f.chunks ? `${f.chunks} chunk${f.chunks === 1 ? "" : "s"}` : null, cited.has(f.name) ? "cited in this chat" : "Added today"]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={f.name} className={`ad-doc-row${asking ? " confirm" : ""}`}>
                <span className="ad-doc-icon"><FileTextIcon /></span>
                <div className="ad-doc-text">
                  <span className="ad-doc-name">{f.name}</span>
                  {asking ? (
                    <div className="ad-doc-confirm-bar">
                      <span className="ad-doc-meta">Delete this file?</span>
                      <button type="button" className="ad-doc-btn" onClick={() => setConfirming(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="ad-doc-btn danger"
                        onClick={() => {
                          setConfirming(null);
                          onDelete();
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  ) : (
                    <span className="ad-doc-meta">{meta}</span>
                  )}
                </div>
                {asking ? null : (
                  <div className="ad-doc-actions">
                    <button type="button" className="ad-icon-btn sm" onClick={() => setConfirming(f.name)} aria-label={`Delete ${f.name}`} title="Delete">
                      <TrashIcon />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="ad-sheet-foot">Answers in this Space search every file listed here. Uploads run one at a time.</p>
    </aside>
  );
}

/** web/src/components/UsageMeter.tsx: a ring that fills with the share used, from 12 o'clock. */
function UsagePill({ share }: { share: number }) {
  const size = 14;
  const stroke = 2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const mid = size / 2;
  return (
    <span className="ad-usage-pill">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="rgba(239,241,245,.14)" strokeWidth={stroke} />
        {share > 0 ? (
          <circle
            className="ad-orbit-arc"
            cx={mid}
            cy={mid}
            r={r}
            fill="none"
            stroke="#b4b8ff"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(share / 100) * c} ${c}`}
            transform={`rotate(-90 ${mid} ${mid})`}
          />
        ) : null}
      </svg>
      {share}% used
    </span>
  );
}

/* ----- icons: web/src/components/Icons.tsx and the lucide icons the app uses ----- */

function Icon({ size = 18, sw = 1.75, children }: { size?: number; sw?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </Icon>
);
const PanelCloseIcon = () => (
  <Icon>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18M16 15l-3-3 3-3" />
  </Icon>
);
const PanelOpenIcon = () => (
  <Icon>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18M14 9l3 3-3 3" />
  </Icon>
);
const CloseIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);
const UploadIcon = () => (
  <Icon>
    <path d="M12 16V4M7 9l5-5 5 5" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </Icon>
);
const TrashIcon = () => (
  <Icon size={15}>
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
  </Icon>
);
const FileTextIcon = () => (
  <Icon size={15}>
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8" />
  </Icon>
);
const PlusIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
const FilterIcon = () => (
  <Icon size={15}>
    <path d="M4 6h16M7 12h10M10 18h4" />
  </Icon>
);
const MoreIcon = () => (
  <Icon size={15}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Icon>
);
const LibraryIcon = () => (
  <Icon size={16} sw={2}>
    <path d="m16 6 4 14M12 6v14M8 8v12M4 4v16" />
  </Icon>
);
const ChevronsIcon = () => (
  <Icon size={14}>
    <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
  </Icon>
);
const MenuIcon = () => (
  <Icon>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </Icon>
);
const PenIcon = () => (
  <Icon>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Icon>
);
const CheckIcon = () => (
  <Icon size={14}>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);
const CopyIcon = () => (
  <Icon size={16}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </Icon>
);
const FileIcon = () => (
  <Icon size={13}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2v6h6" />
  </Icon>
);
const ChevronDownIcon = () => (
  <Icon size={14}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);
const ArrowUpIcon = () => (
  <Icon size={18} sw={2.2}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </Icon>
);

/** The shooting-star mark, same drawing as public/favicon.svg. */
const BrandMark = () => (
  <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true">
    <rect width="16" height="16" rx="3.5" fill="#000" />
    <path d="M12.6 4.6 Q8.2 9.4 2.6 13.6 Q7.6 8.8 11.4 3.4 Z" fill="#D2C5A8" opacity="0.85" />
    <circle cx="12" cy="4" r="1.7" fill="#F6F0E2" />
  </svg>
);

// The app's Space icon: planet-20-regular from Fluent UI System Icons
// (MIT licence, (c) Microsoft Corporation), copied from web/src/components/Icons.tsx.
const PLANET_REGULAR = 
  "M10 3.5a6.5 6.5 0 0 0-6.468 7.153c-.5.053-.818.011-1.009-.059a7.6 7.6 0 0 1 .018-1.38c-.827.123-1.327.571-1.484.98a.78.78 0 0 0 .04.68c.122.22.385.47.889.657c.61.226 1.568.198 2.922-.147c1.334-.34 2.973-.966 4.892-1.839c1.941-.882 3.64-1.537 5.055-1.898c1.397-.357 2.605-.452 3.512-.116c.661.245 1.144.626 1.409 1.109c.267.488.284 1.03.1 1.518c-.342.903-1.324 1.57-2.596 1.654a7.503 7.503 0 0 1-13.823 1.856a9 9 0 0 0 1.088-.132a6.5 6.5 0 0 0 11.923-4.19c.5-.052.819-.01 1.009.06a7.6 7.6 0 0 1-.018 1.383c.828-.123 1.326-.573 1.48-.984a.8.8 0 0 0-.04-.684c-.121-.22-.382-.468-.879-.652c-.61-.226-1.565-.198-2.917.147c-1.333.34-2.97.967-4.89 1.84c-1.94.882-3.64 1.536-5.058 1.897c-1.4.357-2.609.452-3.516.116c-.666-.247-1.152-.63-1.418-1.113a1.78 1.78 0 0 1-.098-1.52c.345-.899 1.33-1.56 2.597-1.646a7.503 7.503 0 0 1 13.824-1.858a9 9 0 0 0-1.089.132A6.5 6.5 0 0 0 10 3.5";
const PlanetIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" stroke="currentColor" strokeWidth="0.65" strokeLinejoin="round" aria-hidden="true">
    <path d={PLANET_REGULAR} />
  </svg>
);
