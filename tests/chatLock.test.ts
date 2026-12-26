import { describe, expect, test } from "vitest";
import { lockChat } from "../src/chatLock.js";

const waits = { graceMs: 20, stoppedMs: 200 };
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("lockChat", () => {
  test("a second message is refused while the first is being answered", async () => {
    const release = await lockChat("a", new AbortController().signal, waits);
    expect(release).not.toBeNull();
    expect(await lockChat("a", new AbortController().signal, waits)).toBeNull();
    release!();
  });
  test("other chats aren't affected, and a finished chat is free again", async () => {
    const a = await lockChat("a", new AbortController().signal, waits);
    const b = await lockChat("b", new AbortController().signal, waits);
    expect(b).not.toBeNull();
    a!();
    const again = await lockChat("a", new AbortController().signal, waits);
    expect(again).not.toBeNull();
    again!();
    b!();
  });
  test("after Stop, the next message waits for the stopped answer to be saved", async () => {
    const first = new AbortController();
    const release = await lockChat("a", first.signal, waits);
    first.abort();
    let saved = false;
    void later(60).then(() => { saved = true; release!(); });
    const next = await lockChat("a", new AbortController().signal, waits);
    expect(next).not.toBeNull();
    expect(saved).toBe(true);
    next!();
  });
  test("a Stop the server hears about just after the next message still counts", async () => {
    const first = new AbortController();
    const release = await lockChat("a", first.signal, waits);
    void later(5).then(() => first.abort());
    void later(60).then(() => release!());
    const next = await lockChat("a", new AbortController().signal, waits);
    expect(next).not.toBeNull();
    next!();
  });
  test("only one of two waiting messages gets the chat", async () => {
    const first = new AbortController();
    const release = await lockChat("a", first.signal, waits);
    first.abort();
    const waiting = [1, 2].map(() => lockChat("a", new AbortController().signal, waits));
    release!();
    const got = await Promise.all(waiting);
    expect(got.filter(Boolean)).toHaveLength(1);
    got.find(Boolean)!();
  });
});
