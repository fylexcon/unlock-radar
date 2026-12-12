import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { formatLiquidityLine, groupRankedEvents } from "../lib/ranking";
import type { Feed, RadarEvent } from "../lib/types";
import { assessMarket, isThinPool, THIN_POOL_RESERVE_USD } from "../lib/watchlist";

const at = "2026-12-12T21:24:40.272Z";
const later = "2026-12-15T12:00:00.000Z";
const sooner = "2026-12-14T08:00:00.000Z";

function makeEvent(
  escrow: string,
  mint: string,
  symbol: string,
  rank: number,
  amount: string,
  priceUsd: number,
  reserveUsd: number | null,
  volumeUsd: number | null,
  scheduledAt = later,
  legacy = false,
): RadarEvent {
  const market = assessMarket(amount, { at, priceUsd, reserveUsd, volumeUsd });
  if (legacy) delete market.thinPool;
  return {
    id: `${escrow}:${scheduledAt}`,
    symbol,
    mint,
    escrow,
    scheduledAt,
    amount,
    rank,
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    scheduleVerifiedAt: at,
    market,
    marketState: "fresh",
  };
}

test("groupRankedEvents collapses repeated mints, sums USD values, and preserves individual escrows", () => {
  const events: RadarEvent[] = [
    makeEvent("e1", "mint-a", "ALPHA", 1, "100", 50, 20_000, 10_000, later), // $5,000
    makeEvent("e2", "mint-b", "UAV", 2, "500", 4, 8_644, 1_322, later),      // $2,000
    makeEvent("e3", "mint-b", "UAV", 2, "400", 4, 8_644, 1_322, sooner),     // $1,600
    makeEvent("e4", "mint-c", "BORN", 3, "1000", 1.33, 550.01, 0.41, later), // $1,330 (thin pool + warning)
  ];

  const groups = groupRankedEvents(events, at);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].symbol, "ALPHA");
  assert.equal(groups[0].events.length, 1);
  assert.equal(groups[0].thinPool, false);

  assert.equal(groups[1].symbol, "UAV");
  assert.equal(groups[1].rank, 2);
  assert.equal(groups[1].events.length, 2);
  assert.equal(groups[1].totalEstimatedUsd, 3600);
  assert.equal(groups[1].earliestAt, sooner);
  assert.equal(groups[1].warningCount, 2);
  assert.equal(groups[1].thinPool, false);

  assert.equal(groups[2].symbol, "BORN");
  assert.equal(groups[2].rank, 3);
  assert.equal(groups[2].warningCount, 1);
  assert.equal(groups[2].thinPool, true);
  assert.equal(formatLiquidityLine(groups[2].market), "Reserves $550.01 · 24h vol $0.4100");
});

test("thin pool threshold requires known reserves below THIN_POOL_RESERVE_USD and works on legacy snapshots", () => {
  assert.equal(THIN_POOL_RESERVE_USD, 5_000);
  assert.equal(isThinPool({ reserveUsd: 4999.99 }), true);
  assert.equal(isThinPool({ reserveUsd: 0 }), true);
  assert.equal(isThinPool({ reserveUsd: 5000 }), false);
  assert.equal(isThinPool({ reserveUsd: null }), false);
  assert.equal(isThinPool(undefined), false);

  // Legacy ungrouped feed: same mint spread across scattered ranks, without thinPool field.
  const legacyEvents: RadarEvent[] = [
    makeEvent("e1", "mint-a", "BABOON", 1, "100", 44, 13_617, 19_657, later, true), // $4,400
    makeEvent("e2", "mint-uav", "UAV", 2, "500", 4, 8_644, 1_322, later, true),    // $2,000
    makeEvent("e3", "mint-uav", "UAV", 5, "500", 4, 8_644, 1_322, sooner, true),   // $2,000
    makeEvent("e4", "mint-uav", "UAV", 8, "400", 4, 8_644, 1_322, later, true),    // $1,600 (sum $5,600 > $4,400!)
    makeEvent("e5", "mint-born", "BORN", 9, "1000", 1.33, 550.01, 0.41, later, true),
  ];

  const groups = groupRankedEvents(legacyEvents, at);
  assert.deepEqual(groups.map(g => [g.rank, g.symbol, g.events.length, g.thinPool]), [
    [1, "UAV", 3, false],
    [2, "BABOON", 1, false],
    [3, "BORN", 1, true],
  ]);
});

const samplePath = path.resolve(__dirname, "..", ".radar", "solana-geckoterminal-sample.json");

test("local validation sample groups repeated mints (murph, UAV, Buttcoin) and flags BORN as thin pool", {
  skip: existsSync(samplePath) ? false : "local validation sample not present",
}, () => {
  const sample = JSON.parse(readFileSync(samplePath, "utf8")) as Feed;
  const groups = groupRankedEvents(sample.events, sample.checkedAt);
  assert.equal(groups.length, 20);
  const murph = groups.find(g => g.symbol === "murph")!;
  const uav = groups.find(g => g.symbol === "UAV")!;
  const born = groups.find(g => g.symbol === "BORN")!;
  assert.equal(murph.events.length, 3);
  assert.equal(uav.events.length, 3);
  assert.equal(born.thinPool, true);
  assert.equal(born.warningCount, 1);
  // Every mint appears at most once in the grouped ranking.
  assert.equal(new Set(groups.map(g => g.mint)).size, groups.length);
});
