import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth, type SocialProvider } from "../state/auth";
import { App } from "../App";
import { ChatProvider } from "../state/chat";
import { DocumentsProvider } from "../state/documents";
import { UsageProvider } from "../state/usage";

const MIN_PASSWORD = 6;

/** Shows the app when login is off or the user is signed in; otherwise the sign-in screen. */
export function AuthGate() {
  const auth = useAuth();
  if (auth.status === "loading") return <Centered><span className="spinner" aria-label="Loading" /></Centered>;
  if (auth.status === "error") {
    return (
      <Centered>
        <div className="auth-card">
          <h1 className="auth-title">Can't reach LocalCortex</h1>
          <p className="field-error">{auth.error}</p>
          <button className="btn btn-primary auth-submit" onClick={auth.retry}>Try again</button>
        </div>
      </Centered>
    );
  }
  if (auth.status === "signedOut") return <AuthScreen />;
  // Keyed by user so nothing from one account's chats or files survives a switch.
  return (
    <ChatProvider key={auth.userId ?? "local"}>
      <DocumentsProvider>
        <UsageProvider>
          <App />
        </UsageProvider>
      </DocumentsProvider>
    </ChatProvider>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <main className="auth-screen">{children}</main>;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function AuthScreen() {
  const { signIn, signUp, signInWith } = useAuth();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function switchTo(next: "signIn" | "signUp") {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === "signUp" && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for the password.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === "signIn") {
        setError(await signIn(email.trim(), password));
      } else {
        const result = await signUp(email.trim(), password);
        setError(result.error);
        if (result.notice) {
          setNotice(result.notice);
          setMode("signIn");
          setPassword("");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function social(provider: SocialProvider) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setError(await signInWith(provider));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Centered>
      <form className="auth-card" onSubmit={(e) => void submit(e)}>
        <h1 className="auth-title">LocalCortex</h1>
        <p className="auth-sub">Your documents stay on this computer. The account is only for answering.</p>
        <div className="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "signIn"} className={mode === "signIn" ? "active" : ""} onClick={() => switchTo("signIn")}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === "signUp"} className={mode === "signUp" ? "active" : ""} onClick={() => switchTo("signUp")}>
            Create account
          </button>
        </div>
        <label className="field">
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            autoComplete={mode === "signIn" ? "current-password" : "new-password"}
            required
            minLength={mode === "signUp" ? MIN_PASSWORD : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        {notice && <p className="auth-notice" role="status">{notice}</p>}
        <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "signIn" ? "Sign in" : "Create account"}
        </button>
        <div className="auth-divider" role="separator">
          <span>or</span>
        </div>
        <div className="auth-social">
          <button type="button" className="btn auth-social-btn" disabled={busy} onClick={() => void social("google")}>
            <GoogleIcon />
            Continue with Google
          </button>
          <button type="button" className="btn auth-social-btn" disabled={busy} onClick={() => void social("github")}>
            <GitHubIcon />
            Continue with GitHub
          </button>
        </div>
      </form>
    </Centered>
  );
}
