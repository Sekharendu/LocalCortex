import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useDocuments } from "../state/documents";
import { MAX_QUESTION_CHARS, SUPPORTED_EXTENSIONS, type AnswerModel } from "../types";
import { CheckIcon, ChevronDownIcon, StopIcon, ArrowUpIcon, PlusIcon } from "./Icons";
import { ConfirmDialog } from "./Modal";

/** The + button: picks files and uploads them to the current Space, then opens the Files panel to show them. */
function AddFilesButton() {
  const { documents, uploads, spaceId, enqueue, setPanelOpen } = useDocuments();
  const inputRef = useRef<HTMLInputElement>(null);
  const [duplicates, setDuplicates] = useState<{ all: File[]; dupes: string[] } | null>(null);

  function upload(files: File[]) {
    enqueue(files);
    setPanelOpen(true);
  }

  // Re-uploading makes a second copy (ingest isn't idempotent), so ask first.
  function add(files: File[]) {
    if (files.length === 0) return;
    const taken = new Set([
      ...documents.map((d) => d.source),
      ...uploads.filter((u) => u.spaceId === spaceId && u.status !== "failed").map((u) => u.file.name),
    ]);
    const dupes = files.filter((f) => taken.has(f.name)).map((f) => f.name);
    if (dupes.length > 0) setDuplicates({ all: files, dupes });
    else upload(files);
  }

  const types = SUPPORTED_EXTENSIONS.join(" ");
  return (
    <>
      <button
        type="button"
        className="add-files-btn"
        aria-label="Add files"
        title={`Add files (${types})`}
        onClick={() => inputRef.current?.click()}
      >
        <PlusIcon width={17} height={17} aria-hidden="true" />
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept={SUPPORTED_EXTENSIONS.join(",")}
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {duplicates && (
        <ConfirmDialog
          title="Upload again?"
          confirmLabel="Upload anyway"
          onConfirm={() => {
            upload(duplicates.all);
            setDuplicates(null);
          }}
          onCancel={() => {
            const fresh = duplicates.all.filter((f) => !duplicates.dupes.includes(f.name));
            if (fresh.length > 0) upload(fresh);
            setDuplicates(null);
          }}
        >
          <p>
            <strong>{duplicates.dupes.join(", ")}</strong> {duplicates.dupes.length === 1 ? "is" : "are"} already in this Space.
            Uploading again adds a second copy.
            {duplicates.all.length > duplicates.dupes.length && " Cancel uploads only the new files."}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

interface ModelPickerProps {
  models: AnswerModel[];
  value: string;
  onChange(key: string): void;
}

/** The answer-model button and its menu (opens upwards, above the composer). */
function ModelPicker({ models, value, onChange }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = models.find((m) => m.key === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (models.length === 0) return null;
  return (
    <div className="model-picker" ref={rootRef}>
      <button
        type="button"
        className="model-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Answer model"
        onClick={() => setOpen((o) => !o)}
      >
        {current?.label ?? value}
        <ChevronDownIcon width={14} height={14} />
      </button>
      {open && (
        <div className="menu model-menu" role="menu">
          {models.map((m) => (
            <button
              key={m.key}
              type="button"
              role="menuitemradio"
              aria-checked={m.key === value}
              className="menu-item"
              disabled={m.disabled}
              onClick={() => {
                onChange(m.key);
                setOpen(false);
              }}
            >
              <span className="menu-text">
                <span className="menu-label">{m.label}</span>
                <span className="menu-desc">{m.description}</span>
              </span>
              {m.key === value && <CheckIcon width={15} height={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const MAX_HEIGHT = 200;

interface ComposerProps {
  onSend(content: string): void;
  onStreamAction?(): void;
  streamPhase?: "receiving" | "revealing" | "finishing";
  /** Why sending is unavailable right now, shown as the placeholder. */
  disabledReason?: string | null;
  /** Changing this refocuses the input (e.g. when switching chats). */
  focusKey?: string;
  /** The answer model picker; hidden when no models are given. */
  models?: AnswerModel[];
  model?: string;
  onModelChange?(key: string): void;
}

export function Composer({ onSend, onStreamAction, streamPhase, disabledReason = null, focusKey, models = [], model, onModelChange }: ComposerProps) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const tooLong = value.trim().length > MAX_QUESTION_CHARS;
  const canSend = value.trim().length > 0 && !tooLong && !streamPhase && !disabledReason;

  // Grow with the text up to MAX_HEIGHT, then scroll inside.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    // Skip on touch screens, where focusing pops the keyboard over the chat.
    if (window.matchMedia("(pointer: fine)").matches) ref.current?.focus();
  }, [focusKey]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // isComposing: Enter confirming an IME candidate must not send.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={disabledReason ?? "Ask localcortex anything about your documents..."}
        aria-label="Message"
        aria-invalid={tooLong || undefined}
        aria-describedby={tooLong ? "composer-too-long" : undefined}
      />
      <div className="composer-actions">
        <div className="composer-tools">
          <AddFilesButton />
          {model && onModelChange && <ModelPicker models={models} value={model} onChange={onModelChange} />}
        </div>
        {tooLong && (
          <span id="composer-too-long" className="composer-too-long" role="status">
            {value.trim().length.toLocaleString("en-US")} of {MAX_QUESTION_CHARS.toLocaleString("en-US")} characters. Shorten it to send.
          </span>
        )}
        {!streamPhase && !disabledReason && !tooLong && (
          <span className="composer-hint" aria-hidden="true">
            ↵ send · ⇧↵ new line
          </span>
        )}
        {streamPhase === "receiving" ? (
          <button type="button" className="send-btn" onClick={onStreamAction} aria-label="Stop answering" title="Stop">
            <StopIcon />
          </button>
        ) : (
          <button type="submit" className="send-btn" disabled={!canSend} aria-label="Send" title="Send (Enter)">
            <ArrowUpIcon width={16} height={16} aria-hidden="true"/>
          </button>
        )}
      </div>
    </form>
  );
}
