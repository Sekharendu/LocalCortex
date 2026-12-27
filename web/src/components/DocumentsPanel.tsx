import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useChat } from "../state/chat";
import { useDocuments, type Upload } from "../state/documents";
import { SUPPORTED_EXTENSIONS, type DocumentRecord } from "../types";
import { FileText } from "lucide-react";
import { AlertIcon, CheckIcon, CloseIcon, RetryIcon, TrashIcon, UploadIcon } from "./Icons";
import { ConfirmDialog } from "./Modal";
import { chunkLabel } from "../lib/format";

/** The server stores names in this form, so compare them in it too (macOS spells "é" differently). */
const sameName = (name: string) => name.normalize("NFC");

export function relativeDate(iso: string): string {
  const then = new Date(iso);
  const now = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, { day: "numeric", month: "short", year: then.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular">{Math.max(0, Math.floor((now - since) / 1000))}s</span>;
}

export function UploadRow({ upload }: { upload: Upload }) {
  const { retryUpload, dismissUpload } = useDocuments();
  return (
    <li className={`doc-row upload-${upload.status}`}>
      <span className="doc-icon">
        {upload.status === "done" ? (
          <CheckIcon width={15} height={15} />
        ) : upload.status === "failed" ? (
          <AlertIcon width={15} height={15} />
        ) : (
          <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
        )}
      </span>
      <div className="doc-text">
        <span className="doc-name" title={upload.file.name}>
          {upload.file.name}
        </span>
        <span className="doc-meta">
          {upload.status === "queued" && "Waiting · uploads run one at a time"}
          {upload.status === "indexing" && upload.startedAt !== undefined && (
            <>
              Indexing · <Elapsed since={upload.startedAt} />
            </>
          )}
          {upload.status === "done" &&
            (upload.unreadablePages
              ? `Indexed, but ${upload.unreadablePages.count} of ${upload.unreadablePages.total} pages had no readable text`
              : `Indexed · ${chunkLabel(upload.chunkCount ?? 0)}`)}
          {upload.status === "failed" && upload.error}
        </span>
      </div>
      {(upload.status === "failed" || upload.unreadablePages) && (
        <div className="doc-actions visible">
          {upload.status === "failed" && !upload.error?.startsWith("Unsupported") && (
            <button className="icon-btn icon-btn-sm" onClick={() => retryUpload(upload.key)} aria-label={`Retry ${upload.file.name}`} title="Retry">
              <RetryIcon width={15} height={15} />
            </button>
          )}
          <button className="icon-btn icon-btn-sm" onClick={() => dismissUpload(upload.key)} aria-label="Dismiss" title="Dismiss">
            <CloseIcon width={15} height={15} />
          </button>
        </div>
      )}
      {/* Ingest is one request with no progress events, so the bar is indeterminate. */}
      {upload.status === "indexing" && <span className="doc-progress" aria-hidden="true" />}
    </li>
  );
}

export function DocumentsPanel({ conversationId }: { conversationId: string | null }) {
  const { spaceId, documents, loaded, loadError, uploads: allUploads, setPanelOpen, refresh, enqueue, remove } = useDocuments();
  const chat = useChat();
  const spaceName = chat.spaces.find((s) => s.id === spaceId)?.name;
  const uploads = allUploads.filter((u) => u.spaceId === spaceId);
  const [dragging, setDragging] = useState(false);
  // Only one row confirms at a time; `deletingId` stops a double click sending two requests.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<{ all: File[]; dupes: string[] } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Citations carry the file name, not a document id, so two files with the same
  // name would both show as cited.
  const conversation = conversationId ? chat.conversations[conversationId] : undefined;
  const streamCitations = chat.stream?.conversationId === conversationId ? chat.stream.citations : null;
  const cited = useMemo(() => {
    const names = new Set<string>();
    for (const m of conversation?.messages ?? []) for (const c of m.citations ?? []) names.add(c.source);
    for (const c of streamCitations ?? []) names.add(c.source);
    return names;
  }, [conversation, streamCitations]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Escape closes the panel, unless something in front of it takes the key: a confirm, a dialog,
  // a menu, or a rename box. Capture, so this looks before those have closed themselves.
  const confirmOpen = confirmingId !== null || duplicates !== null;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || confirmOpen) return;
      if (e.target instanceof HTMLInputElement || document.querySelector('[aria-modal="true"], [role="menu"], [role="dialog"]')) return;
      setPanelOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmOpen, setPanelOpen]);

  // A Space switch drops any half-open confirm.
  useEffect(() => {
    setConfirmingId(null);
    setDeleteError(null);
  }, [spaceId]);

  // Re-uploading makes a second copy (ingest isn't idempotent), so ask first.
  function add(files: File[]) {
    if (files.length === 0) return;
    const taken = new Set([...documents.map((d) => d.source), ...uploads.filter((u) => u.status !== "failed").map((u) => u.file.name)].map(sameName));
    const dupes = files.filter((f) => taken.has(sameName(f.name))).map((f) => f.name);
    if (dupes.length > 0) setDuplicates({ all: files, dupes });
    else enqueue(files);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    add([...e.dataTransfer.files]);
  }

  async function confirmDelete(doc: DocumentRecord) {
    if (deletingId) return;
    setDeletingId(doc.id);
    const error = await remove(doc.id);
    setDeletingId(null);
    setConfirmingId(null);
    setDeleteError(error ? `Couldn't delete ${doc.source}: ${error}` : null);
  }

  // Finished uploads disappear from the queue on their own; the refreshed list already has them.
  const activeUploads = uploads.filter((u) => u.status !== "done" || u.unreadablePages || !documents.some((d) => sameName(d.source) === sameName(u.file.name)));
  const count = documents.length;

  return (
    <>
      <aside
        className={dragging ? "sheet dragging" : "sheet"}
        aria-labelledby="docs-title"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        <header className="sheet-head">
          <h2 id="docs-title" className="sheet-title">
            <span className="sheet-title-text">Files in {spaceName ?? "this Space"}</span>
            {loaded && <span className="count-badge tabular">{count}</span>}
          </h2>
          <button className="icon-btn icon-btn-sm" onClick={() => setPanelOpen(false)} aria-label="Close files" title="Close">
            <CloseIcon width={15} height={15} />
          </button>
        </header>

        <div className="sheet-body">
          <button className="dropzone" onClick={() => inputRef.current?.click()}>
            <UploadIcon width={18} height={18} />
            <span className="dropzone-title">
              {dragging ? (
                "Drop to add"
              ) : (
                <>
                  Drop files or <span className="dropzone-link">browse</span>
                </>
              )}
            </span>
            <span className="dropzone-sub">{SUPPORTED_EXTENSIONS.join("  ")}  ·  up to 50 MB</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={SUPPORTED_EXTENSIONS.join(",")}
            hidden
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = ""; // allow choosing the same file again
            }}
          />

          {deleteError && (
            <div className="error-line" role="alert">
              <AlertIcon width={16} height={16} />
              <span>{deleteError}</span>
            </div>
          )}

          {loadError && !loaded ? (
            <div className="error-line" role="alert">
              <AlertIcon width={16} height={16} />
              <span>{loadError}</span>
              <button className="link-btn" onClick={() => void refresh()}>
                <RetryIcon width={14} height={14} /> Retry
              </button>
            </div>
          ) : loaded && documents.length === 0 && activeUploads.length === 0 ? (
            <p className="list-empty">No files in this Space yet. Drop a file above to start.</p>
          ) : (
            <ul className="doc-list" aria-label="Files">
              {documents.map((d) =>
                confirmingId === d.id ? (
                  <li
                    key={d.id}
                    className="doc-row doc-confirm"
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && !deletingId) setConfirmingId(null);
                    }}
                  >
                    <span className="doc-icon">
                      <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="doc-text">
                      <span className="doc-name" title={d.source}>
                        {d.source}
                      </span>
                      <span className="doc-meta">
                        {chunkLabel(d.chunkCount)} · {cited.has(d.source) ? "cited in this chat" : relativeDate(d.ingestedAt)}
                      </span>
                      <span className="doc-confirm-bar">
                        <span className="doc-meta">Delete this file?</span>
                        <button className="doc-btn" autoFocus disabled={deletingId === d.id} onClick={() => setConfirmingId(null)}>
                          Cancel
                        </button>
                        <button className="doc-btn doc-btn-danger" disabled={deletingId === d.id} onClick={() => void confirmDelete(d)}>
                          {deletingId === d.id ? "Deleting…" : "Delete"}
                        </button>
                      </span>
                    </div>
                  </li>
                ) : (
                  <li key={d.id} className="doc-row">
                    <span className="doc-icon">
                      <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="doc-text">
                      <span className="doc-name" title={d.source}>
                        {d.source}
                      </span>
                      <span className="doc-meta">
                        {chunkLabel(d.chunkCount)} · {cited.has(d.source) ? "cited in this chat" : relativeDate(d.ingestedAt)}
                      </span>
                    </div>
                    <div className="doc-actions">
                      <button
                        className="icon-btn icon-btn-sm"
                        onClick={() => {
                          setDeleteError(null);
                          setConfirmingId(d.id);
                        }}
                        aria-label={`Delete ${d.source}`}
                        title="Delete"
                      >
                        <TrashIcon width={15} height={15} />
                      </button>
                    </div>
                  </li>
                ),
              )}
              {activeUploads.map((u) => (
                <UploadRow key={u.key} upload={u} />
              ))}
            </ul>
          )}
        </div>

        <p className="sheet-foot">Answers in this Space search every file listed here. Uploads run one at a time.</p>
      </aside>

      {duplicates && (
        <ConfirmDialog
          title="Upload again?"
          confirmLabel="Upload anyway"
          onConfirm={() => {
            enqueue(duplicates.all);
            setDuplicates(null);
          }}
          onCancel={() => {
            const fresh = duplicates.all.filter((f) => !duplicates.dupes.includes(f.name));
            if (fresh.length > 0) enqueue(fresh);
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
