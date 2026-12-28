import { describe, expect, test } from "vitest";
import { afterFirstToken } from "../src/generation/firstToken.js";

async function collect(tokens: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const t of tokens) out.push(t);
  return out;
}

describe("afterFirstToken", () => {
  test("keeps every token in order", async () => {
    const source = (async function* () { yield "a"; yield "b"; yield "c"; })();
    expect(await collect(await afterFirstToken(source))).toEqual(["a", "b", "c"]);
  });
  test("an empty stream stays empty", async () => {
    expect(await collect(await afterFirstToken((async function* () {})()))).toEqual([]);
  });
  test("a failure before the first token rejects straight away", async () => {
    const source = (async function* (): AsyncGenerator<string> { throw new Error("down"); })();
    await expect(afterFirstToken(source)).rejects.toThrow("down");
  });
  test("a failure after the first token comes out of the stream", async () => {
    const source = (async function* () { yield "a"; throw new Error("cut off"); })();
    const tokens = await afterFirstToken(source);
    expect((await tokens.next()).value).toBe("a");
    await expect(tokens.next()).rejects.toThrow("cut off");
  });
  test("stopping at the first token closes the source", async () => {
    let closed = false;
    const source = (async function* () { try { yield "a"; yield "b"; } finally { closed = true; } })();
    for await (const _ of await afterFirstToken(source)) break;
    expect(closed).toBe(true);
  });
});
