import { EventEmitter } from "node:events";
import type pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { isDatabaseUnavailable, pool, withTransaction } from "../src/db.js";

/** A stand-in for one pooled connection; `fail` decides which statements reject. */
function fakeClient(fail: (sql: string) => Error | null = () => null) {
  const client = Object.assign(new EventEmitter(), {
    release: vi.fn(),
    query: vi.fn(async (sql: string) => {
      const e = fail(sql);
      if (e) throw e;
      return { rows: [] };
    }),
  });
  return { client, from: { connect: async () => client as unknown as pg.PoolClient } };
}

describe("a Postgres restart", () => {
  test("an idle connection dropping doesn't crash the API, and logs only the message", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const dropped = Object.assign(new Error("terminating connection"), { code: "57P01", client: { secret: "token" } });
    expect(() => pool.emit("error", dropped, {} as pg.PoolClient)).not.toThrow();
    expect(log.mock.calls.flat().every((part) => typeof part === "string")).toBe(true);
    log.mockRestore();
  });

  test("a connection dropping between two statements rejects and isn't reused", async () => {
    const { client, from } = fakeClient();
    const dropped = new Error("Connection terminated unexpectedly");
    await expect(
      withTransaction(async () => {
        client.emit("error", dropped);
        client.query.mockRejectedValue(new Error("Client has encountered a connection error and is not queryable"));
        await client.query("SELECT 1");
      }, from),
    ).rejects.toThrow(/not queryable/);
    expect(client.release).toHaveBeenCalledExactlyOnceWith(dropped);
    expect(client.listenerCount("error")).toBe(0);
  });

  test("a connection that can't even roll back isn't reused", async () => {
    const broken = new Error("rollback failed");
    const { client, from } = fakeClient((sql) => (sql === "ROLLBACK" ? broken : null));
    await expect(withTransaction(async () => { throw new Error("work failed"); }, from)).rejects.toThrow("work failed");
    expect(client.release).toHaveBeenCalledExactlyOnceWith(broken);
  });

  test("an ordinary failed statement keeps the connection", async () => {
    const { client, from } = fakeClient();
    await expect(withTransaction(async () => { throw new Error("duplicate key"); }, from)).rejects.toThrow("duplicate key");
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalledExactlyOnceWith(undefined);
  });
});

describe("isDatabaseUnavailable", () => {
  test.each(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "57P01", "57P02", "57P03"])("%s", (code) => {
    expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code }))).toBe(true);
  });
  test.each([
    "Connection terminated unexpectedly",
    "Connection terminated due to connection timeout",
    "timeout exceeded when trying to connect",
    "Client has encountered a connection error and is not queryable",
  ])("%s", (message) => {
    expect(isDatabaseUnavailable(new Error(message))).toBe(true);
  });
  test("not for a query's own error, or a non-error", () => {
    expect(isDatabaseUnavailable(Object.assign(new Error("duplicate key"), { code: "23505" }))).toBe(false);
    expect(isDatabaseUnavailable(null)).toBe(false);
    expect(isDatabaseUnavailable("Connection terminated")).toBe(false);
  });
});
