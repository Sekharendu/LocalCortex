import { AsyncLocalStorage } from "node:async_hooks";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { HOSTED, type Hosted } from "./hosted.js";

/**
 * Accounts. Firebase Authentication handles Google and GitHub sign-in in the browser; this API
 * only checks the ID token it issues. The hosted Firebase project (src/hosted.ts) is the
 * default; FIREBASE_PROJECT_ID and FIREBASE_API_KEY override it.
 */

export interface AuthUser {
  id: string;
  email: string | null;
  /** The caller's Firebase ID token, forwarded to the answer proxy (see llm.ts). Not enumerable
   * (see requireAuth), so printing or copying the user leaves it out. */
  accessToken: string;
}

export interface AuthConfig {
  projectId: string;
  /** Firebase's web API key: public by design (it identifies the project, it grants nothing). */
  apiKey: string;
}

/**
 * Login settings: FIREBASE_PROJECT_ID / FIREBASE_API_KEY when set, otherwise the hosted
 * project's. Null (login off) only when neither gives a project.
 */
export function authConfigFromEnv(env: NodeJS.ProcessEnv = process.env, hosted: Readonly<Hosted> = HOSTED): AuthConfig | null {
  const fromEnv = env.FIREBASE_PROJECT_ID?.trim();
  const projectId = fromEnv || hosted.firebaseProjectId;
  if (!projectId) return null;
  const apiKey = fromEnv ? env.FIREBASE_API_KEY?.trim() : hosted.firebaseApiKey;
  if (!apiKey) throw new Error("FIREBASE_PROJECT_ID is set but FIREBASE_API_KEY is not");
  return { projectId, apiKey };
}

// ----- the signed-in user for the current request ------------------------------------
const storage = new AsyncLocalStorage<AuthUser>();

/** The user the current request runs as, or undefined (login off, or outside a request). */
export function currentUser(): AuthUser | undefined {
  return storage.getStore();
}

export function runAs<T>(user: AuthUser, fn: () => T): T {
  return storage.run(user, fn);
}

// ----- token verification -------------------------------------------------------------
/** Firebase uids are opaque strings of 1–128 characters. */
const MAX_UID_LENGTH = 128;

export class AuthError extends Error {}

/** The keys that check tokens couldn't be fetched, so nothing is known about the token (a 503, not a 401). */
export class SignInUnavailableError extends Error {}

/** Failures to pick a key that are the token's own fault; any other failure is the key source's. */
const isBadTokenKey = (e: unknown) =>
  e instanceof errors.JWKSNoMatchingKey || e instanceof errors.JWKSMultipleMatchingKeys || e instanceof errors.JOSENotSupported;

export type TokenVerifier = (token: string) => Promise<{ id: string; email: string | null }>;

/**
 * Checks an ID token: signature against the published keys (RS256 only, never a shared
 * secret), issuer, audience, expiry, and a user id.
 */
export function createTokenVerifier(opts: { issuer: string; audience: string; keys: JWTVerifyGetKey }): TokenVerifier {
  const keys: JWTVerifyGetKey = async (header, token) => {
    try {
      return await opts.keys(header, token);
    } catch (e) {
      if (isBadTokenKey(e)) throw e;
      throw new SignInUnavailableError(e instanceof Error ? e.message : String(e), { cause: e });
    }
  };
  return async (token) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        issuer: opts.issuer,
        audience: opts.audience,
        algorithms: ["RS256"],
      }));
    } catch (e) {
      if (e instanceof SignInUnavailableError) throw e;
      throw new AuthError(e instanceof Error ? e.message : String(e));
    }
    if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > MAX_UID_LENGTH) {
      throw new AuthError("token has no user id");
    }
    const email = typeof payload.email === "string" ? payload.email : null;
    return { id: payload.sub, email };
  };
}

/** Google's public keys for Firebase ID tokens (shared by every Firebase project). */
export const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

/** Verifier for a Firebase project; the keys are fetched once and cached by jose. */
export function firebaseVerifier(projectId: string): TokenVerifier {
  const keys = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  return createTokenVerifier({ issuer: `https://securetoken.google.com/${projectId}`, audience: projectId, keys });
}

// ----- middleware ---------------------------------------------------------------------
/**
 * Requires `Authorization: Bearer <access token>`. On success the user is stored in
 * `res.locals.user` and the rest of the request runs inside `runAs`. `onUser` (recording
 * the user) runs before the route; if it throws, the request fails with that error.
 */
export function requireAuth(verify: TokenVerifier, onUser?: (user: AuthUser) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
      res.status(401).json({ error: "sign in required" });
      return;
    }
    const accessToken = match[1];
    verify(accessToken)
      .then(async (identity) => {
        // Anything that prints this request's context (an error, a crash dump) must not print the token.
        const user = Object.defineProperty({ ...identity }, "accessToken", { value: accessToken }) as AuthUser;
        if (onUser) await onUser(user);
        res.locals.user = user;
        runAs(user, () => next());
      })
      .catch((e) => {
        if (e instanceof AuthError) {
          res.status(401).json({ error: "session expired or invalid; sign in again" });
          return;
        }
        next(e);
      });
  };
}

/** The signed-in user stored by `requireAuth`, or undefined when login is off. */
export function userOf(res: Response): AuthUser | undefined {
  return res.locals.user as AuthUser | undefined;
}
