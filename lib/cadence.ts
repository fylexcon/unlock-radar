import type { Feed } from "./types";
import { WATCHLIST } from "./watchlist";

// A live run can still contain fallback schedules, stale prices or incomplete history.
export function healthySnapshot(feed: Feed): boolean {
  const { checkedAt, events, run } = feed;
  if (feed.mode !== "live" || !run || run.checkedAt !== checkedAt ||
      (feed.lastAttemptAt && feed.lastAttemptAt !== checkedAt) ||
      run.solana?.status !== "ok" || run.solana.lastCheckedAt !== checkedAt ||
      run.coingecko?.lastCheckedAt !== checkedAt) return false;

  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(checked) || !Array.isArray(events) ||
      run.watchlistTotal !== WATCHLIST.length || run.schedulesLoaded !== WATCHLIST.length ||
      events.length !== WATCHLIST.length ||
      !WATCHLIST.every(({ escrow }) => events.some(event => event?.escrow === escrow))) return false;

  let upcoming = 0;
  for (const event of events) {
    if (event.scheduleVerifiedAt !== checkedAt || event.scheduleSource !== "solana_rpc" ||
        event.evidenceState === "unavailable" || event.evidenceState === "incomplete_history") return false;
    if (event.scheduleState === "canceled") continue;
    const scheduled = Date.parse(event.scheduledAt);
    if (event.scheduleState !== "verified" || !Number.isFinite(scheduled)) return false;
    if (scheduled > checked) {
      if (event.marketState !== "fresh" || event.market?.at !== checkedAt) return false;
      upcoming++;
    }
  }

  return run.upcomingPriced === upcoming &&
    run.coingecko.status === (upcoming ? "ok" : "skipped");
}

// Delayed workflow starts use the actual UTC hour, not the scheduled minute.
export function refreshedThisHour(feed: Feed | undefined, now: number): boolean {
  if (!feed || !healthySnapshot(feed)) return false;
  const checked = Date.parse(feed.checkedAt);
  const hour = 3_600_000;
  return checked <= now && Math.floor(checked / hour) === Math.floor(now / hour);
}
