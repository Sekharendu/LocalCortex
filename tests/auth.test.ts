import { describe, test, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { inspect } from "node:util";
import { createLocalJWKSet, errors } from "jose";
import {
  authConfigFromEnv,
  createTokenVerifier,
  AuthError,
  SignInUnavailableError,
  currentUser,
  requireAuth,
  type AuthUser,
  type TokenVerifier,
} from "../src/auth.js";
import { testSigner, TEST_ISSUER, TEST_PROJECT_ID } from "./helpers/tokens.js";

let signer: Awaited<ReturnType<typeof testSigner>>;
let verify: TokenVerifier;

beforeAll(async () => {
  signer = await testSigner();
  verify = createTokenVerifier({ issuer: TEST_ISSUER, audience: TEST_PROJECT_ID, keys: createLocalJWKSet(signer.jwks) });
});

describe("authConfigFromEnv", () => {
  const NO_HOSTED = { proxyUrl: "", firebaseProjectId: "", firebaseApiKey: "" };
  const HOSTED_TEST = { proxyUrl: "", firebaseProjectId: "hosted-project", firebaseApiKey: "hosted-key" };
  test("login is off with no FIREBASE_PROJECT_ID and no hosted project", () => {
    expect(authConfigFromEnv({}, NO_HOSTED)).toBeNull();
  });
  test("falls back to the hosted project when the env is unset or empty", () => {
    const hosted = { projectId: "hosted-project", apiKey: "hosted-key" };
    expect(authConfigFromEnv({}, HOSTED_TEST)).toEqual(hosted);
    expect(authConfigFromEnv({ FIREBASE_PROJECT_ID: "", FIREBASE_API_KEY: "" }, HOSTED_TEST)).toEqual(hosted);
  });
  test("the env overrides the hosted project, key included", () => {
    expect(() => authConfigFromEnv({ FIREBASE_PROJECT_ID: "mine" }, HOSTED_TEST)).toThrow(/FIREBASE_API_KEY/);
  });
  test("reads the project id and the web API key", () => {
    expect(authConfigFromEnv({ FIREBASE_PROJECT_ID: ` ${TEST_PROJECT_ID} `, FIREBASE_API_KEY: "web-key" })).toEqual({
      projectId: TEST_PROJECT_ID,
      apiKey: "web-key",
    });
  });
  test("a project id without an API key is a configuration error", () => {
    expect(() => authConfigFromEnv({ FIREBASE_PROJECT_ID: TEST_PROJECT_ID })).toThrow(/FIREBASE_API_KEY/);
  });
});

describe("createTokenVerifier", () => {
  test("accepts a valid token and returns the user", async () => {
    const sub = "Xk3vQ9pLmN2bR7sT1uW4yZ6aC8dE";
    expect(await verify(await signer.sign({ sub, email: "a@example.test" }))).toEqual({ id: sub, email: "a@example.test" });
  });
  test.each([
    ["wrong issuer", () => signer.sign({ iss: "https://securetoken.google.com/other-project" })],
    ["wrong audience", () => signer.sign({ aud: "other-project" })],
    ["expired", () => signer.sign({}, { expiresIn: Math.floor(Date.now() / 1000) - 60 })],
    ["signed by another key", () => signer.sign({}, { foreignKey: true })],
    ["no user id", () => signer.sign({ sub: "" })],
    ["user id over 128 characters", () => signer.sign({ sub: "a".repeat(129) })],
  ])("rejects a token with %s", async (_name, make) => {
    await expect(verify(await make())).rejects.toThrow();
  });
  test.each([
    ["the network is down", () => new TypeError("fetch failed")],
    ["Google is too slow", () => new errors.JWKSTimeout()],
    ["Google answers with an error", () => new errors.JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response")],
  ])("says sign-in is unavailable, not that the token is bad, when %s", async (_name, make) => {
    const failing = createTokenVerifier({ issuer: TEST_ISSUER, audience: TEST_PROJECT_ID, keys: async () => { throw make(); } });
    await expect(failing(await signer.sign({}))).rejects.toBeInstanceOf(SignInUnavailableError);
    // A token that is bad on its own never gets as far as the keys.
    await expect(failing("not-a-jwt")).rejects.toBeInstanceOf(AuthError);
  });
  test("a key Google doesn't list is a bad token", async () => {
    const noKeys = createTokenVerifier({ issuer: TEST_ISSUER, audience: TEST_PROJECT_ID, keys: async () => { throw new errors.JWKSNoMatchingKey(); } });
    await expect(noKeys(await signer.sign({}))).rejects.toBeInstanceOf(AuthError);
  });
  test("rejects garbage", async () => {
    await expect(verify("not-a-jwt")).rejects.toThrow();
  });
});

describe("requireAuth", () => {
  let server: Server;
  let base: string;
  const seen: AuthUser[] = [];

  beforeAll(async () => {
    const app = express();
    app.get("/open", (_req, res) => res.json({ ok: true }));
    app.use(requireAuth(verify, async (u) => { seen.push(u); }));
    app.get("/me", (_req, res) => {
      // The user must be visible both on res.locals and through AsyncLocalStorage.
      setTimeout(() => res.json({ local: res.locals.user?.id, als: currentUser()?.id }), 1);
    });
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: String(err) });
    });
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  test("routes before the middleware stay public", async () => {
    expect((await fetch(`${base}/open`)).status).toBe(200);
  });
  test("401 without a token", async () => {
    const res = await fetch(`${base}/me`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "sign in required" });
  });
  test("401 with an invalid token", async () => {
    const res = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${await signer.sign({ aud: "other-project" })}` } });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toMatch(/sign in again/);
  });
  test("a valid token reaches the route as that user", async () => {
    const sub = "11111111-2222-4333-8444-555555555555";
    const token = await signer.sign({ sub });
    const res = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ local: sub, als: sub });
    expect(seen.at(-1)).toMatchObject({ id: sub, accessToken: token });
  });
  test("printing or copying the user never shows the token", async () => {
    const token = await signer.sign({ sub: "someone" });
    await fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
    const user = seen.at(-1)!;
    expect(user.accessToken).toBe(token);
    for (const text of [inspect({ context: { user } }, { depth: null }), JSON.stringify(user), JSON.stringify({ ...user })]) {
      expect(text).not.toContain(token);
    }
  });
});
