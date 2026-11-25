import { useAuth } from "../state/auth";

/** Sidebar footer: who is signed in, and Log out. Renders nothing when login is off. */
export function AccountRow() {
  const auth = useAuth();
  if (auth.status !== "signedIn") return null;
  return (
    <div className="account-row">
      <span className="account-email" title={auth.email ?? undefined}>{auth.email}</span>
      <button className="link-btn" onClick={() => void auth.signOut()}>Log out</button>
    </div>
  );
}
