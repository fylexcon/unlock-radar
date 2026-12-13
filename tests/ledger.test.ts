import { test } from "node:test";
import assert from "node:assert/strict";
import { getReplay } from "../lib/feed";
import { buildHistoricalExample, buildLedger, mixedLabel, splitEventId } from "../lib/ledger";
import type { Feed, Market, RadarEvent, RadarUpdate } from "../lib/types";

const asOf = "2026-12-20T12:00:00.000Z";
const MINT = "MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function event(escrow: string, scheduledAt: string, extra: Partial<RadarEvent> = {}): RadarEvent {
  return {
    id: `${escrow}:${scheduledAt}`, symbol: "TKN", mint: MINT, escrow, scheduledAt, amount: "1000",
    scheduleState: "verified", scheduleSource: "solana_rpc", scheduleVerifiedAt: asOf, ...extra,
  };
}

function warning(e: RadarEvent, at: string): RadarUpdate {
  return { id: `${e.id}:warning`, eventId: e.id, symbol: e.symbol, state: "warning", at, recordedAt: at, summary: "Advance warning recorded." };
}

const market: Market = {
  at: asOf, priceUsd: 1, reserveUsd: 100, volumeUsd: 10, estimatedUsd: 5000, warning: true,
  warningStatus: "triggered", reserveLeg: "triggered", volumeLeg: "triggered",
};

test("event ids split at the first colon so ISO times survive", () => {
  assert.deepEqual(splitEventId("Esc123:2026-12-14T05:00:00.000Z"), { escrow: "Esc123", scheduledAt: "2026-12-14T05:00:00.000Z" });
});

test("warned cliffs still ahead are awaiting the cliff and never counted as passed", () => {
  const future = "2026-12-21T00:00:00.000Z";
  const e = event("EscF", future, { market, marketState: "fresh", evidenceState: "awaiting" });
  const ledger = buildLedger({ checkedAt: asOf, events: [e], updates: [warning(e, "2026-12-19T10:00:00.000Z")] });
  assert.equal(ledger.entries[0].status, "awaiting_cliff");
  assert.equal(ledger.entries[0].warningActive, true);
  assert.deepEqual(ledger.entries[0].latestEstimate, { usd: 5000, at: asOf, combined: false });
  assert.equal(ledger.summary.warned, 1);
  assert.equal(ledger.summary.awaitingCliff, 1);
  assert.equal(ledger.summary.cliffPassed, 0);
  assert.deepEqual(ledger.nextCliff, { symbol: "TKN", scheduledAt: future });
});

test("a same-mint same-time group is one row; receipts are shown per escrow and the relock wins", () => {
  const cliff = "2026-12-19T00:00:00.000Z";
  const primary = event("EscA", cliff, {
    amount: "3000", evidenceState: "checked",
    withdrawal: { signature: "sigW1", at: "2026-12-19T00:01:00.000Z", amount: "3000", tokenAccount: "TA1" },
    movement: { signature: "sigM1", at: "2026-12-19T03:00:00.000Z", amount: "2500", kind: "new_lock", destination: "NewEscrow" },
  });
  const second = event("EscB", cliff, { amount: "2000", evidenceState: "awaiting" });
  const third = event("EscC", cliff, {
    amount: "1000", evidenceState: "checked",
    withdrawal: { signature: "sigW3", at: "2026-12-19T00:05:00.000Z", amount: "1000", tokenAccount: "TA3" },
  });
  const other = event("EscZ", cliff, { mint: "OtherMint", evidenceState: "awaiting" });
  const ledger = buildLedger({
    checkedAt: asOf,
    events: [third, other, second, primary],
    updates: [warning(primary, "2026-12-17T00:00:00.000Z"), warning(second, "2026-12-18T00:00:00.000Z")],
  });
  assert.equal(ledger.entries.length, 1, "two warnings for one group make one row");
  const [row] = ledger.entries;
  assert.equal(row.warnedAt, "2026-12-17T00:00:00.000Z");
  assert.equal(row.releaseCount, 3);
  assert.deepEqual(row.members.map((m) => [m.escrow, m.status]), [
    ["EscA", "relocked"], ["EscB", "awaiting_claim"], ["EscC", "claimed"],
  ]);
  assert.equal(row.status, "relocked");
  assert.equal(row.members[0].movement?.signature, "sigM1");
  assert.equal(row.latestEstimate, undefined, "no valuation is shown for a passed cliff");
  assert.equal(row.mixed, true);
  assert.deepEqual(row.memberCounts, { relocked: 1, awaiting_claim: 1, claimed: 1 });
  // One escrow has no claim yet, so the group is also unresolved.
  assert.deepEqual(ledger.summary, {
    warned: 1, cliffPassed: 1, claimed: 1, moved: 1, relocked: 1, transferred: 0,
    unresolved: 1, awaitingCliff: 0, canceled: 0, untracked: 0,
  });
  assert.deepEqual(ledger.escrows, { passed: 3, claimed: 2, moved: 1, relocked: 1, transferred: 0, unresolved: 1 });
});

test("one relock, one transfer and three unclaimed escrows are reported escrow by escrow", () => {
  const cliff = "2026-12-14T07:00:00.000Z";
  const claim = (sig: string) => ({ signature: sig, at: "2026-12-14T07:02:00.000Z", amount: "1000", tokenAccount: "TA" + sig });
  const members = [
    event("E1", cliff, { amount: "5000", evidenceState: "checked", withdrawal: claim("w1"),
      movement: { signature: "m1", at: "2026-12-14T09:00:00.000Z", amount: "900", kind: "new_lock", destination: "Lock" } }),
    event("E2", cliff, { amount: "4000", evidenceState: "checked", withdrawal: claim("w2"),
      movement: { signature: "m2", at: "2026-12-14T10:00:00.000Z", amount: "1000", kind: "transfer", destination: "Wallet" } }),
    event("E3", cliff, { amount: "3000", evidenceState: "awaiting" }),
    event("E4", cliff, { amount: "2000", evidenceState: "awaiting" }),
    event("E5", cliff, { amount: "1000", evidenceState: "incomplete_history" }),
  ];
  const ledger = buildLedger({ checkedAt: asOf, events: members, updates: [warning(members[0], "2026-12-13T13:58:34.676Z")] });
  const [row] = ledger.entries;
  assert.equal(row.status, "relocked");
  assert.equal(row.mixed, true);
  assert.deepEqual(row.memberCounts, { relocked: 1, transferred: 1, awaiting_claim: 2, unknown: 1 });
  assert.equal(mixedLabel(row.memberCounts), "1 of 5 relocked · 1 moved by transfer · 1 history incomplete · 2 no claim recorded");
  assert.deepEqual(ledger.summary, {
    warned: 1, cliffPassed: 1, claimed: 1, moved: 1, relocked: 1, transferred: 1,
    unresolved: 1, awaitingCliff: 0, canceled: 0, untracked: 0,
  });
  assert.deepEqual(ledger.escrows, { passed: 5, claimed: 2, moved: 2, relocked: 1, transferred: 1, unresolved: 3 });
});

test("transfers, plain claims, pending claims and incomplete history stay distinct", () => {
  const cliff = "2026-12-18T00:00:00.000Z";
  const claim = { at: "2026-12-18T00:01:00.000Z", amount: "1000", tokenAccount: "TA" };
  const moved = event("EscT", cliff, {
    mint: "M1", evidenceState: "checked", withdrawal: { ...claim, signature: "w1" },
    movement: { signature: "m1", at: "2026-12-18T01:00:00.000Z", amount: "1000", kind: "transfer", destination: "Dest" },
  });
  const claimed = event("EscC", cliff, { mint: "M2", evidenceState: "checked", withdrawal: { ...claim, signature: "w2" } });
  const pending = event("EscP", cliff, { mint: "M3", evidenceState: "awaiting" });
  const incomplete = event("EscI", cliff, { mint: "M4", evidenceState: "incomplete_history" });
  const unavailable = event("EscU", cliff, { mint: "M5", evidenceState: "unavailable", scheduleState: "unavailable" });
  const events = [moved, claimed, pending, incomplete, unavailable];
  const ledger = buildLedger({ checkedAt: asOf, events, updates: events.map((e) => warning(e, "2026-12-16T00:00:00.000Z")) });
  assert.deepEqual(Object.fromEntries(ledger.entries.map((e) => [e.members[0].escrow, e.status])), {
    EscT: "transferred", EscC: "claimed", EscP: "awaiting_claim", EscI: "unknown", EscU: "unknown",
  });
  assert.deepEqual(ledger.summary, {
    warned: 5, cliffPassed: 5, claimed: 2, moved: 1, relocked: 0, transferred: 1,
    unresolved: 3, awaitingCliff: 0, canceled: 0, untracked: 0,
  });
});

test("a warned escrow that left the snapshot keeps only its recorded receipts, or says it is not tracked", () => {
  const gone = event("EscGone", "2026-12-18T00:00:00.000Z");
  const bare = event("EscBare", "2026-12-22T00:00:00.000Z");
  const updates: RadarUpdate[] = [
    warning(gone, "2026-12-15T00:00:00.000Z"),
    { id: `${gone.id}:withdrawn`, eventId: gone.id, symbol: "TKN", state: "withdrawn", at: "2026-12-18T00:00:30.000Z",
      recordedAt: asOf, summary: "Confirmed Streamflow withdrawal of 1,000 TKN (+30s after cliff).", txSignature: "wGone" },
    { id: `${gone.id}:new_lock`, eventId: gone.id, symbol: "TKN", state: "new_lock", at: "2026-12-18T02:00:00.000Z",
      recordedAt: asOf, summary: "relock", txSignature: "mGone" },
    warning(bare, "2026-12-16T00:00:00.000Z"),
  ];
  const ledger = buildLedger({ checkedAt: asOf, events: [], updates });
  const [first, second] = ledger.entries;
  assert.equal(first.tracked, false);
  assert.equal(first.status, "relocked");
  assert.equal(first.scheduledAt, gone.scheduledAt);
  assert.equal(first.members[0].source, "updates");
  assert.deepEqual(first.members[0].claim, { signature: "wGone", at: "2026-12-18T00:00:30.000Z", summary: updates[1].summary });
  assert.equal(first.members[0].movement?.kind, "new_lock");
  assert.equal(second.status, "untracked");
  assert.equal(second.warningActive, undefined);
  assert.deepEqual(ledger.summary, {
    warned: 2, cliffPassed: 1, claimed: 1, moved: 1, relocked: 1, transferred: 0,
    unresolved: 0, awaitingCliff: 0, canceled: 0, untracked: 1,
  });
});

test("a canceled schedule is reported as canceled and kept out of passed outcomes", () => {
  const e = event("EscX", "2026-12-18T00:00:00.000Z", { scheduleState: "canceled", canceledAt: "2026-12-17T00:00:00.000Z" });
  const ledger = buildLedger({ checkedAt: asOf, events: [e], updates: [warning(e, "2026-12-16T00:00:00.000Z")] });
  assert.equal(ledger.entries[0].status, "canceled");
  assert.equal(ledger.summary.canceled, 1);
  assert.equal(ledger.summary.cliffPassed, 0);
  assert.equal(ledger.summary.unresolved, 0);
});

test("history without warnings yields an empty ledger, and the NEET replay is a separate historical example", async () => {
  const replay = await getReplay();
  const ledger = buildLedger(replay);
  assert.equal(ledger.summary.warned, 0, "NEET was never warned, so it never enters the counts");
  assert.equal(ledger.entries.length, 0);

  const example = buildHistoricalExample(replay)!;
  assert.equal(example.symbol, "NEET");
  assert.equal(example.member.status, "relocked");
  assert.equal(example.member.claim?.at, "2026-05-31T07:00:16.000Z");
  assert.equal(example.member.movement?.kind, "new_lock");
  assert.equal(buildHistoricalExample({ ...replay, mode: "live" }), undefined);
});

test("against a recorded copy of the live feed shape: seven warnings, none passed", () => {
  const feed: Pick<Feed, "checkedAt" | "events" | "updates"> = { checkedAt: "2026-12-13T14:00:30.890Z", events: [], updates: [] };
  const cliffs = ["2026-12-14T05:00:00.000Z", "2026-12-14T07:00:00.000Z", "2026-12-14T21:00:00.000Z",
    "2026-12-17T05:00:00.000Z", "2026-12-17T13:00:00.000Z", "2026-12-25T09:50:00.000Z"];
  cliffs.forEach((cliff, i) => {
    const e = event(`Esc${i}`, cliff, { mint: `Mint${i}`, market: { ...market, at: feed.checkedAt }, marketState: "fresh", evidenceState: "awaiting" });
    feed.events.push(e);
    feed.updates!.push(warning(e, "2026-12-13T08:38:02.582Z"));
  });
  const born = event("EscBorn", "2026-12-16T02:19:09.000Z");
  feed.updates!.push(warning(born, "2026-12-13T08:38:02.582Z"));
  const { summary } = buildLedger(feed);
  assert.deepEqual(summary, {
    warned: 7, cliffPassed: 0, claimed: 0, moved: 0, relocked: 0, transferred: 0,
    unresolved: 0, awaitingCliff: 6, canceled: 0, untracked: 1,
  });
});
