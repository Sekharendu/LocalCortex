import { memo, useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { citationLabel, friendlyError, splitErrorFooter } from "../lib/format";
import type { ActiveStream } from "../state/chat";
import type { Citation, Message, stepName } from "../types";
import { AlertIcon, CheckIcon, CopyIcon, FileIcon, RetryIcon } from "./Icons";
import { useChat } from "../state/chat";
import { formatDuration } from "../lib/format";

const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
          // An image is shown as a link, never loaded: a document could make the model write one
          // whose address carries what it read to someone else's server.
          img: ({ src, alt }) =>
            typeof src === "string" && src ? (
              <a href={src} target="_blank" rel="noreferrer">
                {alt || "image"}
              </a>
            ) : (
              <>{alt}</>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <button
      className="icon-btn icon-btn-sm"
      aria-label={copied ? "Copied" : "Copy answer"}
      title={copied ? "Copied" : "Copy"}
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

function ResponseInfo({message, prevMessage}:{message:Message, prevMessage:Message }){
  const time = formatDuration(Date.parse(message.createdAt) - Date.parse(prevMessage.createdAt));
  const { models } = useChat();
  const modelName = models.find((m) => m.key === message.model)?.label;
  return(
    <>
      {message.role ==="assistant" ? (
        <>
        <span className="answer-info">{modelName ?? message.model} · {time}</span>
        </>
      ): null
      }
    </>
  )
}

function Citations({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null;
  return (
    <ul className="citations" aria-label="Sources">
      {citations.map((c) => (
        <li key={`${c.source}#${c.page ?? ""}`} className="chip" title={c.source}>
          <FileIcon width={13} height={13} />
          {citationLabel(c)}
        </li>
      ))}
    </ul>
  );
}

function ErrorLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="error-line" role="alert">
      <AlertIcon width={16} height={16} />
      <span>{friendlyError(text)}</span>
      {onRetry && (
        <button className="link-btn" onClick={onRetry}>
          <RetryIcon width={14} height={14} /> Retry
        </button>
      )}
    </div>
  );
}

interface MessageViewProps {
  message: Message;
  /** Offered on the last turn only. */
  onRetry?: () => void;
  prevMessage: Message | undefined;
}

export const MessageView = memo(function MessageView({ message, onRetry, prevMessage }: MessageViewProps) {
  if (message.role === "user") {
    return (
      <div className="turn turn-user">
        <div className="bubble">{message.content}</div>
      </div>
    );
  }

  // A failure before streaming started is saved with empty content and no citations; one
  // partway through keeps the partial answer. Both carry the reason in failedReason (null on
  // messages saved before migration 003).
  if (message.status === "error" && message.citations === null) {
    return (
      <div className="turn turn-assistant">
        <ErrorLine text={message.failedReason || "Couldn't answer."} onRetry={onRetry} />
      </div>
    );
  }

  return (
    <div className="turn turn-assistant">
      {message.content && <Answer text={message.content} />}
      {message.status === "interrupted" && <p className="muted-note">Stopped</p>}
      {message.status === "error" && <ErrorLine text={message.failedReason ||  "The answer failed partway through."} onRetry={onRetry} />}
      {message.status === null && (
        <div className="answer-meta">
          <CopyButton text={message.content} />
          <Citations citations={message.citations ?? []} />
          {prevMessage && <ResponseInfo message={message} prevMessage={prevMessage}/>}
        </div>
      )}
    </div>
  );
});

function rephraseStep(step: stepName){
  switch(step){
    case "rewrite":
      return "Ears up, decoding you…";
    case "search":
      return "Prowling your documents…";
    case "rerank":
      return "Sniffing out the best…";
    case "context":
      return "Piling up the finds…";
    case "generate":
      return "Purring out an answer…";
  }
}

function Thinking({ since, step }: { since: number; step: ActiveStream["step"] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));

  // One row per step: finished steps get a check, the current one the pulsing
  // dot and the timer. Before the first step arrives, a placeholder is current.
  const labels = step.length > 0 ? step.map(rephraseStep) : ["Waking the cat..."];
  const last = labels.length - 1;

  return (
    <ul className="thinking status-list">
      {labels.map((label, i) => (
        <li key={i} className={i === last ? "status-current" : "status-done"}>
          <span className="status-marker" aria-hidden="true">
            {i === last ? <span className="thinking-dot" /> : <CheckIcon />}
          </span>
          <span className="status-text">{label}</span>
          {i === last && seconds >= 2 && <span className="thinking-time">{seconds}s</span>}
        </li>
      ))}
    </ul>
  );
}

/** The answer currently streaming in. */
export function LiveAnswer({ stream }: { stream: ActiveStream }) {
  const { text, error } = splitErrorFooter(stream.text);
  return (
    <div className="turn turn-assistant" aria-live="polite" aria-busy={!error}>
      {stream.firstTokenAt === null ? (
        <Thinking since={stream.startedAt} step = {stream.step} />
      ) : (
        <div className={error ? undefined : "streaming"}>
          <Answer text={text} />
        </div>
      )}
      {error && <ErrorLine text={error} />}
    </div>
  );
}

export { ErrorLine };
