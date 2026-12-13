import type { Feed, RefreshTrigger, RunRecord } from "./types";
import { MAX_RANKED_ESCROWS, rankedEscrowLimit, RANK_LIMIT, WATCHLIST, WEEK } from "./watchlist";

export const MAX_SNAPSHOT_AGE_MS = 3 * 60 * 60 * 1000;
// Hourly is claimed only from visible spacing. Scheduler runs closer than
// HOURLY_MIN_GAP_MS count once. The newest SCHEDULER_HOURLY_MIN_INTERVALS gaps
// between the remaining runs in the window must each be 45-75 minutes, and the
// newest scheduler run must be at most SCHEDULER_FRESH_MS old.
export const SCHEDULER_CADENCE_WINDOW_MS = 6 * 60 * 60 * 1000;
/** "Recent" scheduler runs are counted over the same window the copy names. */
export const RECENT_SCHEDULER_WINDOW_MS = SCHEDULER_CADENCE_WINDOW_MS;
export const HOURLY_MIN_GAP_MS = 45 * 60 * 1000;
export const HOURLY_MAX_GAP_MS = 75 * 60 * 1000;
export const SCHEDULER_HOURLY_MIN_INTERVALS = 2;
export const SCHEDULER_FRESH_MS = 90 * 60 * 1000;
const FUTURE_SKEW_MS = 60_000;

export type SchedulerState = "hourly" | "warming_up" | "stale" | "none";

export type SchedulerCadence = {
  state: SchedulerState;
  /** Scheduler runs in the last six hours, newest first, each counted as recorded. */
  recentRunTimes: string[];
  /** Gaps between consecutive recent scheduler runs, newest first. */
  recentGapsMs: number[];
  /** Consecutive 45-75 minute intervals ending at the newest scheduler run. */
  hourlyIntervals: number;
  newestSchedulerAt?: string;
  newestSchedulerAgeMs?: number;
};

export type TriggerCounts = {
  scheduler: number;
  githubSchedule: number;
  manual: number;
  total: number;
};

export type SchedulerSummary = {
  counts: TriggerCounts;
  /** Scheduler runs recorded in the last six hours (RECENT_SCHEDULER_WINDOW_MS). */
  recentSchedulerRuns: number;
  externalSchedulerActive: boolean;
  cadence: SchedulerCadence;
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

function formatSpan(ms: number): string {
  const safe = Math.max(0, ms);
  if (safe < 120_000) return `${Math.round(safe / 1000)} s`;
  if (safe < 120 * 60_000) return `${Math.round(safe / 60_000)} min`;
  const minutes = Math.round(safe / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function utcMinute(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * Reads the recorded scheduler runs. Hourly needs SCHEDULER_HOURLY_MIN_INTERVALS
 * consecutive 45-75 minute intervals inside the six-hour window, the last one
 * ending at the newest scheduler run (or a run under 45 minutes before it), and
 * that newest run at most SCHEDULER_FRESH_MS old. A run less than 45 minutes
 * after another never forms an interval with it, so close runs count once.
 */
export function schedulerCadence(history: RunRecord[], nowMs: number): SchedulerCadence {
  const runs = history
    .filter((entry) => entry.trigger === "scheduler")
    .map((entry) => ({ at: entry.at, ms: Date.parse(entry.at) }))
    .filter((run) => Number.isFinite(run.ms) && run.ms <= nowMs + FUTURE_SKEW_MS)
    .sort((a, b) => b.ms - a.ms);
  const newest = runs[0];
  const recent = runs.filter((run) => nowMs - run.ms <= RECENT_SCHEDULER_WINDOW_MS);
  const recentGapsMs = recent.slice(1).map((run, i) => recent[i].ms - run.ms);

  // chain[i]: the most consecutive hourly intervals ending at ascending[i].
  const ascending = [...recent].reverse();
  const chain = ascending.map(() => 0);
  for (let i = 0; i < ascending.length; i++) {
    for (let j = 0; j < i; j++) {
      const gap = ascending[i].ms - ascending[j].ms;
      if (gap >= HOURLY_MIN_GAP_MS && gap <= HOURLY_MAX_GAP_MS) chain[i] = Math.max(chain[i], chain[j] + 1);
    }
  }
  let hourlyIntervals = 0;
  if (newest && recent.length) {
    ascending.forEach((run, i) => {
      if (newest.ms - run.ms < HOURLY_MIN_GAP_MS) hourlyIntervals = Math.max(hourlyIntervals, chain[i]);
    });
  }

  const newestSchedulerAgeMs = newest ? Math.max(0, nowMs - newest.ms) : undefined;
  const state: SchedulerState = !newest ? "none"
    : !recent.length ? "stale"
    : hourlyIntervals >= SCHEDULER_HOURLY_MIN_INTERVALS && newestSchedulerAgeMs! <= SCHEDULER_FRESH_MS ? "hourly"
    : "warming_up";
  return {
    state,
    recentRunTimes: recent.map((run) => run.at),
    recentGapsMs,
    hourlyIntervals,
    ...(newest ? { newestSchedulerAt: newest.at, newestSchedulerAgeMs } : {}),
  };
}

const CACHED_NOTE = "The radar shows the snapshot time and labels a snapshot older than three hours as cached.";
const BACKUP_CRON = "GitHub’s backup cron (:07/:27/:47 UTC)";

export function summarizeScheduler(feed: Feed, nowMs: number): SchedulerSummary {
  const history = feed.runHistory ?? [];
  const counts: TriggerCounts = { scheduler: 0, githubSchedule: 0, manual: 0, total: history.length };
  const latestByTrigger: SchedulerSummary["latestByTrigger"] = {};
  const automatic: RunRecord[] = [];

  for (const entry of history) {
    if (entry.trigger === "scheduler") {
      counts.scheduler += 1;
      if (!latestByTrigger.scheduler) latestByTrigger.scheduler = entry;
    } else if (entry.trigger === "github-schedule") {
      counts.githubSchedule += 1;
      if (!latestByTrigger.githubSchedule) latestByTrigger.githubSchedule = entry;
    } else if (entry.trigger === "manual") {
      counts.manual += 1;
      if (!latestByTrigger.manual) latestByTrigger.manual = entry;
    }
    if (isAutomatic(entry.trigger)) automatic.push(entry);
  }

  const cadence = schedulerCadence(history, nowMs);
  const [latestAutomatic, previousAutomatic] = automatic;
  const base = {
    counts,
    recentSchedulerRuns: cadence.recentRunTimes.length,
    externalSchedulerActive: cadence.state === "hourly",
    cadence,
    latestAutomatic,
    previousAutomatic,
    latestByTrigger,
  };
  const ago = cadence.newestSchedulerAgeMs !== undefined ? formatSpan(cadence.newestSchedulerAgeMs) + " ago" : "";

  if (cadence.state === "hourly") {
    const runs = cadence.hourlyIntervals + 1;
    return {
      ...base,
      headline: "Runs hourly via external scheduler",
      detail:
        `Runs hourly via an external scheduler (workflow_dispatch with trigger=scheduler): ${runs} scheduler runs in a row, each 45–75 minutes after the previous (runs closer together count once), the latest ${ago}. ${BACKUP_CRON} is the fallback.`,
      faqAnswer:
        `The worker runs hourly via an external scheduler (workflow_dispatch with trigger=scheduler), confirmed by ${runs} scheduler runs in a row, each 45–75 minutes after the previous, with ${BACKUP_CRON} as fallback. ${CACHED_NOTE}`,
      badgeLabel: "Hourly via scheduler",
      badgeTone: "emerald",
    };
  }

  if (cadence.state === "warming_up") {
    const n = base.recentSchedulerRuns;
    const gaps = cadence.recentGapsMs.map(formatSpan);
    const spacing = gaps.length === 1 ? ` (${gaps[0]} apart)`
      : gaps.length > 1 ? ` (gaps, newest first: ${gaps.join(", ")})` : "";
    const observed =
      `${n} scheduler run${n === 1 ? "" : "s"} recorded in the last 6h${spacing}, the latest ${ago}.`;
    const rule = cadence.hourlyIntervals >= SCHEDULER_HOURLY_MIN_INTERVALS
      ? "Hourly runs were recorded, but hourly status also needs the latest scheduler run to be at most 90 minutes old."
      : "Hourly status is confirmed after three consecutive hourly runs (45–75 minutes apart)." +
        (cadence.hourlyIntervals === 1 ? " So far 2 runs in a row are hourly." : "");
    return {
      ...base,
      headline: "External scheduler warming up",
      detail: `External scheduler warming up: ${observed} ${rule} ${BACKUP_CRON} covers the gaps.`,
      faqAnswer:
        `The external scheduler (workflow_dispatch with trigger=scheduler) is warming up: ${observed} ${rule} Until then ${BACKUP_CRON} covers the gaps — check /status for recorded trigger counts. ${CACHED_NOTE}`,
      badgeLabel: "Scheduler warming up",
      badgeTone: "sky",
    };
  }

  if (cadence.state === "stale") {
    const latest = cadence.newestSchedulerAt
      ? ` The latest was recorded at ${utcMinute(cadence.newestSchedulerAt)} (${ago}).`
      : "";
    return {
      ...base,
      headline: "External scheduler idle",
      detail:
        `No external scheduler run has been recorded in the last 6 hours.${latest} ${BACKUP_CRON} and manual runs remain configured as fallbacks.`,
      faqAnswer:
        `The external scheduler (workflow_dispatch with trigger=scheduler) has not run in the last 6 hours.${latest} ${BACKUP_CRON} and manual runs remain configured — check /status for recorded trigger counts. Snapshots older than three hours are labeled cached.`,
      badgeLabel: counts.githubSchedule > 0 ? "GitHub backup cron" : "Manual runs",
      badgeTone: counts.githubSchedule > 0 ? "sky" : "slate",
    };
  }

  if (counts.githubSchedule > 0 && counts.manual > 0) {
    return {
      ...base,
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
      ...base,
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
      ...base,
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
    ...base,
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
