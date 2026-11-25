import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GithubAuthProvider,
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getAuthConfig, setAuthHandlers } from "../api";

// Login is optional: the API says whether it is on (GET /auth/config). When it is,
// Firebase Authentication handles sign-up / sign-in in the browser and keeps the session
// (refreshing the ID token itself); every API call then carries that token.

export type AuthStatus = "loading" | "disabled" | "signedOut" | "signedIn" | "error";

export interface AuthState {
  status: AuthStatus;
  email: string | null;
  /** Display name from the sign-in provider (Google/GitHub), if it gave one. */
  name: string | null;
  /** Profile picture URL from the sign-in provider, if it gave one. */
  photoUrl: string | null;
  userId: string | null;
  /** Set when /auth/config couldn't be read (API down). */
  error: string | null;
  signIn(email: string, password: string): Promise<string | null>;
  /** Returns an error, or a notice to show, or nulls when signed in. */
  signUp(email: string, password: string): Promise<{ error: string | null; notice: string | null }>;
  /** Sign in (or sign up) with a Google or GitHub account in a popup; returns an error or null. */
  signInWith(provider: SocialProvider): Promise<string | null>;
  signOut(): Promise<void>;
  retry(): void;
}

export type SocialProvider = "google" | "github";

function providerFor(name: SocialProvider) {
  if (name === "google") {
    const google = new GoogleAuthProvider();
    google.setCustomParameters({ prompt: "select_account" });
    return google;
  }
  const github = new GithubAuthProvider();
  github.addScope("user:email"); // so the token carries an email even when it is private on GitHub
  return github;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const auth = useRef<Auth | null>(null);

  useEffect(() => {
    let cancelled = false;
    let app: FirebaseApp | null = null;
    let unsubscribe = () => {};
    setStatus("loading");
    setError(null);
    getAuthConfig()
      .then((config) => {
        if (cancelled) return;
        if (!config.enabled || !config.projectId || !config.apiKey) {
          setStatus("disabled");
          return;
        }
        // A named app per attempt, so a retry (or StrictMode's double effect) never
        // collides with one that is still being deleted.
        app = initializeApp(
          { apiKey: config.apiKey, projectId: config.projectId, authDomain: config.authDomain ?? `${config.projectId}.firebaseapp.com` },
          `localcortex-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        );
        const firebaseAuth = getAuth(app);
        auth.current = firebaseAuth;
        setAuthHandlers({
          // getIdToken refreshes an expired token before handing it out.
          token: async () => (firebaseAuth.currentUser ? firebaseAuth.currentUser.getIdToken() : null),
          // The API rejected the token (account disabled or deleted): sign out locally.
          unauthorized: () => void firebaseSignOut(firebaseAuth),
        });
        // Fires once with the restored session (or null), then on every sign-in/out.
        unsubscribe = onIdTokenChanged(firebaseAuth, (next) => {
          if (cancelled) return;
          setUser(next);
          setStatus(next ? "signedIn" : "signedOut");
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      });
    return () => {
      cancelled = true;
      unsubscribe();
      auth.current = null;
      setAuthHandlers({ token: async () => null, unauthorized: () => {} });
      if (app) void deleteApp(app);
    };
  }, [attempt]);

  const store = useMemo<AuthState>(
    () => ({
      status,
      email: user?.email ?? null,
      name: user?.displayName ?? null,
      photoUrl: user?.photoURL ?? null,
      userId: user?.uid ?? null,
      error,
      async signIn(email, password) {
        if (!auth.current) return "Login isn't ready yet.";
        try {
          await signInWithEmailAndPassword(auth.current, email, password);
          return null;
        } catch (e) {
          return friendly(e);
        }
      },
      async signUp(email, password) {
        if (!auth.current) return { error: "Login isn't ready yet.", notice: null };
        try {
          // Firebase signs the new user in straight away.
          await createUserWithEmailAndPassword(auth.current, email, password);
          return { error: null, notice: null };
        } catch (e) {
          return { error: friendly(e), notice: null };
        }
      },
      async signInWith(provider) {
        if (!auth.current) return "Login isn't ready yet.";
        try {
          await signInWithPopup(auth.current, providerFor(provider));
          return null;
        } catch (e) {
          return friendly(e);
        }
      },
      async signOut() {
        if (auth.current) await firebaseSignOut(auth.current);
      },
      retry: () => setAttempt((n) => n + 1),
    }),
    [status, user, error],
  );

  return <AuthContext.Provider value={store}>{children}</AuthContext.Provider>;
}

/** Firebase errors carry a `code` such as "auth/invalid-credential". Null: nothing to show. */
function friendly(e: unknown): string | null {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-login-credentials":
      return "Wrong email or password.";
    case "auth/email-already-in-use":
      return "That email already has an account. Sign in instead.";
    case "auth/invalid-email":
      return "That doesn't look like an email address.";
    case "auth/weak-password":
      return "Use at least 6 characters for the password.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Can't reach the login service. Check your internet connection.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/operation-not-allowed":
      return "This sign-in method is turned off for this project (Firebase console → Authentication → Sign-in method).";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return null; // the user closed the window: not an error
    case "auth/popup-blocked":
      return "The browser blocked the sign-in window. Allow popups for this page and try again.";
    case "auth/account-exists-with-different-credential":
      return "That email already has an account with another sign-in method. Use that one.";
    case "auth/unauthorized-domain":
      return "This address isn't allowed to sign in (Firebase console → Authentication → Settings → Authorized domains).";
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
    case "auth/invalid-api-key":
      return "The Firebase API key is wrong (FIREBASE_API_KEY).";
  }
  return e instanceof Error ? e.message : String(e);
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
