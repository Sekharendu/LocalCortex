/** The answer being written in each chat. In-process is enough: the app runs one API process. */
const answering = new Map<string, { stopped: AbortSignal; done: Promise<void> }>();

/** Resolves when `done` does, when `stopped` aborts (if given), or after `ms`. */
async function waitFor(done: Promise<void>, ms: number, stopped?: AbortSignal): Promise<void> {
  let finish!: () => void;
  const ended = new Promise<void>((resolve) => { finish = resolve; });
  const timer = setTimeout(finish, ms);
  stopped?.addEventListener("abort", finish, { once: true });
  try {
    await Promise.race([done, ended]);
  } finally {
    clearTimeout(timer);
    stopped?.removeEventListener("abort", finish);
  }
}

/**
 * Takes a chat for one answer, so two messages can't be answered at once with half a history each.
 * Returns the function that frees it, or null when another answer is still running.
 *
 * `signal` is the caller's own stop signal. After Stop, the next message waits for the stopped
 * answer to be saved (`stoppedMs`). The new message can arrive before the server notices the Stop,
 * so an answer that still looks live gets `graceMs` first.
 */
export async function lockChat(
  id: string,
  signal: AbortSignal,
  { graceMs = 2_000, stoppedMs = 15_000 } = {},
): Promise<(() => void) | null> {
  const current = answering.get(id);
  if (current) {
    if (!current.stopped.aborted) await waitFor(current.done, graceMs, current.stopped);
    if (current.stopped.aborted) await waitFor(current.done, stoppedMs);
    if (answering.has(id)) return null;
  }
  let finished!: () => void;
  const entry = { stopped: signal, done: new Promise<void>((resolve) => { finished = resolve; }) };
  answering.set(id, entry);
  return () => {
    if (answering.get(id) === entry) answering.delete(id);
    finished();
  };
}
