# Accounts setup: Firebase login + the answer proxy Worker

LocalCortex runs on each user's own computer. Two small hosted pieces make accounts work:

- **Firebase Authentication** handles sign-up and sign-in, and is where you count your users.
- **This Cloudflare Worker** holds the Cloudflare API token as a secret and forwards answer
  requests to Workers AI for signed-in users only. The token never ships with the app.

Without `FIREBASE_PROJECT_ID` the app runs single-user exactly as before (development, evaluation scripts).

## 1. Create the Firebase project

1. console.firebase.google.com → **Create a project**. Google Analytics is not needed. Note the
   **Project ID** (e.g. `localcortex-1a2b3`).
2. **Build → Authentication → Get started → Sign-in method → Email/Password**: turn on the first
   switch (not "Email link") and save.
3. Gear icon → **Project settings → Your apps → `</>` (Web)**: register an app (no Hosting). From the
   `firebaseConfig` it shows, copy `apiKey` and `projectId`. The web API key is public by design: it
   identifies the project and grants nothing. Never put a service-account key in the app.
4. **Authentication → Settings → Authorized domains** already lists `localhost`.
5. Optional, for the "Continue with Google / GitHub" buttons (they show an error until enabled):
   - **Google:** Sign-in method → Add new provider → Google → enable, pick the support email, save.
   - **GitHub:** on GitHub, Settings → Developer settings → OAuth Apps → New OAuth App. Homepage
     `http://localhost:8080`; callback URL is the one Firebase shows in its GitHub provider dialog
     (`https://<project id>.firebaseapp.com/__/auth/handler`). Generate a client secret, then paste the
     Client ID and secret into Firebase → Sign-in method → GitHub and save.
   - One email can have one sign-in method: someone who signed up with Google can't then use GitHub
     with the same email (the app says so). The server and Worker need nothing extra: all three
     methods produce the same Firebase ID token.

## 2. Deploy the Worker

```powershell
cd worker
# Edit wrangler.toml: set CLOUDFLARE_ACCOUNT_ID and FIREBASE_PROJECT_ID.
npx wrangler login
npx wrangler secret put CLOUDFLARE_API_TOKEN      # paste a token with Workers AI: Read permission
npx wrangler deploy                               # prints https://localcortex-proxy.<you>.workers.dev
```

Limits are Worker vars in `wrangler.toml`:

- `USER_NEURON_LIMIT` (400): neurons each user may spend in any rolling 24 hours (10,000 free a day / 25
  users). Each call is reserved at an estimate before it is forwarded and settled to the real cost from
  the `usage` frame Workers AI sends at the end of the stream. Over the limit the Worker returns 429 with
  `Retry-After`. Kept per user in a SQLite-backed Durable Object (`UserUsage`, binding `USAGE`); the
  `[[migrations]]` block in `wrangler.toml` creates it on the first deploy, nothing to set up by hand.
- `MAX_OUTPUT_TOKENS` (1024).

The per-user budgets share one account-wide pool: Workers AI's free allocation (10,000 neurons a day,
which in practice frees up over about 24 hours rather than at midnight UTC). Evaluation runs on the
same Cloudflare account draw from it too. When it runs out Cloudflare answers 429 with error code 4006;
the Worker returns 429 `{"error":"cloudflare daily allocation used up"}` (never Cloudflare's own body)
and the app says the free answer allowance is used up for everyone.

`GET https://<worker>/usage` with a user's token returns their budget (the app's sidebar meter reads it).
Check the Worker is up: `GET https://<worker>/health` → `{"ok":true}`. A KV namespace from an earlier
setup (the old per-day call count) is no longer used and can be deleted in the dashboard.

The Worker checks each request's Firebase ID token against Google's public keys (issuer
`https://securetoken.google.com/<project id>`, audience `<project id>`).

## 3. Configure the local app

In `.env` next to `package.json`. Docker Compose reads it and passes these to the `api` service
(`docker-compose.yml`). `pnpm dev` does not read `.env`; set them in the shell instead
(PowerShell: `$env:FIREBASE_PROJECT_ID = "..."`).

```
FIREBASE_PROJECT_ID=<project id>
FIREBASE_API_KEY=<web apiKey>
CLOUDFLARE_PROXY_URL=https://localcortex-proxy.<you>.workers.dev
```

With `CLOUDFLARE_PROXY_URL` set, remove `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` from the
local `.env`: they are not needed and should not be distributed.

Then start: `docker compose --profile app up -d --build` (applies the migration itself) and open
http://localhost:8080. From a git worktree add `-p localcortex`: Compose names the project after the
folder, so otherwise it tries to start a second Ollama/Qdrant/Postgres with the same container names
and fresh, empty volumes. Or for development:

```powershell
pnpm db:migrate
pnpm dev
pnpm dev:web
```

The API log says `(login on)`. The web app shows Sign in / Create account; the sidebar footer shows the
signed-in email and Log out. The first account to sign in on a machine takes over the Spaces, chats
and files created before accounts existed; later accounts start empty.

## 4. Count users

Firebase console → **Authentication → Users** lists every account with its creation date and last
sign-in. The local Postgres `users` table only knows who signed in on that machine.

## Not covered yet

- The MCP server works only with login off.
- No email verification or password-reset screen yet (both are Firebase SDK calls to add).
