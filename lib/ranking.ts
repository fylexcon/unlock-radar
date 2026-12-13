import { formatUsd } from "../app/format";
import { isActiveWarning } from "./state";
import type { Market, RadarEvent } from "./types";
import { isThinPool } from "./watchlist";

export type RankedTokenGroup = {
  rank: number;
  mint: string;
  symbol: string;
  events: RadarEvent[];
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

// Group ranked escrows by token mint so each token occupies one row in the UI.
// Works for both grouped-by-mint snapshots (all escrows of a mint share a rank)
// and older per-escrow snapshots (where one mint could hold multiple ranks).
export function groupRankedEvents(events: RadarEvent[], referenceIso?: string): RankedTokenGroup[] {
  const byMint = new Map<string, RadarEvent[]>();
  for (const event of events) {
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
    const omitted = sorted.find(event => event.omitted)?.omitted;
    const totalEstimatedUsd = sorted.reduce((sum, event) => sum + (event.market?.estimatedUsd ?? 0),
      omitted?.estimatedUsd ?? 0);
    let earliestAt = omitted?.earliestAt ?? sorted[0].scheduledAt;
    for (const event of sorted) {
      if (Date.parse(event.scheduledAt) < Date.parse(earliestAt)) earliestAt = event.scheduledAt;
    }
    const market = sorted.find(event => event.market)?.market;
    const minRank = Math.min(...sorted.map(event => event.rank!));
    const warningCount = referenceIso
      ? sorted.filter(event => isActiveWarning(event, referenceIso)).length
      : sorted.filter(event => event.market?.warning === true).length;

    groups.push({
      rank: minRank,
      mint,
      symbol: sorted[0].symbol,
      events: sorted,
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
