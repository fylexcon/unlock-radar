import { buildRss } from "../../lib/rss";
import { storedFeed } from "../../lib/store";
import { SITE_URL } from "../site-url";

export const dynamic = "force-dynamic";

export async function GET() {
  // Only the worker's persisted ledger can publish alerts. Never substitute replay data.
  try {
    return new Response(buildRss(await storedFeed(), SITE_URL), {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, max-age=60, stale-if-error=3600",
      },
    });
  } catch {
    return new Response("Alert storage unavailable.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "60" },
    });
  }
}
