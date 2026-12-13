import { test } from "node:test";
import assert from "node:assert/strict";
import { assessMarket, DOGE, NEET, eventFromSchedule } from "../lib/watchlist";
import dogeMarket from "../fixtures/doge-market.json";
import { mergeUpdates } from "../lib/state";
import type { Feed } from "../lib/types";
import {
  cachedReason,
  PRICE_TOLERANCE,
  RECENT_SCHEDULER_WINDOW_MS,
  refreshTrigger,
  refreshedThisHour,
  shouldSkipRefresh,
  snapshotMode,
  summarizeScheduler,
} from "../lib/cadence";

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
    { ...live, events: [{ ...doge, scheduleVerifiedAt: "2026-12-11T20:07:00Z" }, neet] },
    { ...live, events: [doge, { ...neet, scheduleState: "unavailable" as const }] },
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

test("expiry and recorded fallback do not imply a failed check", () => {
  const expired = now + 4 * 3_600_000;
  assert.match(cachedReason(live, expired), /expired/);
  assert.match(cachedReason({ ...live, run: { ...run, runNumber: 0 } }, expired), /recorded examples/);
  const failed = { at: checkedAt, trigger: "manual", status: "failed", newUpdates: 0, suppressedDuplicates: 0 } as const;
  assert.match(cachedReason({ ...live, runHistory: [failed] }, expired), /failed/);
});

test("a repeated warning keeps its original time but displays the new snapshot valuation", () => {
  const first = mergeUpdates(undefined, live.events, checkedAt);
  const next = snapshot("2026-12-11T22:07:00Z");
  next.events[0].market!.estimatedUsd = 582859;
  const second = mergeUpdates(first.updates, next.events, next.checkedAt);
  const warning = second.updates.find(update => update.state === "warning")!;
  assert.equal(second.newUpdates, 0);
  assert.equal(warning.at, checkedAt);
  assert.match(warning.summary, /\$582,859 as of 11 Dec 2026, 22:07:00 UTC/);
  assert.notEqual(first.updates.find(update => update.state === "warning")?.summary, warning.summary);
});

// Post-cliff follow-ups and a few unlisted watches are normal at 25-50 follow-ups.
// They must not keep every run partial and retrying all hour.
function withFollowUps(stale: number): Feed {
  const [doge, neet] = live.events;
  const past = "2026-12-10T00:00:00Z";
  const followUps = [
    { ...neet, id: "f1", escrow: "follow-1", scheduledAt: past, evidenceState: "awaiting" as const },
    { ...neet, id: "f2", escrow: "follow-2", scheduledAt: past, evidenceState: "incomplete_history" as const },
    { ...neet, id: "f3", escrow: "follow-3", scheduledAt: past, scheduleState: "unavailable" as const,
      scheduleSource: "watchlist_fallback" as const, scheduleVerifiedAt: past, evidenceState: "unavailable" as const },
  ];
  const watches = Array.from({ length: 9 }, (_, i) => ({
    ...doge, id: "w" + i, escrow: "watch-" + i,
    ...(i < stale ? { marketState: "stale" as const, market: { ...doge.market!, at: past } } : {}),
  }));
  const events = [doge, { ...neet, evidenceState: "incomplete_history" as const }, ...followUps, ...watches];
  return {
    ...live, events,
    run: {
      ...live.run!, watchlistTotal: events.length, schedulesLoaded: events.length - 1, upcomingPriced: 10 - stale,
      ranking: { complete: true, candidates: 0, priced: 0, ranked: 0, marketCalls: 1 },
    },
  };
}

test("pending or incomplete follow-ups and a tolerated unpriced watch keep a run healthy", () => {
  assert.equal(PRICE_TOLERANCE, 0.9);
  for (const feed of [withFollowUps(0), withFollowUps(1)]) {
    assert.equal(refreshedThisHour(feed, now), true);
    assert.equal(shouldSkipRefresh(feed, now, "scheduler"), true);
  }
  // 8 of 10 upcoming watches priced is below the tolerance.
  assert.equal(refreshedThisHour(withFollowUps(2), now), false);
  // A ranked row without a price from this run is never tolerated.
  const unpriced = withFollowUps(1);
  unpriced.events = unpriced.events.map(event => event.escrow === "watch-0" ? { ...event, rank: 1 } : event);
  unpriced.run!.ranking = { complete: true, candidates: 1, priced: 1, ranked: 1, marketCalls: 1 };
  assert.equal(refreshedThisHour(unpriced, now), false);
  // Core degradations still count.
  const degraded = withFollowUps(0);
  assert.equal(refreshedThisHour({ ...degraded, run: { ...degraded.run!, ranking: { ...degraded.run!.ranking!, complete: false } } }, now), false);
  assert.equal(refreshedThisHour({ ...degraded, run: { ...degraded.run!, coingecko: { ...ok, status: "partial" } } }, now), false);
});

test("grouped-by-mint ranking validates summed token order and rejects split or collided ranks", () => {
  const [doge, neet] = live.events;
  const soon = "2026-12-14T00:00:00Z";
  const makeRanked = (escrow: string, mint: string, rank: number, usd: number) => ({
    ...doge,
    id: `${escrow}:${soon}`,
    escrow,
    mint,
    scheduledAt: soon,
    rank,
    market: { ...doge.market!, estimatedUsd: usd, at: checkedAt },
  });
  // Rank 1: mint-a has two escrows ($3000 + $2500 = $5500). Rank 2: mint-b has one ($4000).
  const groupedEvents = [
    makeRanked("e-a1", "mint-a", 1, 3000),
    makeRanked("e-a2", "mint-a", 1, 2500),
    makeRanked("e-b1", "mint-b", 2, 4000),
    doge,
    neet,
  ];
  const validGrouped: Feed = {
    ...live,
    events: groupedEvents,
    run: {
      ...live.run!,
      watchlistTotal: groupedEvents.length,
      schedulesLoaded: groupedEvents.length,
      upcomingPriced: 4,
      ranking: { complete: true, candidates: 3, priced: 3, pricedTokens: 2, ranked: 2, rankedEscrows: 3, marketCalls: 1 },
    },
  };
  assert.equal(refreshedThisHour(validGrouped, now), true);
  const nearTie = structuredClone(validGrouped);
  nearTie.events[2].market!.estimatedUsd = 5500 * (1 + 5e-10);
  assert.equal(refreshedThisHour(nearTie, now), true);
  nearTie.events[2].market!.estimatedUsd = 5500 * (1 + 2e-9);
  assert.equal(refreshedThisHour(nearTie, now), false);

  // Two different mints sharing rank 1 must fail.
  const collided = {
    ...validGrouped,
    events: [makeRanked("e-a1", "mint-a", 1, 3000), makeRanked("e-b1", "mint-b", 1, 2500), makeRanked("e-c1", "mint-c", 2, 2000), doge, neet],
  };
  assert.equal(refreshedThisHour(collided, now), false);

  // Summed token values out of order (rank 1 total $3500 < rank 2 total $4000) must fail.
  const inverted = {
    ...validGrouped,
    events: [makeRanked("e-a1", "mint-a", 1, 2000), makeRanked("e-a2", "mint-a", 1, 1500), makeRanked("e-b1", "mint-b", 2, 4000), doge, neet],
  };
  assert.equal(refreshedThisHour(inverted, now), false);

  // Same mint split across ranks 1 and 2 must fail.
  const split = {
    ...validGrouped,
    events: [makeRanked("e-a1", "mint-a", 1, 5000), makeRanked("e-a2", "mint-a", 2, 4000), doge, neet],
    run: {
      ...validGrouped.run!,
      watchlistTotal: 4,
      schedulesLoaded: 4,
      upcomingPriced: 3,
      ranking: { complete: true, candidates: 2, priced: 2, pricedTokens: 2, ranked: 2, rankedEscrows: 2, marketCalls: 1 },
    },
  };
  assert.equal(refreshedThisHour(split, now), false);
});

test("summarizeScheduler counts runs by trigger and claims hourly external scheduling only with recent scheduler runs", () => {
  // 1. No run history -> honest "being connected" copy, never claims hourly external scheduler.
  const empty = summarizeScheduler(live, now);
  assert.equal(empty.externalSchedulerActive, false);
  assert.deepEqual(empty.counts, { scheduler: 0, githubSchedule: 0, manual: 0, total: 0 });
  assert.match(empty.headline, /being connected/i);
  assert.doesNotMatch(empty.detail, /Runs hourly via/i);

  // 2. Manual runs only -> explicitly reports manual runs and backup cron config.
  const manualOnly = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "manual", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T19:00:00Z", trigger: "manual", status: "healthy", newUpdates: 1, suppressedDuplicates: 1 },
    ],
  }, now);
  assert.equal(manualOnly.externalSchedulerActive, false);
  assert.deepEqual(manualOnly.counts, { scheduler: 0, githubSchedule: 0, manual: 2, total: 2 });
  assert.match(manualOnly.detail, /being connected/i);
  assert.match(manualOnly.detail, /manual runs/i);

  // 3. GitHub backup cron + manual (0 external scheduler) -> honest backup cron copy.
  const cronAndManual = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T20:07:00Z", trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T19:30:00Z", trigger: "manual", status: "healthy", newUpdates: 1, suppressedDuplicates: 1 },
    ],
  }, now);
  assert.equal(cronAndManual.externalSchedulerActive, false);
  assert.deepEqual(cronAndManual.counts, { scheduler: 0, githubSchedule: 2, manual: 1, total: 3 });
  assert.match(cronAndManual.detail, /being connected/i);
  assert.match(cronAndManual.detail, /:07\/:27\/:47/);
  assert.match(cronAndManual.detail, /manual runs/i);

  // 4. Stale external scheduler run (> 24h old) -> does NOT claim currently running hourly.
  const staleAt = new Date(now - RECENT_SCHEDULER_WINDOW_MS - 60_000).toISOString();
  const staleScheduler = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: staleAt, trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
    ],
  }, now);
  assert.equal(staleScheduler.externalSchedulerActive, false);
  assert.equal(staleScheduler.counts.scheduler, 1);
  assert.equal(staleScheduler.recentSchedulerRuns, 0);
  assert.match(staleScheduler.headline, /being connected/i);

  // 5. A single recent scheduler run (e.g. a hand-dispatched test) is not a cadence -> no hourly claim.
  const singleScheduler = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T20:07:00Z", trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
    ],
  }, now);
  assert.equal(singleScheduler.externalSchedulerActive, false);
  assert.equal(singleScheduler.counts.scheduler, 1);
  assert.match(singleScheduler.headline, /being connected/i);

  // 6. Three scheduler runs in the last 6h, newest under 2h old -> claims runs hourly via external scheduler.
  const activeScheduler = summarizeScheduler({
    ...live,
    runHistory: [
      { at: "2026-12-11T21:00:00Z", trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T20:00:00Z", trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T19:00:00Z", trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T20:07:00Z", trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T19:00:00Z", trigger: "manual", status: "healthy", newUpdates: 1, suppressedDuplicates: 1 },
    ],
  }, now);
  assert.equal(activeScheduler.externalSchedulerActive, true);
  assert.equal(activeScheduler.recentSchedulerRuns, 3);
  assert.deepEqual(activeScheduler.counts, { scheduler: 3, githubSchedule: 1, manual: 1, total: 5 });
  assert.match(activeScheduler.headline, /Runs hourly via external scheduler/);
});
