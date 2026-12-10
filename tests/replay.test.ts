import { test } from "node:test";
import assert from "node:assert/strict";
import { getLive, getReplay } from "../lib/feed";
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
