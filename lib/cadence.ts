import type { Feed, RefreshTrigger } from "./types";
import { MAX_RANKED_ESCROWS, rankedEscrowLimit, RANK_LIMIT, WATCHLIST, WEEK } from "./watchlist";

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

// The health rule. /status and /methodology render these constants.
// A snapshot is healthy when the run finished and published it, the core scan
// loaded (open-account scan, prior-watch batch, every pinned or upcoming
// schedule), every price batch answered, every ranked row carries a price from
// this run, and at least PRICE_TOLERANCE of the upcoming watched cliffs do.
// Receipt checks for cliffs that have passed are follow-ups: pending,
// incomplete or unavailable follow-ups are shown per card and never make a
// snapshot partial.
export const PRICE_TOLERANCE = 0.9;
const PRICE_TOLERANCE_PCT = Math.round(PRICE_TOLERANCE * 100);
const PINNED = new Set(WATCHLIST.map(({ escrow }) => escrow));

export function meetsPriceTolerance(priced: number, total: number): boolean {
  return priced * 100 >= PRICE_TOLERANCE_PCT * total;
}

function exceedsUsd(value: number, limit: number) {
  return value - limit > Math.max(value, limit) * 1e-9;
}

export function healthySnapshot(feed: Feed): boolean {
  const { checkedAt, events, run } = feed;
  if (feed.mode !== "live" || !run || run.checkedAt !== checkedAt ||
      (feed.lastAttemptAt && feed.lastAttemptAt !== checkedAt) ||
      run.solana?.status !== "ok" || run.solana.lastCheckedAt !== checkedAt ||
      run.coingecko?.lastCheckedAt !== checkedAt) return false;

  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(checked) || !Array.isArray(events) ||
      run.watchlistTotal !== events.length ||
      run.schedulesLoaded !== events.filter(event => event?.scheduleVerifiedAt === checkedAt &&
        event.scheduleState !== "unavailable").length ||
      new Set(events.map(event => event?.escrow)).size !== events.length ||
      (!run.ranking && events.length !== WATCHLIST.length) ||
      !WATCHLIST.every(({ escrow }) => events.some(event => event?.escrow === escrow))) return false;

  const fresh = (event: Feed["events"][number]) =>
    event.marketState === "fresh" && event.market?.at === checkedAt;

  if (run.ranking) {
    const { complete, candidates, priced, pricedTokens, ranked, rankedEscrows, omittedEscrows } = run.ranking;
    const rows = events.filter(event => event.rank !== undefined);
    if (!complete || candidates < priced) return false;
    if (pricedTokens !== undefined) {
      if (priced < pricedTokens || ranked !== Math.min(pricedTokens, RANK_LIMIT) ||
          (rankedEscrows !== undefined && rows.length !== rankedEscrows)) return false;
      // Older grouped snapshots predate the detail caps and have no omission counter.
      const capped = omittedEscrows !== undefined;
      if (capped && (!Number.isSafeInteger(omittedEscrows) || omittedEscrows < 0 ||
          rankedEscrows !== rows.length || rows.length > MAX_RANKED_ESCROWS)) return false;
      const byRank = new Map<number, {
        mint: string; totalUsd: number; count: number; smallestUsd: number;
        omitted?: Feed["events"][number]["omitted"];
      }>();
      const seenMints = new Set<string>();
      for (const event of rows) {
        const rank = event.rank!;
        if (!Number.isInteger(rank) || rank < 1 || rank > ranked ||
            event.scheduleState !== "verified" || !fresh(event) ||
            Date.parse(event.scheduledAt) <= checked || Date.parse(event.scheduledAt) > checked + WEEK ||
            !event.market || !Number.isFinite(event.market.estimatedUsd) || event.market.estimatedUsd <= 0) {
          return false;
        }
        let group = byRank.get(rank);
        if (!group) {
          if (seenMints.has(event.mint)) return false;
          seenMints.add(event.mint);
          group = { mint: event.mint, totalUsd: 0, count: 0, smallestUsd: Infinity };
          byRank.set(rank, group);
        }
        if (group.mint !== event.mint) return false;
        if (event.omitted) {
          if (!capped || group.omitted) return false;
          group.omitted = event.omitted;
        }
        group.count++;
        group.totalUsd += event.market.estimatedUsd;
        group.smallestUsd = Math.min(group.smallestUsd, event.market.estimatedUsd);
      }
      if (byRank.size !== ranked) return false;
      let stored = 0, omitted = 0;
      let previousUsd = Infinity;
      for (let rank = 1; rank <= ranked; rank++) {
        const group = byRank.get(rank)!;
        const limit = rankedEscrowLimit(stored, ranked - rank);
        if (capped && group.count > limit) return false;
        stored += group.count;
        if (group.omitted) {
          const { count, estimatedUsd, earliestAt } = group.omitted;
          const earliest = Date.parse(earliestAt);
          if (group.count !== limit || !Number.isSafeInteger(count) || count <= 0 ||
              !Number.isFinite(estimatedUsd) || estimatedUsd <= 0 || exceedsUsd(estimatedUsd, group.smallestUsd * count) ||
              !Number.isFinite(earliest) || earliest <= checked || earliest > checked + WEEK) return false;
          omitted += count;
          group.totalUsd += estimatedUsd;
        }
        if (!Number.isFinite(group.totalUsd) || exceedsUsd(group.totalUsd, previousUsd)) return false;
        previousUsd = group.totalUsd;
      }
      // Every unranked priced mint accounts for at least one additional cliff.
      if (capped && (omitted !== omittedEscrows || stored + omitted + (pricedTokens - ranked) > priced ||
          (pricedTokens === ranked && stored + omitted !== priced))) return false;
    } else {
      if (ranked !== Math.min(priced, RANK_LIMIT) ||
          rows.length !== ranked || rows.some((event, i) =>
            event.rank !== i + 1 || event.scheduleState !== "verified" || !fresh(event) ||
            Date.parse(event.scheduledAt) <= checked || Date.parse(event.scheduledAt) > checked + WEEK ||
            !event.market || !Number.isFinite(event.market.estimatedUsd) || event.market.estimatedUsd <= 0 ||
            (i > 0 && rows[i - 1].market!.estimatedUsd < event.market.estimatedUsd))) return false;
    }
  }

  let upcoming = 0;
  let priced = 0;
  for (const event of events) {
    const scheduled = Date.parse(event.scheduledAt);
    const live = event.scheduleState !== "canceled" && scheduled > checked;
    // A follow-up may fail to reload; the core scan may not.
    if (!live && !PINNED.has(event.escrow)) continue;
    if (event.scheduleVerifiedAt !== checkedAt || event.scheduleSource !== "solana_rpc" ||
        !Number.isFinite(scheduled) ||
        (event.scheduleState !== "verified" && event.scheduleState !== "canceled")) return false;
    if (!live) continue;
    upcoming++;
    if (fresh(event)) priced++;
  }

  return run.upcomingPriced === priced &&
    meetsPriceTolerance(priced, upcoming) &&
    run.coingecko.status === (upcoming ? "ok" : "skipped");
}

// Delayed workflow starts use the actual UTC hour, not the scheduled minute.
export function refreshedThisHour(feed: Feed | undefined, now: number): boolean {
  if (!feed || !healthySnapshot(feed)) return false;
  const checked = Date.parse(feed.checkedAt);
  const hour = 3_600_000;
  return checked <= now && Math.floor(checked / hour) === Math.floor(now / hour);
}
