/**
 * The website's visit count, for its footer: GET /visits.
 *
 * Reads Cloudflare Web Analytics (cookieless, aggregate) through the GraphQL Analytics API and returns
 * one number. The total covers the last 30 days because Cloudflare keeps this data for a limited time,
 * so an all-time total would quietly start shrinking.
 */
const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
export const VISIT_DAYS = 30;
const KEEP_MS = 60 * 60_000;
/** A failed read is remembered too, so a public route can't be used to hammer the analytics API. */
const KEEP_FAILURE_MS = 5 * 60_000;

const QUERY = `query Visits($account: string!, $site: string!, $from: Time!, $to: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      visits: rumPageloadEventsAdaptiveGroups(
        filter: { siteTag: $site, datetime_geq: $from, datetime_leq: $to, bot: 0 }
        limit: 1
      ) { sum { visits } }
    }
  }
}`;

export interface VisitsEnv {
  CLOUDFLARE_ACCOUNT_ID: string;
  /** Secret, separate from the answer token: needs only Account Analytics: Read. */
  ANALYTICS_API_TOKEN?: string;
  /** Secret: the site's tag in Web Analytics (not the token in the page's snippet). */
  ANALYTICS_SITE_TAG?: string;
}

/** Returns a reader that asks Cloudflare at most once an hour per isolate; null means "no count right now". */
export function visitsReader(upstream: typeof fetch) {
  let kept: { until: number; count: Promise<number | null> } | null = null;

  return (env: VisitsEnv, at: Date): Promise<number | null> => {
    if (kept && at.getTime() < kept.until) return kept.count;
    const mine = { until: at.getTime() + KEEP_MS, count: read(upstream, env, at) };
    kept = mine;
    void mine.count.then((n) => {
      if (n === null) mine.until = at.getTime() + KEEP_FAILURE_MS;
    });
    return mine.count;
  };
}

async function read(upstream: typeof fetch, env: VisitsEnv, at: Date): Promise<number | null> {
  try {
    const reply = await upstream(GRAPHQL_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${env.ANALYTICS_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({
        query: QUERY,
        variables: {
          account: env.CLOUDFLARE_ACCOUNT_ID,
          site: env.ANALYTICS_SITE_TAG,
          from: new Date(at.getTime() - VISIT_DAYS * 86_400_000).toISOString(),
          to: at.toISOString(),
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await reply.json()) as {
      data?: { viewer?: { accounts?: { visits?: { sum?: { visits?: unknown } }[] }[] } } | null;
      errors?: unknown[] | null;
    };
    const account = body.data?.viewer?.accounts?.[0];
    if (!reply.ok || body.errors?.length || !account?.visits) {
      // The status only: Cloudflare's error text can name the account.
      console.error(`[visits] analytics query failed (HTTP ${reply.status})`);
      return null;
    }
    const n = account.visits.length ? account.visits[0].sum?.visits : 0;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  } catch {
    console.error("[visits] analytics query failed");
    return null;
  }
}
