/**
 * The hosted LocalCortex service this app uses out of the box. None of these is a secret:
 * - proxyUrl: the answer Worker (worker/). It holds the Cloudflare token itself and answers
 *   only signed-in Google or GitHub users, within a per-user and an all-users daily budget.
 * - firebaseProjectId / firebaseApiKey: Firebase's public web config. The key identifies the
 *   project; it grants nothing (sign-in rules live in the Firebase console).
 * Environment variables of the same names (CLOUDFLARE_PROXY_URL, FIREBASE_PROJECT_ID,
 * FIREBASE_API_KEY) override them, e.g. to point at a local `wrangler dev`.
 */
export interface Hosted {
  proxyUrl: string;
  firebaseProjectId: string;
  firebaseApiKey: string;
}

export const HOSTED: Readonly<Hosted> = {
  proxyUrl: "https://localcortex-proxy.sekharendudey12.workers.dev",
  firebaseProjectId: "localcortex-6e406",
  firebaseApiKey: "AIzaSyDFOwtgqIDdaDcpDkCEBQOu7KYF6WdXpD4",
};
