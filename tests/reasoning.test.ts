import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCliffGroupThresholds, assessMarket, eventFromSchedule } from "../lib/watchlist";
import { groupSimultaneousCliffs } from "../lib/ranking";
import { featuredReasoning, groupInput, reasonAbout, recipientHistory, verdictCounts } from "../lib/reasoning";
import type { RadarEvent } from "../lib/types";

const checkedAt = "2026-12-13T10:00:00.000Z";
const soon = "2026-12-14T12:00:00.000Z";

function upcoming(escrow: string, symbol: string, amount: string, reserveUsd: number | null, volumeUsd: number | null, scheduledAt = soon): RadarEvent {
  return {
    ...eventFromSchedule({ escrow, mint: `mint-${symbol}`, symbol, scheduledAt, amount }),
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    scheduleVerifiedAt: checkedAt,
    marketState: "fresh",
    market: assessMarket(amount, { at: checkedAt, priceUsd: 1, reserveUsd, volumeUsd }),
    evidenceState: "awaiting",
  };
}

function decide(events: RadarEvent[]) {
  const graded = applyCliffGroupThresholds(events);
  const groups = groupSimultaneousCliffs(graded, checkedAt);
  return groups.map(group => reasonAbout(groupInput(group), graded, checkedAt));
}

test("an alert names the liquidity line it crossed with the real ratio", () => {
  const [r] = decide([upcoming("a", "STREAM", "17657", 407_901, 990)]);
  assert.equal(r.verdict, "alert");
  assert.match(r.reason, /^STREAM releases \$17,657 at 14 Dec · 12:00 UTC\. That is 17\.8× its 24h volume, so the agent raises a market warning\./);
  assert.doesNotMatch(r.reason, /DEX reserves/);
  assert.equal(r.checks.find(c => c.id === "volume")?.result, "hit");
  assert.equal(r.checks.find(c => c.id === "reserves")?.result, "clear");
  // One test fired far past its line, the other stayed under: still high confidence.
  assert.equal(r.confidence, "high");
});

test("both legs firing gives high confidence; one close leg gives medium", () => {
  const [both] = decide([upcoming("b", "GGT", "2623", 2_548, 5.18)]);
  assert.equal(both.verdict, "alert");
  assert.equal(both.confidence, "high");
  assert.match(both.reason, /The pool is thin/);
  const [one] = decide([upcoming("c", "TOKEN", "1483", 1_651, 20_178)]);
  assert.equal(one.verdict, "alert");
  assert.equal(one.confidence, "medium");
});

test("below the size floor the agent skips with high confidence whatever the pool", () => {
  const [r] = decide([upcoming("d", "TINY", "300", 1_200, 10)]);
  assert.equal(r.verdict, "skip");
  assert.equal(r.confidence, "high");
  assert.match(r.reason, /under the \$1,000 floor/);
});

test("a skip close to a line is flagged as low confidence and re-checked next run", () => {
  const [r] = decide([upcoming("e", "NEAR", "4500", 10_000, 100_000)]);
  assert.equal(r.verdict, "skip");
  assert.equal(r.confidence, "low");
  assert.match(r.confidenceWhy, /Close to a line \(90% of the way\)/);
  assert.match(r.next, /Re-price on the next hourly run/);
});

test("missing liquidity data is a hold, never a guess", () => {
  const [r] = decide([upcoming("f", "GHOST", "5000", null, null)]);
  assert.equal(r.verdict, "hold");
  assert.equal(r.confidence, "low");
  assert.ok(r.checks.some(c => c.result === "unknown"));
});

test("same-time releases are reasoned about as one combined amount", () => {
  const events = Array.from({ length: 5 }, (_, i) => upcoming(`t-${i}`, "tygary", "435", 25_000, 52.49));
  const [r] = decide(events);
  assert.match(r.reason, /\$2,175 across 5 same-time releases/);
  assert.equal(r.verdict, "alert");
});

test("recipient history reads the last claimed cliff for the same mint", () => {
  const past: RadarEvent = {
    ...upcoming("p", "STREAM", "1000", 1, 1, "2026-12-01T12:00:00.000Z"),
    withdrawal: { signature: "sig1", at: "2026-12-01T14:30:00.000Z", amount: "1000", tokenAccount: "acct" },
    movement: { signature: "sig2", at: "2026-12-01T15:00:00.000Z", amount: "900", kind: "new_lock", destination: "dest" },
  };
  const line = recipientHistory("mint-STREAM", "STREAM", [past], checkedAt);
  assert.match(line ?? "", /claimed 2h 30m later and the first outgoing transaction relocked tokens/);
  assert.equal(recipientHistory("mint-other", "X", [past], checkedAt), null);
});

test("featured reasoning lists every alert first, then the skips nearest a line", () => {
  const events = applyCliffGroupThresholds([
    upcoming("a", "STREAM", "17657", 407_901, 990),
    upcoming("e", "NEAR", "4500", 10_000, 100_000),
    upcoming("g", "SAFE", "2000", 1_000_000, 1_000_000),
    upcoming("d", "TINY", "300", 1_200, 10),
  ]);
  const groups = groupSimultaneousCliffs(events, checkedAt);
  const featured = featuredReasoning(groups, events, checkedAt, 1);
  assert.deepEqual(featured.map(r => r.symbol), ["STREAM", "NEAR"]);
  assert.deepEqual(verdictCounts(groups, events, checkedAt), { alert: 1, hold: 0, skip: 3, high: 3, medium: 0, low: 1 });
});

test("each verdict names the market change that would flip it, from the same numbers", () => {
  const [alert] = decide([upcoming("f", "STREAM", "17657", 407_901, 990)]);
  assert.equal(alert.boundary, "With the price unchanged, the warning clears only if 24h volume rose above $17,657.");
  const [both] = decide([upcoming("g", "GGT", "2623", 2_548, 5.18)]);
  assert.match(both.boundary ?? "", /24h volume rose above \$2,623 and DEX reserves rose above \$5,246/);
  const [skip] = decide([upcoming("h", "NEAR", "4500", 10_000, 100_000)]);
  assert.equal(skip.boundary, "With the price unchanged, it becomes a warning if 24h volume fell to $4,500 or DEX reserves fell to $9,000.");
  const [tiny] = decide([upcoming("i", "TINY", "300", 1_200, 10)]);
  assert.match(tiny.boundary ?? "", /price would have to rise about 3\.3× before this release reaches the \$1,000 floor/);
  const [hold] = decide([upcoming("j", "HOLD", "5000", null, null)]);
  assert.equal(hold.verdict, "hold");
  assert.equal(hold.boundary, null);
});

test("the trend compares the distance to the line with the oldest recorded run that saw the cliff", () => {
  const events = applyCliffGroupThresholds([upcoming("k", "NEAR", "4500", 10_000, 100_000)]);
  const [group] = groupSimultaneousCliffs(events, checkedAt);
  const run = (at: string, pressure: number, verdict: "alert" | "skip") => ({
    at, trigger: "scheduler" as const, status: "healthy" as const, newUpdates: 0, suppressedDuplicates: 0,
    decisions: {
      cliffGroupsEvaluated: 1, belowThresholdGroups: 0, withinMarketLimitsGroups: 1, indeterminateGroups: 0,
      thinPoolGroups: 0, warningsActive: 0, warnedSymbols: [], pendingFollowUps: 0,
      lines: [{ key: group.key, symbol: "NEAR", verdict, pressure }],
    },
  });
  const history = [run("2026-12-13T09:00:00.000Z", 0.7, "skip"), run("2026-12-13T04:00:00.000Z", 0.41, "skip")];
  const r = reasonAbout(groupInput(group), events, checkedAt, history);
  assert.equal(r.trend, "Moved from 41% to 90% of its line over the last 6h (2 recorded runs), toward a warning.");
  const flipped = reasonAbout(groupInput(group), events, checkedAt, [run("2026-12-13T09:00:00.000Z", 1.3, "alert")]);
  assert.match(flipped.trend ?? "", /away from a warning, turning an alert into a skip\.$/);
  assert.equal(reasonAbout(groupInput(group), events, checkedAt).trend, null);
});
