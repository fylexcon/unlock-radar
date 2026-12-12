import type { Feed, RefreshTrigger } from "./types";
import { RANK_LIMIT, WATCHLIST, WEEK } from "./watchlist";

export const MAX_SNAPSHOT_AGE_MS = 3 * 60 * 60 * 1000;

export function snapshotMode(feed: Feed, now: number): Feed["mode"] {
  return feed.mode === "live" && now - Date.parse(feed.checkedAt) > MAX_SNAPSHOT_AGE_MS
    ? "cached" : feed.mode;
}

export function cachedReason(feed: Feed, now: number): string {
  if (feed.run?.runNumber === 0) return "Live storage is unavailable or unconfigured. Showing recorded examples.";
  const latest = feed.runHistory?.[0];
  if ((latest?.status === "failed" && latest.at === feed.lastAttemptAt) ||
      (feed.run?.solana.status === "error" && feed.run.coingecko.status === "error")) {
    return "The latest check failed. Showing the last available snapshot.";
  }
  if (now - Date.parse(feed.checkedAt) > MAX_SNAPSHOT_AGE_MS) {
    return "This snapshot expired after three hours. Source health reflects the recorded check.";
  }
  return "Showing the last available snapshot.";
}

export function refreshTrigger(source = process.env.RADAR_TRIGGER): RefreshTrigger {
  if (!source) return "manual";
  if (source === "scheduler" || source === "github-schedule" || source === "manual") return source;
  throw new Error("Unknown refresh trigger.");
}

export function isAutomatic(trigger?: RefreshTrigger) {
  return trigger === "scheduler" || trigger === "github-schedule";
}

export function shouldSkipRefresh(feed: Feed | undefined, now: number, trigger: RefreshTrigger) {
  return isAutomatic(trigger) && refreshedThisHour(feed, now);
}

// A live run can still contain fallback schedules, stale prices or incomplete history.
export function healthySnapshot(feed: Feed): boolean {
  const { checkedAt, events, run } = feed;
  if (feed.mode !== "live" || !run || run.checkedAt !== checkedAt ||
      (feed.lastAttemptAt && feed.lastAttemptAt !== checkedAt) ||
      run.solana?.status !== "ok" || run.solana.lastCheckedAt !== checkedAt ||
      run.coingecko?.lastCheckedAt !== checkedAt) return false;

  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(checked) || !Array.isArray(events) ||
      run.watchlistTotal !== events.length || run.schedulesLoaded !== events.length ||
      new Set(events.map(event => event?.escrow)).size !== events.length ||
      (!run.ranking && events.length !== WATCHLIST.length) ||
      !WATCHLIST.every(({ escrow }) => events.some(event => event?.escrow === escrow))) return false;

  if (run.ranking) {
    const { complete, candidates, priced, ranked } = run.ranking;
    const rows = events.filter(event => event.rank !== undefined);
    if (!complete || candidates < priced || ranked !== Math.min(priced, RANK_LIMIT) ||
        rows.length !== ranked || rows.some((event, i) =>
          event.rank !== i + 1 || event.scheduleState !== "verified" ||
          Date.parse(event.scheduledAt) <= checked || Date.parse(event.scheduledAt) > checked + WEEK ||
          !event.market || !Number.isFinite(event.market.estimatedUsd) || event.market.estimatedUsd <= 0 ||
          (i > 0 && rows[i - 1].market!.estimatedUsd < event.market.estimatedUsd))) return false;
  }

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
