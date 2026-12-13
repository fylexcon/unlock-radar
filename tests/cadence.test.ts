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

  // 4. Stale external scheduler run (> 6h old) -> does NOT claim hourly and names the latest run.
  const staleAt = new Date(now - RECENT_SCHEDULER_WINDOW_MS - 60_000).toISOString();
  const staleScheduler = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: staleAt, trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
    ],
  }, now);
  assert.equal(staleScheduler.externalSchedulerActive, false);
  assert.equal(staleScheduler.cadence.state, "stale");
  assert.equal(staleScheduler.counts.scheduler, 1);
  assert.equal(staleScheduler.recentSchedulerRuns, 0);
  assert.match(staleScheduler.headline, /idle/i);
  assert.match(staleScheduler.detail, /last 6 hours/);
  assert.match(staleScheduler.detail, new RegExp(staleAt.slice(0, 16).replace("T", " ")));
  assert.equal(staleScheduler.badgeLabel, "GitHub backup cron");

  // 5. A single recent scheduler run (e.g. a hand-dispatched test) is warming up, not hourly.
  const singleScheduler = summarizeScheduler({
    ...live,
    runHistory: [
      { at: checkedAt, trigger: "scheduler", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
      { at: "2026-12-11T20:07:00Z", trigger: "github-schedule", status: "healthy", newUpdates: 0, suppressedDuplicates: 2 },
    ],
  }, now);
  assert.equal(singleScheduler.externalSchedulerActive, false);
  assert.equal(singleScheduler.cadence.state, "warming_up");
  assert.equal(singleScheduler.recentSchedulerRuns, 1);
  assert.match(singleScheduler.detail, /1 scheduler run recorded in the last 6h, the latest 40 min ago/);

  // 6. Three scheduler runs an hour apart, newest fresh -> claims runs hourly via external scheduler.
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
  assert.equal(activeScheduler.cadence.state, "hourly");
  assert.equal(activeScheduler.recentSchedulerRuns, 3);
  assert.deepEqual(activeScheduler.counts, { scheduler: 3, githubSchedule: 1, manual: 1, total: 5 });
  assert.match(activeScheduler.headline, /Runs hourly via external scheduler/);
  assert.match(activeScheduler.detail, /3 scheduler runs in a row, each 45–75 minutes after the previous \(runs closer together count once\), the latest 47 min ago/);
  assert.equal(activeScheduler.badgeLabel, "Hourly via scheduler");
});

type Trigger = "scheduler" | "github-schedule" | "manual";
function cadenceAt(nowIso: string, runs: [string, Trigger?][]) {
  return summarizeScheduler({
    ...live,
    runHistory: runs.map(([at, trigger = "scheduler"]) =>
      ({ at, trigger, status: "healthy" as const, newUpdates: 0, suppressedDuplicates: 0 })),
  }, Date.parse(nowIso));
}

test("two scheduler runs 116 seconds apart are warming up, reported with their true count and spacing", () => {
  // The recorded live feed: a manual QStash test, the first real cron run, an earlier manual run.
  const summary = cadenceAt("2026-12-13T14:47:00Z", [
    ["2026-12-13T14:00:30.890Z"],
    ["2026-12-13T13:58:34.676Z"],
    ["2026-12-13T08:38:02.582Z", "manual"],
  ]);
  assert.equal(summary.externalSchedulerActive, false);
  assert.equal(summary.cadence.state, "warming_up");
  assert.equal(summary.recentSchedulerRuns, 2);
  assert.equal(summary.cadence.hourlyIntervals, 0);
  assert.equal(summary.headline, "External scheduler warming up");
  assert.equal(summary.badgeLabel, "Scheduler warming up");
  assert.equal(summary.badgeTone, "sky");
  assert.match(summary.detail,
    /^External scheduler warming up: 2 scheduler runs recorded in the last 6h \(116 s apart\), the latest 46 min ago\. Hourly status is confirmed after three consecutive hourly runs/);
  // Every surface tells the same story.
  for (const text of [summary.detail, summary.faqAnswer]) {
    assert.match(text, /warming up/);
    assert.match(text, /2 scheduler runs recorded in the last 6h/);
    assert.doesNotMatch(text, /runs hourly/i);
  }
  assert.match(summary.detail, /\.$/);
});

test("14:00, 15:00 and 16:00 is hourly; a test run between them counts once", () => {
  const hourly = cadenceAt("2026-12-13T16:20:00Z", [["2026-12-13T16:00:00Z"], ["2026-12-13T15:00:00Z"], ["2026-12-13T14:00:00Z"]]);
  assert.equal(hourly.cadence.state, "hourly");
  assert.equal(hourly.cadence.hourlyIntervals, 2);
  assert.equal(hourly.recentSchedulerRuns, 3);
  assert.equal(hourly.headline, "Runs hourly via external scheduler");
  assert.match(hourly.faqAnswer, /confirmed by 3 scheduler runs in a row, each 45–75 minutes after the previous/);

  // The real feed's pattern continued: 13:58 test, 14:00, 15:00, 16:00.
  const withTest = cadenceAt("2026-12-13T16:05:00Z", [
    ["2026-12-13T16:00:00Z"], ["2026-12-13T15:00:00Z"], ["2026-12-13T14:00:30Z"], ["2026-12-13T13:58:34Z"],
  ]);
  assert.equal(withTest.cadence.state, "hourly");
  assert.equal(withTest.recentSchedulerRuns, 4);
  assert.match(withTest.detail, /3 scheduler runs in a row, each 45–75 minutes after the previous \(runs closer together count once\)/);
  assert.doesNotMatch(withTest.detail, /last 4/);

  // A test run 30 minutes after a cron run never forms an interval, and never breaks one.
  const midTest = cadenceAt("2026-12-13T16:05:00Z", [
    ["2026-12-13T16:00:00Z"], ["2026-12-13T15:00:00Z"], ["2026-12-13T14:30:00Z"], ["2026-12-13T14:00:00Z"],
  ]);
  assert.equal(midTest.cadence.state, "hourly");
  // A test just after the newest cron run does not break the streak either.
  const lateTest = cadenceAt("2026-12-13T16:25:00Z", [
    ["2026-12-13T16:20:00Z"], ["2026-12-13T16:00:00Z"], ["2026-12-13T15:00:00Z"], ["2026-12-13T14:00:00Z"],
  ]);
  assert.equal(lateTest.cadence.state, "hourly");
  assert.match(lateTest.detail, /3 scheduler runs in a row/);

  // Unsorted history gives the same answer.
  const unsorted = cadenceAt("2026-12-13T16:20:00Z", [["2026-12-13T15:00:00Z"], ["2026-12-13T16:00:00Z"], ["2026-12-13T14:00:00Z"]]);
  assert.equal(unsorted.cadence.state, "hourly");
});

test("only two hourly runs, or runs minutes apart, never claim hourly", () => {
  const two = cadenceAt("2026-12-13T15:10:00Z", [["2026-12-13T15:00:00Z"], ["2026-12-13T14:00:00Z"]]);
  assert.equal(two.cadence.state, "warming_up");
  assert.match(two.detail, /2 scheduler runs recorded in the last 6h \(60 min apart\)/);

  const burst = cadenceAt("2026-12-13T14:10:00Z", [
    ["2026-12-13T14:06:00Z"], ["2026-12-13T14:04:00Z"], ["2026-12-13T14:02:00Z"], ["2026-12-13T14:00:00Z"],
  ]);
  assert.equal(burst.cadence.state, "warming_up");
  assert.equal(burst.recentSchedulerRuns, 4);
  assert.match(burst.detail, /\(gaps, newest first: 2 min, 2 min, 2 min\)/);
});

test("hourly interval bounds are inclusive at 45 and 75 minutes; 44:59 collapses and 76 breaks the streak", () => {
  assert.equal(cadenceAt("2026-12-13T16:05:00Z",
    [["2026-12-13T16:00:00Z"], ["2026-12-13T14:45:00Z"], ["2026-12-13T14:00:00Z"]]).cadence.state, "hourly");
  assert.equal(cadenceAt("2026-12-13T15:35:00Z",
    [["2026-12-13T15:29:58Z"], ["2026-12-13T14:44:59Z"], ["2026-12-13T14:00:00Z"]]).cadence.state, "warming_up");
  const broken = cadenceAt("2026-12-13T16:20:00Z",
    [["2026-12-13T16:16:00Z"], ["2026-12-13T15:16:00Z"], ["2026-12-13T14:00:00Z"]]);
  assert.equal(broken.cadence.state, "warming_up");
  assert.equal(broken.cadence.hourlyIntervals, 1);
  assert.match(broken.detail, /confirmed after three consecutive hourly runs \(45–75 minutes apart\)\. So far 2 runs in a row are hourly\./);
  // Older hourly runs followed by a gap do not count toward the current cadence.
  assert.equal(cadenceAt("2026-12-13T15:30:00Z",
    [["2026-12-13T15:20:00Z"], ["2026-12-13T12:00:00Z"], ["2026-12-13T11:00:00Z"], ["2026-12-13T10:00:00Z"]]).cadence.state, "warming_up");
});

test("the newest scheduler run must be at most 90 minutes old; a long silence is stale", () => {
  const runs: [string][] = [["2026-12-13T16:00:00Z"], ["2026-12-13T15:00:00Z"], ["2026-12-13T14:00:00Z"]];
  assert.equal(cadenceAt("2026-12-13T17:30:00Z", runs).cadence.state, "hourly");
  const late = cadenceAt("2026-12-13T17:31:00Z", runs);
  assert.equal(late.cadence.state, "warming_up");
  assert.match(late.detail, /the latest 91 min ago/);
  assert.match(late.detail, /hourly status also needs the latest scheduler run to be at most 90 minutes old/);
  assert.doesNotMatch(late.detail, /confirmed after three consecutive/);
  // Big gap: one run 5h ago, one 2 min ago -> warming up, gap reported.
  const gap = cadenceAt("2026-12-13T19:02:00Z", [["2026-12-13T19:00:00Z"], ["2026-12-13T14:00:00Z"]]);
  assert.equal(gap.cadence.state, "warming_up");
  assert.match(gap.detail, /\(5h 0m apart\)/);
  // Nothing in six hours -> stale with the true recent count of zero.
  const stale = cadenceAt("2026-12-13T22:01:00Z", runs);
  assert.equal(stale.cadence.state, "stale");
  assert.equal(stale.recentSchedulerRuns, 0);
  assert.equal(stale.externalSchedulerActive, false);
  assert.match(stale.detail, /latest was recorded at 2026-12-13 16:00 UTC \(6h 1m ago\)/);
  assert.match(stale.faqAnswer, /has not run in the last 6 hours/);
  assert.equal(stale.badgeLabel, "Manual runs");
  // Future-dated runs are ignored.
  assert.equal(cadenceAt("2026-12-13T14:00:00Z", [["2026-12-13T16:00:00Z"]]).cadence.state, "none");
});

test("non-scheduler branches report a recent scheduler count of zero because none exist", () => {
  const cron = cadenceAt("2026-12-13T14:00:00Z", [["2026-12-13T13:07:00Z", "github-schedule"]]);
  assert.equal(cron.cadence.state, "none");
  assert.equal(cron.recentSchedulerRuns, 0);
  assert.match(cron.headline, /being connected/);
});
