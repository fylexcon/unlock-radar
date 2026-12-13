import type { Feed, RefreshTrigger, RunRecord } from "./types";
import { MAX_RANKED_ESCROWS, rankedEscrowLimit, RANK_LIMIT, WATCHLIST, WEEK } from "./watchlist";

export const MAX_SNAPSHOT_AGE_MS = 3 * 60 * 60 * 1000;
export const RECENT_SCHEDULER_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Hourly is claimed only with a visible cadence: enough scheduler runs in a short window, the newest still fresh. */
export const SCHEDULER_CADENCE_WINDOW_MS = 6 * 60 * 60 * 1000;
export const SCHEDULER_CADENCE_MIN_RUNS = 3;
export const SCHEDULER_FRESH_MS = 2 * 60 * 60 * 1000;

export type TriggerCounts = {
  scheduler: number;
  githubSchedule: number;
  manual: number;
  total: number;
};

export type SchedulerSummary = {
  counts: TriggerCounts;
  recentSchedulerRuns: number;
  externalSchedulerActive: boolean;
  latestAutomatic?: RunRecord;
  previousAutomatic?: RunRecord;
  latestByTrigger: {
    scheduler?: RunRecord;
    githubSchedule?: RunRecord;
    manual?: RunRecord;
  };
  headline: string;
  detail: string;
  faqAnswer: string;
  badgeLabel: string;
  badgeTone: "emerald" | "sky" | "slate";
};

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

export function summarizeScheduler(feed: Feed, nowMs: number): SchedulerSummary {
  const history = feed.runHistory ?? [];
  const counts: TriggerCounts = { scheduler: 0, githubSchedule: 0, manual: 0, total: history.length };
  const latestByTrigger: SchedulerSummary["latestByTrigger"] = {};
  const automatic: RunRecord[] = [];
  let recentSchedulerRuns = 0;
  let cadenceRuns = 0;
  let newestSchedulerAgeMs = Infinity;

  for (const entry of history) {
    if (entry.trigger === "scheduler") {
      counts.scheduler += 1;
      if (!latestByTrigger.scheduler) latestByTrigger.scheduler = entry;
      const atMs = Date.parse(entry.at);
      if (Number.isFinite(atMs) && atMs <= nowMs + 60_000 && nowMs - atMs <= RECENT_SCHEDULER_WINDOW_MS) {
        recentSchedulerRuns += 1;
        const ageMs = Math.max(0, nowMs - atMs);
        if (ageMs <= SCHEDULER_CADENCE_WINDOW_MS) cadenceRuns += 1;
        newestSchedulerAgeMs = Math.min(newestSchedulerAgeMs, ageMs);
      }
    } else if (entry.trigger === "github-schedule") {
      counts.githubSchedule += 1;
      if (!latestByTrigger.githubSchedule) latestByTrigger.githubSchedule = entry;
    } else if (entry.trigger === "manual") {
      counts.manual += 1;
      if (!latestByTrigger.manual) latestByTrigger.manual = entry;
    }
    if (isAutomatic(entry.trigger)) automatic.push(entry);
  }

  const externalSchedulerActive =
    cadenceRuns >= SCHEDULER_CADENCE_MIN_RUNS && newestSchedulerAgeMs <= SCHEDULER_FRESH_MS;
  const [latestAutomatic, previousAutomatic] = automatic;

  if (externalSchedulerActive) {
    return {
      counts,
      recentSchedulerRuns,
      externalSchedulerActive: true,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Runs hourly via external scheduler",
      detail:
        "Runs hourly via an external scheduler (workflow_dispatch with trigger=scheduler), with GitHub’s backup cron (:07/:27/:47 UTC) as fallback.",
      faqAnswer:
        "The worker runs hourly via an external scheduler (workflow_dispatch with trigger=scheduler), with GitHub’s backup cron (:07/:27/:47 UTC) as fallback. The radar shows the snapshot time and labels a snapshot older than three hours as cached.",
      badgeLabel: "Hourly via scheduler",
      badgeTone: "emerald",
    };
  }

  if (recentSchedulerRuns > 0) {
    const detail = `The external scheduler triggered ${recentSchedulerRuns} run${recentSchedulerRuns === 1 ? "" : "s"} in the last 24 hours. Hourly cadence is not yet confirmed. GitHub’s backup cron is configured for :07/:27/:47 UTC.`;
    return {
      counts,
      recentSchedulerRuns,
      externalSchedulerActive: false,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Hourly scheduling is being connected",
      detail,
      faqAnswer: detail + " Snapshots older than three hours are labeled cached.",
      badgeLabel: "Cadence unconfirmed",
      badgeTone: "slate",
    };
  }

  if (counts.scheduler > 0) {
    return {
      counts,
      recentSchedulerRuns: 0,
      externalSchedulerActive: false,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Hourly scheduling is being connected",
      detail:
        "No external scheduler run has been recorded in the last 24 hours; hourly scheduling is being connected. Recent refreshes come from GitHub’s backup cron (:07/:27/:47 UTC) and manual runs.",
      faqAnswer:
        "Hourly external scheduling is being connected (no external scheduler run in the last 24 hours). Recent refreshes come from GitHub’s backup cron (:07/:27/:47 UTC) and manual runs — check /status for recorded trigger counts. Snapshots older than three hours are labeled cached.",
      badgeLabel: counts.githubSchedule > 0 ? "GitHub backup cron" : "Manual runs",
      badgeTone: counts.githubSchedule > 0 ? "sky" : "slate",
    };
  }

  if (counts.githubSchedule > 0 && counts.manual > 0) {
    return {
      counts,
      recentSchedulerRuns: 0,
      externalSchedulerActive: false,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Hourly scheduling is being connected",
      detail:
        "Hourly external scheduling is being connected. Recorded runs so far come from GitHub’s backup cron (:07/:27/:47 UTC) and manual runs.",
      faqAnswer:
        "Hourly external scheduling is being connected. Recorded runs so far come from GitHub’s backup cron (:07/:27/:47 UTC) and manual runs — check /status for exact counts. The radar shows the snapshot time and labels a snapshot older than three hours as cached.",
      badgeLabel: "GitHub cron + manual",
      badgeTone: "sky",
    };
  }

  if (counts.githubSchedule > 0) {
    return {
      counts,
      recentSchedulerRuns: 0,
      externalSchedulerActive: false,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Hourly scheduling is being connected",
      detail:
        "Hourly external scheduling is being connected. Recorded runs so far come from GitHub’s backup cron (:07/:27/:47 UTC).",
      faqAnswer:
        "Hourly external scheduling is being connected. Recorded runs so far come from GitHub’s backup cron (:07/:27/:47 UTC), with manual runs also supported — check /status for exact counts. The radar shows the snapshot time and labels a snapshot older than three hours as cached.",
      badgeLabel: "GitHub backup cron",
      badgeTone: "sky",
    };
  }

  if (counts.manual > 0) {
    return {
      counts,
      recentSchedulerRuns: 0,
      externalSchedulerActive: false,
      latestAutomatic,
      previousAutomatic,
      latestByTrigger,
      headline: "Hourly scheduling is being connected",
      detail:
        "Hourly external scheduling is being connected. Recorded runs so far are manual runs; GitHub’s backup cron (:07/:27/:47 UTC) is configured in the workflow.",
      faqAnswer:
        "Hourly external scheduling is being connected. Recorded runs so far are manual runs; GitHub’s backup cron (:07/:27/:47 UTC) is configured in the workflow — check /status for exact counts. The radar shows the snapshot time and labels a snapshot older than three hours as cached.",
      badgeLabel: "Manual runs only",
      badgeTone: "slate",
    };
  }

  return {
    counts,
    recentSchedulerRuns: 0,
    externalSchedulerActive: false,
    latestAutomatic,
    previousAutomatic,
    latestByTrigger,
    headline: "Hourly scheduling is being connected",
    detail:
      "Hourly external scheduling is being connected. No recorded runs appear in this snapshot yet; GitHub’s backup cron (:07/:27/:47 UTC) and manual runs are configured in the workflow.",
    faqAnswer:
      "Hourly external scheduling is being connected. GitHub’s backup cron (:07/:27/:47 UTC) and manual runs are configured in the workflow — check /status for recorded run counts. The radar shows the snapshot time and labels a snapshot older than three hours as cached.",
    badgeLabel: "No runs recorded",
    badgeTone: "slate",
  };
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
