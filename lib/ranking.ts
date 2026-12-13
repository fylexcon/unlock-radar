import { formatUsd } from "../app/format";
import { isActiveWarning } from "./state";
import type { Market, RadarEvent } from "./types";
import { addDecimalStrings, applyCliffGroupThresholds, cliffGroupKey, isThinPool } from "./watchlist";

export type CliffGroup = {
  key: string;
  mint: string;
  symbol: string;
  scheduledAt: string;
  events: RadarEvent[];
  primary: RadarEvent;
  releaseCount: number;
  omittedInGroup: number;
  combinedAmount: string;
  combinedEstimatedUsd: number;
  market?: Market;
  activeWarning: boolean;
  thinPool: boolean;
};

export type RankedTokenGroup = {
  rank: number;
  mint: string;
  symbol: string;
  events: RadarEvent[];
  cliffGroups: CliffGroup[];
  omittedEscrows: number;
  earliestAt: string;
  totalEstimatedUsd: number;
  market?: Market;
  thinPool: boolean;
  warningCount: number;
};

export function formatLiquidityLine(market?: Market): string {
  if (!market) return "Liquidity unavailable";
  const reserves = market.reserveUsd === null ? "Reserves unavailable" : `Reserves ${formatUsd(market.reserveUsd)}`;
  const volume = market.volumeUsd === null ? "24h vol unavailable" : `24h vol ${formatUsd(market.volumeUsd)}`;
  return `${reserves} · ${volume}`;
}

export function formatSimultaneousCliffLabel(releaseCount: number, combinedEstimatedUsd: number): string {
  return `${releaseCount} releases at the same time · ${formatUsd(combinedEstimatedUsd)} combined`;
}

// Group releases sharing (mint, scheduledAt) into one cliff event before display
// or warning counts. Canceled schedules and unpriced past-cliff receipts stay
// separate so each individual on-chain settlement or cancellation remains clear.
export function groupSimultaneousCliffs(events: RadarEvent[], referenceIso?: string): CliffGroup[] {
  const normalized = applyCliffGroupThresholds(events);
  const refMs = referenceIso ? Date.parse(referenceIso) : Number.NaN;
  const buckets = new Map<string, RadarEvent[]>();

  for (const event of normalized) {
    const schedMs = Date.parse(event.scheduledAt);
    const isPastWithoutMarket = !event.market && !Number.isNaN(refMs) && !Number.isNaN(schedMs) && schedMs <= refMs;
    const key =
      event.scheduleState === "canceled" || isPastWithoutMarket
        ? `${cliffGroupKey(event.mint, event.scheduledAt)}:${event.id}`
        : cliffGroupKey(event.mint, event.scheduledAt);
    const list = buckets.get(key);
    if (list) list.push(event);
    else buckets.set(key, [event]);
  }

  const groups: CliffGroup[] = [];
  for (const [key, list] of buckets) {
    const sorted = [...list].sort(
      (a, b) =>
        (b.market?.estimatedUsd ?? 0) - (a.market?.estimatedUsd ?? 0) ||
        Number(b.amount) - Number(a.amount) ||
        a.id.localeCompare(b.id),
    );
    const primary = sorted[0];
    const market = sorted.find((event) => event.market)?.market;
    const sumPublishedUsd = sorted.reduce((sum, event) => sum + (event.market?.estimatedUsd ?? 0), 0);
    const releaseCount = Math.max(sorted.length, market?.groupCount ?? sorted.length);
    const omittedInGroup = Math.max(0, releaseCount - sorted.length);
    const combinedEstimatedUsd =
      market?.groupEstimatedUsd !== undefined && releaseCount > 1
        ? market.groupEstimatedUsd
        : sumPublishedUsd;
    const combinedAmount = addDecimalStrings(sorted.map((event) => event.amount));
    const activeWarning = referenceIso
      ? sorted.some((event) => isActiveWarning(event, referenceIso))
      : sorted.some((event) => event.market?.warning === true);

    groups.push({
      key,
      mint: primary.mint,
      symbol: primary.symbol,
      scheduledAt: primary.scheduledAt,
      events: sorted,
      primary,
      releaseCount,
      omittedInGroup,
      combinedAmount,
      combinedEstimatedUsd,
      market,
      activeWarning,
      thinPool: isThinPool(market),
    });
  }

  return groups;
}

// Group ranked escrows by token mint so each token occupies one row in the UI.
// Works for both grouped-by-mint snapshots (all escrows of a mint share a rank)
// and older per-escrow snapshots (where one mint could hold multiple ranks).
export function groupRankedEvents(events: RadarEvent[], referenceIso?: string): RankedTokenGroup[] {
  const normalized = applyCliffGroupThresholds(events);
  const byMint = new Map<string, RadarEvent[]>();
  for (const event of normalized) {
    if (event.rank === undefined) continue;
    const list = byMint.get(event.mint);
    if (list) list.push(event);
    else byMint.set(event.mint, [event]);
  }

  const groups: RankedTokenGroup[] = [];
  for (const [mint, list] of byMint) {
    const sorted = [...list].sort(
      (a, b) =>
        (b.market?.estimatedUsd ?? 0) - (a.market?.estimatedUsd ?? 0) ||
        Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) ||
        a.id.localeCompare(b.id),
    );
    const cliffGroups = groupSimultaneousCliffs(sorted, referenceIso).sort(
      (a, b) =>
        Number(b.activeWarning) - Number(a.activeWarning) ||
        b.combinedEstimatedUsd - a.combinedEstimatedUsd ||
        Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) ||
        a.key.localeCompare(b.key),
    );
    const omitted = sorted.find(event => event.omitted)?.omitted;
    const totalEstimatedUsd = sorted.reduce((sum, event) => sum + (event.market?.estimatedUsd ?? 0),
      omitted?.estimatedUsd ?? 0);
    let earliestAt = omitted?.earliestAt ?? sorted[0].scheduledAt;
    for (const event of sorted) {
      if (Date.parse(event.scheduledAt) < Date.parse(earliestAt)) earliestAt = event.scheduledAt;
    }
    const market = sorted.find(event => event.market)?.market;
    const minRank = Math.min(...sorted.map(event => event.rank!));
    const warningCount = cliffGroups.filter((group) => group.activeWarning).length;

    groups.push({
      rank: minRank,
      mint,
      symbol: sorted[0].symbol,
      events: sorted,
      cliffGroups,
      omittedEscrows: omitted?.count ?? 0,
      earliestAt,
      totalEstimatedUsd,
      market,
      thinPool: isThinPool(market),
      warningCount,
    });
  }

  // On grouped snapshots all escrows of a mint share a single contiguous rank (1..N)
  // already ordered by totalEstimatedUsd desc. On legacy ungrouped snapshots where one
  // mint held scattered ranks, re-sort by combined USD so row totals stay descending.
  const sharedRanks = groups.every(group => group.events.every(event => event.rank === group.rank));
  groups.sort((a, b) =>
    sharedRanks
      ? a.rank - b.rank || b.totalEstimatedUsd - a.totalEstimatedUsd || a.mint.localeCompare(b.mint)
      : b.totalEstimatedUsd - a.totalEstimatedUsd || a.rank - b.rank || a.mint.localeCompare(b.mint),
  );

  return groups.map((group, index) => ({ ...group, rank: index + 1 }));
}
