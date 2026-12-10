import { test } from "node:test";
import assert from "node:assert/strict";
import { getLive, getReplay } from "../lib/feed";
import {
  buildReplaySteps,
  deriveEventBadge,
  deriveEventUpdates,
  projectFeedAtClock,
} from "../lib/state";
import transactions from "../fixtures/neet-transactions.json";
import { observeWithdrawal, observeMovement, type Transaction } from "../lib/transactions";
import { eventFromSchedule, NEET } from "../lib/watchlist";

test("replay verifies the recorded Streamflow withdrawal and new escrow deposit", async () => {
  const { events: [event] } = await getReplay();
  assert.equal(event.withdrawal?.amount, "25642128.226969");
  assert.equal(event.movement?.amount, "20014555.44972");
  assert.equal(event.movement?.kind, "new_lock");
  assert.equal(event.movement?.destination, "5UUvAsz4HK2G9TDztJs8rk1n3v8ER533wdpEtinspheC");
});

test("receipts require the relevant stream, recipient and token account", () => {
  const event = eventFromSchedule(NEET);
  const [claim, movement] = transactions as Transaction[];
  assert.equal(observeWithdrawal(claim, { ...event, escrow: "another-escrow" }, NEET.recipient), undefined);
  assert.equal(observeWithdrawal(claim, event, "another-recipient"), undefined);
  const withdrawal = observeWithdrawal(claim, event, NEET.recipient);
  assert.ok(withdrawal);
  assert.equal(observeMovement(movement, event, { ...withdrawal, tokenAccount: "another-account" }), undefined);
});

test("the feed is readable when hosted storage is unavailable", async () => {
  const feed = await getLive();
  assert.ok(feed.events.length);
  assert.ok(["live", "cached"].includes(feed.mode));
});

test("replay clock steps emit deterministic event states and badges matching live engine", async () => {
  const replay = await getReplay();
  const steps = buildReplaySteps(replay.events);
  assert.deepEqual(
    steps.map((s) => s.label),
    ["1. Cliff Scheduled", "2. Withdrawal Confirmed", "3. Relock Confirmed"],
  );

  const step0 = projectFeedAtClock(replay, steps[0].clockMs);
  assert.deepEqual(step0.updates?.map((u) => u.state), ["scheduled"]);
  assert.equal(deriveEventBadge(step0.events[0], steps[0].at).label, "Cliff Reached · Awaiting Claim");

  const step1 = projectFeedAtClock(replay, steps[1].clockMs);
  assert.deepEqual(step1.updates?.map((u) => u.state), ["withdrawn", "scheduled"]);
  assert.equal(deriveEventBadge(step1.events[0], steps[1].at).label, "Withdrawn · No Debit Observed");

  const step2 = projectFeedAtClock(replay, steps[2].clockMs);
  assert.deepEqual(step2.updates?.map((u) => u.state), ["new_lock", "withdrawn", "scheduled"]);
  assert.equal(deriveEventBadge(step2.events[0], steps[2].at).label, "Relocked · New Escrow");
});

test("Finding #8 & #9: replay uses attribution-neutral claim wording and preserves first-seen recordedAt across steps", async () => {
  const replay = await getReplay();
  const [event] = replay.events;
  assert.equal(event.scheduleState, "verified");
  assert.equal(event.scheduleSource, "recorded_fixture");
  assert.equal(event.scheduleVerifiedAt, NEET.scheduledAt);

  const steps = buildReplaySteps(replay.events);
  const movementStep = steps.find((step) => step.stage === "movement");
  assert.ok(movementStep);
  assert.match(movementStep.description, /equivalent to 78\.05% of the claim amount/);

  const derivedUpdates = deriveEventUpdates(event, replay.checkedAt);
  const relockUpdate = derivedUpdates.find((update) => update.state === "new_lock");
  assert.ok(relockUpdate);
  assert.match(relockUpdate.summary, /equivalent to 78\.05% of the claim amount/);

  const step0 = projectFeedAtClock(replay, steps[0].clockMs);
  const step1 = projectFeedAtClock(replay, steps[1].clockMs);
  const step2 = projectFeedAtClock(replay, steps[2].clockMs);

  const sched0 = step0.updates?.find((u) => u.state === "scheduled");
  const sched1 = step1.updates?.find((u) => u.state === "scheduled");
  const sched2 = step2.updates?.find((u) => u.state === "scheduled");
  assert.equal(sched0?.recordedAt, event.scheduledAt);
  assert.equal(sched1?.recordedAt, event.scheduledAt);
  assert.equal(sched2?.recordedAt, event.scheduledAt);

  const withdraw1 = step1.updates?.find((u) => u.state === "withdrawn");
  const withdraw2 = step2.updates?.find((u) => u.state === "withdrawn");
  assert.equal(withdraw1?.recordedAt, event.withdrawal?.at);
  assert.equal(withdraw2?.recordedAt, event.withdrawal?.at);

  const lock2 = step2.updates?.find((u) => u.state === "new_lock");
  assert.equal(lock2?.recordedAt, event.movement?.at);
});
