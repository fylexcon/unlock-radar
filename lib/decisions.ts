import { groupSimultaneousCliffs } from "./ranking";
import type {
  DecisionFollowUpItem,
  DecisionWarningItem,
  Feed,
  Market,
  RadarEvent,
  RunDecisions,
  RunRecordDecisions,
  RunSummary,
} from "./types";
import { MIN_WARNING_USD } from "./watchlist";
import { groupInput, reasonAbout } from "./reasoning";

const MAX_WARNED_ITEMS = 10;
const MAX_FOLLOW_UP_ITEMS = 8;
const MAX_RECORD_SYMBOLS = 8;

function formatWarningReason(market?: Market): string {
  if (!market) return "Exceeded warning threshold";
  if (market.reserveLeg === "triggered" && market.volumeLeg === "triggered") {
    return "≥ 0.50× reserves and ≥ 1.00× 24h vol";
  }
  if (market.reserveLeg === "triggered") return "≥ 0.50× DEX reserves";
  if (market.volumeLeg === "triggered") return "≥ 1.00× 24h volume";
  return "Exceeded warning threshold";
}

export function computeRunDecisions(
  events: RadarEvent[],
  referenceIso: string,
  ranking?: RunSummary["ranking"],
): RunDecisions {
  const refMs = Date.parse(referenceIso);
  const cliffGroups = groupSimultaneousCliffs(events, referenceIso);

  let cliffGroupsEvaluated = 0;
  let simultaneousGroups = 0;
  let belowThresholdGroups = 0;
  let withinMarketLimitsGroups = 0;
  let indeterminateGroups = 0;
  let thinPoolGroups = 0;
  let thinPoolBelowThresholdGroups = 0;
  let warningsActive = 0;
  const warned: DecisionWarningItem[] = [];

  for (const group of cliffGroups) {
    const schedMs = Date.parse(group.scheduledAt);
    const isUpcoming = Number.isFinite(refMs) && Number.isFinite(schedMs) && schedMs > refMs;
    if (!isUpcoming) continue;
    if (group.primary.scheduleState !== "verified" || group.primary.marketState !== "fresh" || !group.market) {
      continue;
    }

    cliffGroupsEvaluated += 1;
    if (group.releaseCount > 1) simultaneousGroups += 1;
    if (group.thinPool) thinPoolGroups += 1;

    if (group.activeWarning) {
      warningsActive += 1;
      warned.push({
        symbol: group.symbol,
        mint: group.mint,
        scheduledAt: group.scheduledAt,
        releaseCount: group.releaseCount,
        combinedEstimatedUsd: group.combinedEstimatedUsd,
        thinPool: group.thinPool,
        reason: group.primary.scheduleState === "verified"
          ? reasonAbout(groupInput(group), events, referenceIso).reason
          : formatWarningReason(group.market),
      });
    } else if (group.combinedEstimatedUsd < MIN_WARNING_USD) {
      belowThresholdGroups += 1;
      if (group.thinPool) thinPoolBelowThresholdGroups += 1;
    } else if (group.market.warningStatus === "indeterminate") {
      indeterminateGroups += 1;
    } else {
      withinMarketLimitsGroups += 1;
    }
  }

  warned.sort(
    (a, b) =>
      b.combinedEstimatedUsd - a.combinedEstimatedUsd ||
      Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) ||
      a.mint.localeCompare(b.mint),
  );

  let unpricedWatches = 0;
  let canceledSchedules = 0;
  let nextUpcomingAt: string | undefined;
  let nextUpcomingSymbol: string | undefined;
  let nextUpcomingMs = Infinity;

  let awaitingClaim = 0;
  let awaitingMovement = 0;
  let retryHistory = 0;
  const followUpItems: DecisionFollowUpItem[] = [];

  for (const event of events) {
    if (event.scheduleState === "canceled") {
      canceledSchedules += 1;
      continue;
    }
    const schedMs = Date.parse(event.scheduledAt);
    if (!Number.isFinite(refMs) || !Number.isFinite(schedMs)) continue;

    if (schedMs > refMs) {
      if (event.marketState !== "fresh" || !event.market) {
        unpricedWatches += 1;
      }
      if (schedMs < nextUpcomingMs) {
        nextUpcomingMs = schedMs;
        nextUpcomingAt = event.scheduledAt;
        nextUpcomingSymbol = event.symbol;
      }
      continue;
    }

    // Past-cliff event: only count as pending if final movement is not yet verified.
    if (event.movement) continue;

    let stage: DecisionFollowUpItem["stage"];
    if (event.evidenceState === "incomplete_history" || event.evidenceState === "unavailable") {
      retryHistory += 1;
      stage = "retry_history";
    } else if (!event.withdrawal) {
      awaitingClaim += 1;
      stage = "awaiting_claim";
    } else {
      awaitingMovement += 1;
      stage = "awaiting_movement";
    }

    followUpItems.push({
      symbol: event.symbol,
      escrow: event.escrow,
      scheduledAt: event.scheduledAt,
      stage,
    });
  }

  followUpItems.sort(
    (a, b) =>
      Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt) || a.escrow.localeCompare(b.escrow),
  );

  const candidatesFound = ranking ? ranking.candidates : undefined;
  const pricedCandidates = ranking ? ranking.priced : undefined;
  const pricedTokens = ranking?.pricedTokens;
  const unpricedCandidates =
    ranking !== undefined ? Math.max(0, ranking.candidates - ranking.priced) : undefined;
  const belowRankCutoffTokens =
    ranking?.pricedTokens !== undefined ? Math.max(0, ranking.pricedTokens - ranking.ranked) : undefined;
  const omittedEscrows =
    ranking?.omittedEscrows ??
    events.reduce((sum, event) => sum + (event.omitted?.count ?? 0), 0);

  return {
    ...(candidatesFound !== undefined ? { candidatesFound } : {}),
    ...(pricedCandidates !== undefined ? { pricedCandidates } : {}),
    ...(pricedTokens !== undefined ? { pricedTokens } : {}),
    cliffGroupsEvaluated,
    simultaneousGroups,
    ...(unpricedCandidates !== undefined ? { unpricedCandidates } : {}),
    unpricedWatches,
    ...(belowRankCutoffTokens !== undefined ? { belowRankCutoffTokens } : {}),
    belowThresholdGroups,
    withinMarketLimitsGroups,
    indeterminateGroups,
    thinPoolGroups,
    thinPoolBelowThresholdGroups,
    canceledSchedules,
    omittedEscrows,
    warningsActive,
    warned: warned.slice(0, MAX_WARNED_ITEMS),
    ...(nextUpcomingAt ? { nextUpcomingAt, nextUpcomingSymbol } : {}),
    pendingFollowUps: {
      awaitingClaim,
      awaitingMovement,
      retryHistory,
      items: followUpItems.slice(0, MAX_FOLLOW_UP_ITEMS),
    },
  };
}

export function summarizeRecordDecisions(decisions: RunDecisions): RunRecordDecisions {
  const uniqueWarnedSymbols = [...new Set(decisions.warned.map((item) => item.symbol))].slice(
    0,
    MAX_RECORD_SYMBOLS,
  );
  return {
    ...(decisions.candidatesFound !== undefined ? { candidatesFound: decisions.candidatesFound } : {}),
    ...(decisions.unpricedCandidates !== undefined ? { unpricedCandidates: decisions.unpricedCandidates } : {}),
    cliffGroupsEvaluated: decisions.cliffGroupsEvaluated,
    belowThresholdGroups: decisions.belowThresholdGroups,
    withinMarketLimitsGroups: decisions.withinMarketLimitsGroups,
    indeterminateGroups: decisions.indeterminateGroups,
    thinPoolGroups: decisions.thinPoolGroups,
    warningsActive: decisions.warningsActive,
    warnedSymbols: uniqueWarnedSymbols,
    warnedReasons: decisions.warned.slice(0, MAX_RECORD_SYMBOLS).map((item) => item.reason),
    pendingFollowUps:
      decisions.pendingFollowUps.awaitingClaim +
      decisions.pendingFollowUps.awaitingMovement +
      decisions.pendingFollowUps.retryHistory,
  };
}

export function resolveRunDecisions(
  feed: Feed,
): { decisions: RunDecisions; source: "recorded" | "derived" } | null {
  if (!feed.run || feed.run.runNumber === 0) return null;
  if (feed.mode === "cached" && feed.run.schedulesLoaded === 0 && feed.run.upcomingPriced === 0) {
    return null;
  }
  if (feed.run.decisions) {
    return { decisions: feed.run.decisions, source: "recorded" };
  }
  return {
    decisions: computeRunDecisions(feed.events, feed.checkedAt, feed.run.ranking),
    source: "derived",
  };
}

/** Warnings that appeared or cleared between two consecutive recorded runs. */
export function warningChanges(current?: RunRecordDecisions, previous?: RunRecordDecisions) {
  if (!current || !previous) return null;
  const before = new Set(previous.warnedSymbols);
  const after = new Set(current.warnedSymbols);
  return {
    added: current.warnedSymbols.filter((symbol) => !before.has(symbol)),
    cleared: previous.warnedSymbols.filter((symbol) => !after.has(symbol)),
  };
}
