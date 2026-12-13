import { test } from "node:test";
import assert from "node:assert/strict";
import { computeRunDecisions, resolveRunDecisions, summarizeRecordDecisions } from "../lib/decisions";
import type { Feed, RadarEvent } from "../lib/types";
import { assessMarket, eventFromSchedule } from "../lib/watchlist";

const checkedAt = "2026-12-13T10:00:00.000Z";
const soon = "2026-12-14T12:00:00.000Z";
const later = "2026-12-16T12:00:00.000Z";
const past = "2026-12-12T08:00:00.000Z";

function upcomingEvent(
  escrow: string,
  mint: string,
  symbol: string,
  amount: string,
  priceUsd: number,
  reserveUsd: number | null,
  volumeUsd: number | null,
  scheduledAt = later,
): RadarEvent {
  return {
    ...eventFromSchedule({ escrow, mint, symbol, scheduledAt, amount }),
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    scheduleVerifiedAt: checkedAt,
    marketState: "fresh",
    market: assessMarket(amount, { at: checkedAt, priceUsd, reserveUsd, volumeUsd }),
    evidenceState: "awaiting",
  };
}

test("computeRunDecisions accurately classifies found, rejected, warned, and pending follow-ups", () => {
  const events: RadarEvent[] = [
    // 1. tygary-like simultaneous group (5 x $435 = $2,175 vs $52.49 vol) -> 1 active warning (simultaneous group)
    ...Array.from({ length: 5 }, (_, i) =>
      upcomingEvent(`tygary-${i}`, "mint-tygary", "tygary", "435", 1, 25_000, 52.49, soon),
    ),
    // 2. Thin pool below $1,000 floor ($300, reserves $1,200) -> rejected belowThreshold + thinPool
    upcomingEvent("thin-small", "mint-thin-small", "TINY", "300", 1, 1_200, 10, later),
    // 3. Large liquid cliff ($2,000, reserves $100,000, vol $50,000) -> rejected withinMarketLimits
    upcomingEvent("liquid-ok", "mint-liquid", "LIQ", "2000", 1, 100_000, 50_000, later),
    // 4. Indeterminate ($2,000, missing reserves, high volume) -> indeterminate
    upcomingEvent("indet-1", "mint-indet", "INDET", "2000", 1, null, 50_000, later),
    // 5. Unpriced upcoming watch
    {
      ...eventFromSchedule({ escrow: "unpriced-1", mint: "mint-unp", symbol: "UNP", scheduledAt: later, amount: "500" }),
      scheduleState: "verified",
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
      marketState: "missing",
      evidenceState: "awaiting",
    },
    // 6. Canceled schedule
    {
      ...eventFromSchedule({ escrow: "canceled-1", mint: "mint-can", symbol: "CAN", scheduledAt: later, amount: "5000" }),
      scheduleState: "canceled",
      canceledAt: past,
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
    },
    // 7. Past cliff awaiting withdrawal
    {
      ...eventFromSchedule({ escrow: "past-await", mint: "mint-p1", symbol: "PAST1", scheduledAt: past, amount: "100" }),
      scheduleState: "verified",
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
      evidenceState: "awaiting",
    },
    // 8. Past cliff withdrawn, awaiting post-claim movement
    {
      ...eventFromSchedule({ escrow: "past-move", mint: "mint-p2", symbol: "PAST2", scheduledAt: past, amount: "100" }),
      scheduleState: "verified",
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
      withdrawal: { signature: "sig-w", at: "2026-12-12T08:05:00.000Z", amount: "100", tokenAccount: "ata-1" },
      evidenceState: "checked",
    },
    // 9. Past cliff with incomplete RPC history -> retry_history
    {
      ...eventFromSchedule({ escrow: "past-retry", mint: "mint-p3", symbol: "PAST3", scheduledAt: past, amount: "100" }),
      scheduleState: "verified",
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
      evidenceState: "incomplete_history",
    },
    // 10. Past cliff fully settled (both withdrawal and relock) -> NOT pending
    {
      ...eventFromSchedule({ escrow: "past-done", mint: "mint-p4", symbol: "DONE", scheduledAt: past, amount: "100" }),
      scheduleState: "verified",
      scheduleSource: "solana_rpc",
      scheduleVerifiedAt: checkedAt,
      withdrawal: { signature: "sig-w2", at: "2026-12-12T08:05:00.000Z", amount: "100", tokenAccount: "ata-2" },
      movement: { kind: "new_lock", signature: "sig-m2", at: "2026-12-12T09:00:00.000Z", amount: "100", destination: "esc-new" },
      evidenceState: "checked",
    },
  ];

  const ranking = {
    complete: true,
    candidates: 40,
    priced: 33,
    pricedTokens: 28,
    ranked: 25,
    rankedEscrows: 8,
    omittedEscrows: 2,
    marketCalls: 2,
  };

  const decisions = computeRunDecisions(events, checkedAt, ranking);
  assert.equal(decisions.candidatesFound, 40);
  assert.equal(decisions.pricedCandidates, 33);
  assert.equal(decisions.pricedTokens, 28);
  assert.equal(decisions.unpricedCandidates, 7);
  assert.equal(decisions.belowRankCutoffTokens, 3);
  assert.equal(decisions.omittedEscrows, 2);

  // 4 evaluated cliff groups: tygary (warn), TINY (below $1k + thin pool), LIQ (within limits), INDET (indeterminate)
  assert.equal(decisions.cliffGroupsEvaluated, 4);
  assert.equal(decisions.simultaneousGroups, 1);
  assert.equal(decisions.warningsActive, 1);
  assert.equal(decisions.belowThresholdGroups, 1);
  assert.equal(decisions.thinPoolBelowThresholdGroups, 1);
  assert.equal(decisions.thinPoolGroups, 1);
  assert.equal(decisions.withinMarketLimitsGroups, 1);
  assert.equal(decisions.indeterminateGroups, 1);
  assert.equal(decisions.unpricedWatches, 1);
  assert.equal(decisions.canceledSchedules, 1);

  assert.equal(decisions.warned.length, 1);
  assert.equal(decisions.warned[0].symbol, "tygary");
  assert.equal(decisions.warned[0].releaseCount, 5);
  assert.equal(decisions.warned[0].combinedEstimatedUsd, 2175);
  assert.match(decisions.warned[0].reason, /24h volume/);

  assert.equal(decisions.nextUpcomingSymbol, "tygary");
  assert.equal(decisions.nextUpcomingAt, soon);
  assert.equal(decisions.pendingFollowUps.awaitingClaim, 1);
  assert.equal(decisions.pendingFollowUps.awaitingMovement, 1);
  assert.equal(decisions.pendingFollowUps.retryHistory, 1);
  assert.equal(decisions.pendingFollowUps.items.length, 3);

  const compact = summarizeRecordDecisions(decisions);
  assert.equal(compact.warningsActive, 1);
  assert.deepEqual(compact.warnedSymbols, ["tygary"]);
  assert.equal(compact.pendingFollowUps, 3);
  assert.equal(compact.unpricedCandidates, 7);
});

test("resolveRunDecisions keeps legacy snapshots readable and refuses to invent decisions for fixtures or failed runs", () => {
  const source = { status: "ok", lastCheckedAt: checkedAt } as const;
  const legacyFeed: Feed = {
    mode: "live",
    checkedAt,
    events: [upcomingEvent("e1", "m1", "ALPHA", "2000", 1, 1000, 500, soon)],
    run: {
      runNumber: 5,
      checkedAt,
      newUpdates: 1,
      suppressedDuplicates: 0,
      watchlistTotal: 1,
      schedulesLoaded: 1,
      upcomingPriced: 1,
      solana: source,
      coingecko: source,
    },
  };

  // Older snapshot without run.decisions derives strictly from recorded events.
  const derived = resolveRunDecisions(legacyFeed);
  assert.ok(derived);
  assert.equal(derived.source, "derived");
  assert.equal(derived.decisions.warningsActive, 1);
  assert.equal(derived.decisions.candidatesFound, undefined);

  // Fixture fallback (runNumber 0) returns null rather than fabricating a run.
  const fixtureFeed: Feed = {
    ...legacyFeed,
    mode: "cached",
    run: { ...legacyFeed.run!, runNumber: 0 },
  };
  assert.equal(resolveRunDecisions(fixtureFeed), null);

  // Total-outage failed run returns null rather than fabricating new decisions.
  const failedFeed: Feed = {
    ...legacyFeed,
    mode: "cached",
    run: { ...legacyFeed.run!, schedulesLoaded: 0, upcomingPriced: 0 },
  };
  assert.equal(resolveRunDecisions(failedFeed), null);
});
