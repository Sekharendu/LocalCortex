import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChat } from "../state/chat";
import { useDocuments } from "../state/documents";
import { limitReason, useUsage } from "../state/usage";
import { chatModel } from "../lib/chatModel";
import { pickerState, switchReason } from "../lib/modelSwitch";
import { Composer } from "./Composer";
import { ArrowDownIcon } from "./Icons";
import { ErrorLine, LiveAnswer, MessageView } from "./Message";
import { SwitchNotice } from "./SwitchNotice";
import { UsageMeter } from "./UsageMeter";

const BUSY_ELSEWHERE = "Answering in another chat…";
// Within this many pixels of the bottom counts as "reading the latest".
const STICK_THRESHOLD = 80;

export function EmptyState({ spaceName, onSend }: { spaceName: string; onSend(content: string, model: string): void }) {
  const { stream, models, model, setModel } = useChat();
  const docs = useDocuments();
  const { usage } = useUsage();
  const spaceUploads = docs.uploads.filter((u) => u.spaceId === docs.spaceId && (u.status === "queued" || u.status === "indexing"));
  const picker = pickerState(models, model, switchReason(usage));
  const noDocuments = docs.loaded && docs.documents.length === 0 && spaceUploads.length === 0;
  return (
    <div className="empty">
      <div className="empty-inner new-chat-intro">
        <p className="new-chat-greeting">{spaceName}</p>
        <h1>Explore your <span>documents</span></h1>
        <SwitchNotice model={model} />
        <Composer
          onSend={(content) => onSend(content, model)}
          disabledReason={stream ? BUSY_ELSEWHERE : limitReason(usage)}
          focusKey={`new-${spaceName}`}
          models={picker.models}
          model={picker.model}
          onModelChange={setModel}
        />
        {noDocuments ? (
          <p className="empty-sub">This Space has no files yet, so answers have nothing to draw on. Add some with + to get started.</p>
        ) : (
          <div className="composer-foot">
            <p className="empty-sub">Answers use your documents. Questions, selected passages and relevant chat history are sent to Cloudflare.</p>
            <UsageMeter />
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatView({ id, onNewChat }: { id: string; onNewChat(): void }) {
  const { conversations, loadState, loadError, stream, failures, send, retry, actOnStream, open, models, model: lastPicked, setModel } = useChat();
  const { usage } = useUsage();
  const conversation = conversations[id];
  const live = stream?.conversationId === id ? stream : null;

  // A chat keeps the model it was last asked with until the user picks another. `model` is always
  // the user's own pick and is what gets sent: the proxy decides when Granite answers instead, so
  // Gemma is used again as soon as the limit allows. Only the picker shows the switch.
  const [picked, setPicked] = useState<string | null>(null);
  const lastAnswerModel = conversation?.messages.findLast((m) => m.role === "assistant" && m.model)?.model ?? null;
  const known = (key: string | null) => (key && (models.length === 0 || models.some((m) => m.key === key)) ? key : null);
  const model = known(picked) ?? known(chatModel(id)) ?? known(lastAnswerModel) ?? lastPicked;
  const picker = pickerState(models, model, switchReason(usage));
  const pickModel = (key: string) => {
    setPicked(key);
    setModel(key);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Opening a chat starts at the latest message.
  useLayoutEffect(() => {
    stick.current = true;
    setAtBottom(true);
    scrollToBottom();
  }, [id, conversation !== undefined, scrollToBottom]);

  // Follow new content only while the reader is at the bottom, so scrolling up to
  // reread isn't yanked away by incoming tokens.
  useLayoutEffect(() => {
    if (stick.current) scrollToBottom();
  }, [conversation?.messages.length, live?.text, live?.firstTokenAt, failures[id], scrollToBottom]);

  // Sending always jumps to the bottom.
  useEffect(() => {
    if (live) {
      stick.current = true;
      scrollToBottom();
    }
  }, [live?.startedAt, scrollToBottom]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
    stick.current = bottom;
    setAtBottom(bottom);
  }

  if (!conversation) {
    const state = loadState[id];
    if (state === "notfound") {
      return (
        <div className="empty">
          <div className="empty-inner">
            <h1>Chat not found</h1>
            <p className="empty-sub">It may have been deleted.</p>
            <button className="btn btn-primary" onClick={onNewChat}>
              New chat
            </button>
          </div>
        </div>
      );
    }
    if (state === "error") {
      return (
        <div className="empty">
          <div className="empty-inner">
            <ErrorLine text={loadError[id] ?? "Couldn't load this chat."} onRetry={() => void open(id)} />
          </div>
        </div>
      );
    }
    return <div className="empty" aria-busy="true" />;
  }

  const messages = conversation.messages;
  const last = messages.at(-1);
  const failure = failures[id];

  return (
    <>
      <div className="thread" ref={scrollRef} onScroll={onScroll}>
        <div className="thread-inner">
          {messages.map((m, i) => (
            <MessageView
              key={m.id}
              message={m}
              onRetry={!live && !failure && m === last && m.status === "error" ? () => retry(id, model) : undefined}
              prevMessage={i>=1?messages[i-1]:undefined}
            />
          ))}
          {live && <LiveAnswer stream={live} />}
          {failure && !live && (
            <div className="turn turn-assistant">
              <ErrorLine text={failure} onRetry={() => retry(id, model)} />
            </div>
          )}
        </div>
      </div>
      <div className="composer-dock">
        {!atBottom && (
          <button className="jump-btn" onClick={() => scrollToBottom(true)} aria-label="Scroll to latest">
            <ArrowDownIcon width={16} height={16} />
          </button>
        )}
        <SwitchNotice model={model} />
        <Composer
          onSend={(content) => void send(id, content, model)}
          onStreamAction={actOnStream}
          streamPhase={live?.phase}
          disabledReason={stream && !live ? BUSY_ELSEWHERE : live ? null : limitReason(usage)}
          focusKey={id}
          models={picker.models}
          model={picker.model}
          onModelChange={pickModel}
        />
        <div className="composer-foot">
          <p className="disclaimer">Cloudflare receives questions, selected passages and relevant chat history. Answers can still be wrong.</p>
          <UsageMeter />
        </div>
      </div>
    </>
  );
}
