# Accounts setup: Firebase login + the answer proxy Worker

LocalCortex runs on each user's own computer. Two small hosted pieces make accounts work:

- **Firebase Authentication** handles sign-up and sign-in, and is where you count your users.
- **This Cloudflare Worker** holds the Cloudflare API token as a secret and forwards answer
  requests to Workers AI for signed-in users only. The token never ships with the app.

This page is for whoever runs the hosted service. Users need none of it: the app ships the hosted
service's public settings in `src/hosted.ts`, and environment variables override them.

## 1. Create the Firebase project

1. console.firebase.google.com → **Create a project**. Google Analytics is not needed. Note the
   **Project ID** (e.g. `localcortex-1a2b3`).
2. **Build → Authentication → Get started → Sign-in method**: enable Google and GitHub (step 5).
   Leave Email/Password **off**: anyone could script unlimited throwaway accounts with it, and the
   Worker refuses to answer for any provider other than `google.com` and `github.com` anyway.
3. Gear icon → **Project settings → Your apps → `</>` (Web)**: register an app (no Hosting). From the
   `firebaseConfig` it shows, copy `apiKey` and `projectId`. The web API key is public by design: it
   identifies the project and grants nothing. Never put a service-account key in the app. In Google
   Cloud console → Credentials, restrict that key to the Identity Toolkit and Token Service APIs.
4. **Authentication → Settings → Authorized domains** already lists `localhost`.
5. The "Continue with Google / GitHub" buttons (the only way in; they show an error until enabled):
   - **Google:** Sign-in method → Add new provider → Google → enable, pick the support email, save.
   - **GitHub:** on GitHub, Settings → Developer settings → OAuth Apps → New OAuth App. Homepage
     `http://localhost:8080`; callback URL is the one Firebase shows in its GitHub provider dialog
     (`https://<project id>.firebaseapp.com/__/auth/handler`). Generate a client secret, then paste the
     Client ID and secret into Firebase → Sign-in method → GitHub and save.
   - One email can have one sign-in method: someone who signed up with Google can't then use GitHub
     with the same email (the app says so). The server and Worker need nothing extra: both
     methods produce the same Firebase ID token.

## 2. Deploy the Worker

```powershell
cd worker
# Edit wrangler.toml: set FIREBASE_PROJECT_ID.
npx wrangler login
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID     # kept out of the public repo
npx wrangler secret put CLOUDFLARE_API_TOKEN      # paste a token with Workers AI: Read permission
npx wrangler deploy                               # prints https://localcortex-proxy.<you>.workers.dev
```

Limits are Worker vars in `wrangler.toml`:

- `USER_NEURON_LIMIT` (400): neurons each user may spend in any rolling 24 hours (10,000 free a day / 25
  users). Each call is reserved at an estimate before it is forwarded and settled to the real cost from
  the `usage` frame Workers AI sends at the end of the stream. Over the limit the Worker returns 429 with
  `Retry-After`. Kept per user in a SQLite-backed Durable Object (`UserUsage`, binding `USAGE`); the
  `[[migrations]]` block in `wrangler.toml` creates it on the first deploy, nothing to set up by hand.
- `GLOBAL_NEURON_LIMIT` (9000): neurons all users together may spend in any rolling 24 hours, kept in
  the same Durable Object under one shared ledger. It stops answers just under Cloudflare's 10,000 free
  neurons however many accounts exist; past it the Worker returns 429
  `{"error":"cloudflare daily allocation used up"}` and the app says the allowance is used up for everyone.
- `USER_PREMIUM_QUESTIONS` (3): questions each user gets answered by Gemma or GLM in any rolling 24 hours,
  both counted together. After that Granite answers.
- `PREMIUM_POOL_NEURONS` (4500, half of the shared limit): once all users together have spent this much,
  Granite answers for everyone until usage drops back below it.
- `MAX_OUTPUT_TOKENS` (1024).

The switch happens in the Worker, so every install follows it. The app sends one id per question
(`x-localcortex-question`), so a follow-up's rewrite and its answer count as one question. Replies name the
model that answered (`x-localcortex-model`) and why it was changed (`x-localcortex-switched: user` or
`everyone`). Calls without that id come from older installs: they are neither counted nor switched. A question
whose call fails isn't counted.

Only Google and GitHub sign-ins get answers: any other provider (email/password, anonymous) gets 403
`{"error":"sign in with Google or GitHub"}`.

The per-user budgets share one account-wide pool: Workers AI's free allocation (10,000 neurons a day,
which in practice frees up over about 24 hours rather than at midnight UTC). Evaluation runs on the
same Cloudflare account draw from it too. When it runs out Cloudflare answers 429 with error code 4006;
the Worker returns 429 `{"error":"cloudflare daily allocation used up"}` (never Cloudflare's own body)
and the app says the free answer allowance is used up for everyone.

`GET https://<worker>/usage` with a user's token returns their budget (the app's sidebar meter reads it).
`POST https://<worker>/want-more` with `{"want": true}` or `{"want": false}` stores a user's answer to
"Would you want more Gemma?", one per user, with no question text. The totals are in the admin summary.
Check the Worker is up: `GET https://<worker>/health` → `{"ok":true}`. A KV namespace from an earlier
setup (the old per-day call count) is no longer used and can be deleted in the dashboard.

The Worker checks each request's Firebase ID token against Google's public keys (issuer
`https://securetoken.google.com/<project id>`, audience `<project id>`).

## 3. Configure the local app

Only if you run your own Worker and Firebase project. In `.env` next to `package.json`. Docker Compose reads it and passes these to the `api` service
(`docker-compose.yml`). `pnpm dev` does not read `.env`; set them in the shell instead
(PowerShell: `$env:FIREBASE_PROJECT_ID = "..."`).

```
FIREBASE_PROJECT_ID=<project id>
FIREBASE_API_KEY=<web apiKey>
CLOUDFLARE_PROXY_URL=https://localcortex-proxy.<you>.workers.dev
```

The app has no Cloudflare credentials of its own: every answer goes through the Worker.

Then start: `docker compose --profile app up -d --build` (applies the migration itself) and open
http://localhost:8080. From a git worktree add `-p localcortex`: Compose names the project after the
folder, so otherwise it tries to start a second Ollama/Qdrant/Postgres with the same container names
and fresh, empty volumes. Or for development:

```powershell
pnpm db:migrate
pnpm dev
pnpm dev:web
```

The API log says `(login on)`. The web app shows Continue with Google / GitHub; the sidebar footer shows the
signed-in email and Log out. The first account to sign in on a machine takes over the Spaces, chats
and files created before accounts existed; later accounts start empty.

## 4. Count users

Firebase console → **Authentication → Users** lists every account with its creation date and last
sign-in. The local Postgres `users` table only knows who signed in on that machine.

## 5. Show the visit count (optional)

`GET https://<worker>/visits` returns the website's visits in the last 30 days, read from Cloudflare Web
Analytics. The site's footer shows it from 500 visits up. Without the two secrets the route answers
`{"enabled":false}` and the footer shows nothing.

1. Cloudflare dashboard → Manage account → **Account API tokens** → Create Token → Custom token. Give it one
   permission: **Account / Account Analytics / Read**. Keep it separate from the answer token.
2. Find the site tag: Web Analytics → the site → the `siteTag` value in the page's address. It is not the
   token in the page's snippet.
3. From `worker/`:

   ```powershell
   npx wrangler secret put ANALYTICS_API_TOKEN
   npx wrangler secret put ANALYTICS_SITE_TAG
   npx wrangler deploy
   ```
4. GitHub → repository Settings → Secrets and variables → Actions → **Variables**: add `VISITS_URL` =
   `https://<worker>/visits`, then run the Website workflow again.

## Not covered yet

- The MCP server works only with login off.
