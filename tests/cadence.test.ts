import { test } from "node:test";
import assert from "node:assert/strict";
import { assessMarket, DOGE, NEET, eventFromSchedule } from "../lib/watchlist";
import dogeMarket from "../fixtures/doge-market.json";
import type { Feed } from "../lib/types";
import { refreshTrigger, refreshedThisHour, shouldSkipRefresh, snapshotMode } from "../lib/cadence";

const now = Date.parse("2026-12-11T21:47:00Z");
const checkedAt = "2026-12-11T21:07:00Z";
const ok = { status: "ok", lastCheckedAt: checkedAt } as const;
const run = {
  runNumber: 1, checkedAt, newUpdates: 0, suppressedDuplicates: 0, watchlistTotal: 2,
  schedulesLoaded: 2, upcomingPriced: 1, solana: ok, coingecko: ok,
};
function snapshot(at: string): Feed {
  const verified = {
    scheduleSource: "solana_rpc", scheduleState: "verified", scheduleVerifiedAt: at,
    evidenceState: "awaiting",
  } as const;
  const source = { ...ok, lastCheckedAt: at, lastOkAt: at };
  return {
    mode: "live", checkedAt: at, lastAttemptAt: at,
    events: [
      { ...eventFromSchedule(DOGE), ...verified, marketState: "fresh",
        market: assessMarket(DOGE.amount, { ...dogeMarket, at }) },
      { ...eventFromSchedule(NEET), ...verified },
    ],
    run: { ...run, checkedAt: at, solana: source, coingecko: source },
  };
}
const live = snapshot(checkedAt);

test("both automatic triggers share the UTC guard and manual dispatch always runs", () => {
  for (const source of ["github-schedule", "scheduler"] as const) {
    assert.equal(refreshTrigger(source), source);
    assert.equal(shouldSkipRefresh(live, now, source), true);
    assert.equal(shouldSkipRefresh(live, now + 3_600_000, source), false);
    assert.equal(shouldSkipRefresh({ ...live, mode: "cached" }, now, source), false);
    assert.equal(shouldSkipRefresh({ ...live, run: { ...run, schedulesLoaded: 1 } }, now, source), false);
    assert.equal(shouldSkipRefresh(undefined, now, source), false);
  }
  assert.equal(refreshTrigger(""), "manual");
  assert.equal(shouldSkipRefresh(live, now, refreshTrigger("manual")), false);
  assert.throws(() => refreshTrigger("unexpected"), /Unknown refresh trigger/);
});

test("the live label expires strictly after three hours and cannot promote a cached feed", () => {
  const limit = Date.parse(checkedAt) + 3 * 3_600_000;
  assert.equal(snapshotMode(live, limit), "live");
  assert.equal(snapshotMode(live, limit + 1), "cached");
  assert.equal(snapshotMode({ ...live, mode: "cached" }, now), "cached");
  assert.equal(snapshotMode({ ...live, mode: "replay" }, limit + 1), "replay");
});

test("degraded or unverifiable runs cannot block recovery", () => {
  assert.equal(refreshedThisHour({ ...live, run: undefined }, now), false);
  for (const status of ["partial", "error"] as const) {
    for (const source of ["solana", "coingecko"] as const) {
      assert.equal(refreshedThisHour({ ...live, run: { ...run, [source]: { ...ok, status } } }, now), false);
    }
  }
  const quiet = { ...run, upcomingPriced: 0, coingecko: { ...ok, status: "skipped" as const } };
  assert.equal(refreshedThisHour({ ...live, run: quiet }, now), false);
  const events = [{ ...live.events[0], scheduleState: "canceled" as const }, live.events[1]];
  assert.equal(refreshedThisHour({ ...live, events, run: quiet }, now), true);
});

test("a later scheduled attempt skips an already refreshed UTC hour", () => {
  assert.equal(refreshedThisHour(live, now), true);
  assert.equal(refreshedThisHour(live, Date.parse("2026-12-11T22:00:00Z")), false);
  assert.equal(refreshedThisHour(snapshot("2026-12-11T20:59:59Z"), now), false);
});

test("missing, cached, replay, malformed or future snapshots cannot suppress a refresh", () => {
  assert.equal(refreshedThisHour(undefined, now), false);
  for (const mode of ["cached", "replay"] as const) {
    assert.equal(refreshedThisHour({ ...live, mode }, now), false);
  }
  for (const checkedAt of ["unknown", "2026-12-11T21:49:00Z"]) {
    assert.equal(refreshedThisHour(snapshot(checkedAt), now), false);
  }
});

test("incomplete schedules, stale prices and old source checks stay retryable even with OK labels", () => {
  const [doge, neet] = live.events;
  for (const feed of [
    { ...live, events: [neet] },
    { ...live, events: [neet, neet] },
    { ...live, events: [{ ...doge, marketState: "stale" as const }, neet] },
    { ...live, events: [doge, { ...neet, evidenceState: "incomplete_history" as const }] },
    { ...live, run: { ...run, schedulesLoaded: 1 } },
    { ...live, run: { ...run, upcomingPriced: 0 } },
    { ...live, run: { ...run, solana: { ...ok, lastCheckedAt: "2026-12-11T20:47:00Z" } } },
    { ...live, lastAttemptAt: "2026-12-11T21:27:00Z" },
  ]) assert.equal(refreshedThisHour(feed, now), false);
});

test("a healthy delayed run skips only within its actual UTC hour", () => {
  const late = snapshot("2026-12-11T21:59:59.999Z");
  assert.equal(refreshedThisHour(late, Date.parse(late.checkedAt)), true);
  assert.equal(refreshedThisHour(late, Date.parse("2026-12-11T22:00:00Z")), false);
});
