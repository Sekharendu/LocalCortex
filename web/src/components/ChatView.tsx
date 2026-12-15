import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChat } from "../state/chat";
import { useDocuments } from "../state/documents";
import { Composer } from "./Composer";
import { ArrowDownIcon } from "./Icons";
import { ErrorLine, LiveAnswer, MessageView } from "./Message";
import {relativeDate, Elapsed} from "./DocumentsPanel"
import { FileIcon } from "./Icons";

const BUSY_ELSEWHERE = "Answering in another chat…";
// Within this many pixels of the bottom counts as "reading the latest".
const STICK_THRESHOLD = 80;

export function EmptyState({ spaceName, onSend }: { spaceName: string; onSend(content: string, model: string): void }) {
  const { stream, models, model, setModel } = useChat();
  const docs = useDocuments();
  const spaceUploads = docs.uploads.filter((u) => u.spaceId === docs.spaceId && (u.status === "queued" || u.status === "indexing"));
  const noDocuments = docs.loaded && docs.documents.length === 0 && spaceUploads.length === 0;
  return (
    <div className="empty">
      <div className="empty-inner new-chat-intro">
        <p className="new-chat-greeting">{spaceName}</p>
        <h1>Explore your <span>documents</span></h1>
        <Composer
          onSend={(content) => onSend(content, model)}
          disabledReason={stream ? BUSY_ELSEWHERE : null}
          focusKey={`new-${spaceName}`}
          models={models}
          model={model}
          onModelChange={setModel}
        />
        {noDocuments ? (
          <p className="empty-sub">
            This Space has no files yet, so answers have nothing to draw on.{" "}
            <button className="link-btn" onClick={() => docs.setPanelOpen(true)}>
              Add files
            </button>{" "}
            to get started.
          </p>
        ) : (
          <div>
            <section className="space-files">
              <div className="space-files-head">
                <span>Files in this Space · {docs.documents.length}</span>
                <button className="link-btn" onClick={() => docs.setPanelOpen(true)}>Add files</button>
              </div>
              <ul className="space-files-list">
                {spaceUploads.map((m)=>(
                  <li key={m.key}>
                    <FileIcon width={14} height={14} />
                    <span className="name" title={m.file.name}>{m.file.name}</span>
                    <span className="meta indexing">{m.status === "queued" ? "Waiting…" : <>Indexing · {m.startedAt !== undefined && <Elapsed since={m.startedAt} />}</>}</span>
                   </li> 
                ))}
                {docs.documents.slice(0, 5).map((d) => (
                  <li key={d.id}>
                    <FileIcon width={14} height={14} />
                    <span className="name" title={d.source}>{d.source}</span>
                    <span className="meta">{d.chunkCount} chunks · {relativeDate(d.ingestedAt)}</span>
                  </li>
                ))}
                
                {docs.documents.length > 5 && (
                  <li className="more">
                    <button  className="link-btn" onClick={() => docs.setPanelOpen(true)}>
                      +{docs.documents.length - 5} more 
                    </button>
                  </li>
                )}
              </ul>
            </section>
              <p className="empty-sub">
                {models.find((m) => m.key === model)?.local
                  ? "Answers use your documents. Llama 3 runs on this computer: nothing is sent to Cloudflare (it is slower, often a few minutes per answer)."
                  : "Answers use your documents. Questions, selected passages and relevant chat history are sent to Cloudflare."}
              </p>
            </div>
        )
        // (
        //   <p className="empty-sub">
        //     {models.find((m) => m.key === model)?.local
        //       ? "Answers use your documents. Llama 3 runs on this computer: nothing is sent to Cloudflare (it is slower, often a few minutes per answer)."
        //       : "Answers use your documents. Questions, selected passages and relevant chat history are sent to Cloudflare."}
        //   </p>
        // )
        }
      </div>
    </div>
  );
}

export function ChatView({ id, onNewChat }: { id: string; onNewChat(): void }) {
  const { conversations, loadState, loadError, stream, failures, send, retry, actOnStream, open, models, model: lastPicked, setModel } = useChat();
  const conversation = conversations[id];
  const live = stream?.conversationId === id ? stream : null;

  // A chat keeps answering with the model of its last answer until the user picks another.
  const [picked, setPicked] = useState<string | null>(null);
  const lastAnswerModel = conversation?.messages.findLast((m) => m.role === "assistant" && m.model)?.model ?? null;
  const known = (key: string | null) => (key && (models.length === 0 || models.some((m) => m.key === key)) ? key : null);
  const model = known(picked) ?? known(lastAnswerModel) ?? lastPicked;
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
        <Composer
          onSend={(content) => void send(id, content, model)}
          onStreamAction={actOnStream}
          streamPhase={live?.phase}
          disabledReason={stream && !live ? BUSY_ELSEWHERE : null}
          focusKey={id}
          models={models}
          model={model}
          onModelChange={pickModel}
        />
        <p className="disclaimer">
          {models.find((m) => m.key === model)?.local
            ? "Llama 3 runs on this computer: nothing is sent to Cloudflare. Answers can still be wrong."
            : "Cloudflare receives questions, selected passages and relevant chat history. Answers can still be wrong."}
        </p>
      </div>
    </>
  );
}


// Conversation.spaceId,
//   Conversation.title .
//   conversation.spaces.find((s)=>
//   spaceId = s.id).name