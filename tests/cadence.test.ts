import { test } from "node:test";
import assert from "node:assert/strict";
import type { Feed } from "../lib/types";
import { refreshedThisHour } from "../lib/cadence";

const now = Date.parse("2026-12-11T21:47:00Z");
const checkedAt = "2026-12-11T21:07:00Z";
const ok = { status: "ok", lastCheckedAt: checkedAt } as const;
const run = {
  runNumber: 1, checkedAt, newUpdates: 0, suppressedDuplicates: 0, watchlistTotal: 2,
  schedulesLoaded: 2, upcomingPriced: 1, solana: ok, coingecko: ok,
};
const live: Feed = { mode: "live", events: [], checkedAt, run };

test("degraded or unverifiable runs cannot block recovery", () => {
  assert.equal(refreshedThisHour({ ...live, run: undefined }, now), false);
  for (const status of ["partial", "error"] as const) {
    for (const source of ["solana", "coingecko"] as const) {
      assert.equal(refreshedThisHour({ ...live, run: { ...run, [source]: { ...ok, status } } }, now), false);
    }
  }
  const quiet = { ...run, upcomingPriced: 0, coingecko: { ...ok, status: "skipped" as const } };
  assert.equal(refreshedThisHour({ ...live, run: quiet }, now), true);
});

test("a later scheduled attempt skips an already refreshed UTC hour", () => {
  assert.equal(refreshedThisHour(live, now), true);
  assert.equal(refreshedThisHour(live, Date.parse("2026-12-11T22:00:00Z")), false);
  assert.equal(refreshedThisHour({ ...live, checkedAt: "2026-12-11T20:59:59Z" }, now), false);
});

test("missing, cached, replay, malformed or future snapshots cannot suppress a refresh", () => {
  assert.equal(refreshedThisHour(undefined, now), false);
  for (const mode of ["cached", "replay"] as const) {
    assert.equal(refreshedThisHour({ ...live, mode }, now), false);
  }
  for (const checkedAt of ["unknown", "2026-12-11T21:49:00Z"]) {
    assert.equal(refreshedThisHour({ ...live, checkedAt, run: { ...run, checkedAt } }, now), false);
  }
});
