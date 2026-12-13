import { test } from "node:test";
import assert from "node:assert/strict";
import dogeMarket from "../fixtures/doge-market.json";
import { getReplay } from "../lib/feed";
import { buildRss } from "../lib/rss";
import { mergeUpdates } from "../lib/state";
import type { Feed, RadarEvent } from "../lib/types";
import { assessMarket, DOGE, eventFromSchedule } from "../lib/watchlist";

const site = "https://radar.example";
const at = dogeMarket.at;

async function snapshot(): Promise<Feed> {
  const warning: RadarEvent = {
    ...eventFromSchedule(DOGE), scheduleState: "verified", scheduleSource: "solana_rpc",
    marketState: "fresh", market: assessMarket(DOGE.amount, dogeMarket),
  };
  const receipt: RadarEvent = { ...(await getReplay()).events[0], scheduleSource: "solana_rpc" };
  const events = [warning, receipt];
  const { updates, newUpdates, suppressedDuplicates } = mergeUpdates([], events, at);
  const source = { status: "ok", lastCheckedAt: at } as const;
  return {
    mode: "live", checkedAt: at, events, updates,
    run: {
      runNumber: 1, checkedAt: at, newUpdates, suppressedDuplicates,
      watchlistTotal: 2, schedulesLoaded: 2, upcomingPriced: 1, solana: source, coingecko: source,
    },
  };
}

test("RSS publishes unique warnings and receipts with stable GUIDs and original dates", async () => {
  const feed = await snapshot();
  const warning = feed.updates!.find(update => update.state === "warning")!;
  const movement = feed.updates!.find(update => update.state === "new_lock")!;
  feed.updates!.push(warning);
  const xml = buildRss(feed, site);
  assert.equal(xml.match(/<item>/g)?.length, 3);
  assert.ok(xml.includes(warning.id));
  assert.ok(xml.includes("https://solscan.io/account/" + DOGE.escrow));
  assert.ok(xml.includes("https://solscan.io/tx/" + movement.txSignature));
  assert.match(xml, /Withdrawal confirmed/);
  assert.match(xml, /Relock confirmed/);
  assert.doesNotMatch(xml, /:scheduled/);
  feed.events[0].market!.estimatedUsd = 582859;
  feed.events[0].market!.at = "2026-12-12T15:32:24Z";
  const repriced = buildRss(feed, site);
  assert.match(repriced, /\$582,859 as of 12 Dec 2026, 15:32:24 UTC/);
  assert.deepEqual(repriced.match(/<(?:guid|pubDate).*$/gm), xml.match(/<(?:guid|pubDate).*$/gm));
  feed.events[0].scheduleState = "canceled";
  assert.doesNotMatch(buildRss(feed, site), /Market warning/);
});

test("RSS orders alerts recorded together by event time, newest first", async () => {
  const feed = await snapshot();
  const withdrawal = feed.updates!.find(update => update.state === "withdrawn")!;
  const relock = feed.updates!.find(update => update.state === "new_lock")!;
  assert.equal(withdrawal.recordedAt, relock.recordedAt);
  assert.ok(Date.parse(withdrawal.at) < Date.parse(relock.at));
  feed.updates = [withdrawal, relock];
  const xml = buildRss(feed, site);
  assert.deepEqual([...xml.matchAll(/<guid isPermaLink="false">([^<]+)<\/guid>/g)].map(match => match[1]),
    [relock.id, withdrawal.id]);
});

test("RSS excludes fixtures and unverified transfers and safely encodes token metadata", async () => {
  const feed = await snapshot();
  assert.doesNotMatch(buildRss(undefined, site), /<item>/);
  assert.doesNotMatch(buildRss({ ...feed, mode: "replay" }, site), /<item>/);
  assert.doesNotMatch(buildRss({ ...feed, run: { ...feed.run!, runNumber: 0 } }, site), /<item>/);
  const receipt = feed.updates!.find(update => update.state === "new_lock")!;
  receipt.state = "transfer";
  receipt.symbol = "A&B<test>\u0000";
  receipt.summary = "<img> & sent";
  const xml = buildRss(feed, site);
  assert.match(xml, /A&amp;B&lt;test&gt; · Post-claim transfer/);
  assert.match(xml, /&amp;lt;img&amp;gt;/);
  assert.doesNotMatch(xml, /<img>|\u0000/);
  delete receipt.txSignature;
  assert.doesNotMatch(buildRss(feed, site), /Post-claim transfer/);
});

test("RSS marks thin-pool warnings and includes reserves and 24h volume", async () => {
  const feed = await snapshot();
  const thinEvent: RadarEvent = {
    ...eventFromSchedule({
      symbol: "BORN",
      mint: "627WnCNfThinMint1111111111111111111111111111",
      escrow: "BornEscrow111111111111111111111111111111111",
      scheduledAt: DOGE.scheduledAt,
      amount: "19392974.776095",
    }),
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    marketState: "fresh",
    market: assessMarket("19392974.776095", {
      at,
      priceUsd: 0.0000687479,
      reserveUsd: 550.01,
      volumeUsd: 0.41,
    }),
  };
  feed.events.push(thinEvent);
  feed.updates = mergeUpdates(feed.updates, feed.events, at).updates;
  const xml = buildRss(feed, site);
  assert.match(xml, /BORN · Market warning \(Thin pool\)/);
  assert.match(xml, /reserves \$550\.01, 24h vol \$0\.4100\)\. Thin pool\./);
  // Liquid warning does not carry the thin-pool tag.
  assert.doesNotMatch(xml, /doge-head-coin · Market warning \(Thin pool\)/);
});

test("RSS publishes one combined warning for simultaneous releases (tygary-like)", async () => {
  const feed = await snapshot();
  const tygaryMint = "TygaryMint111111111111111111111111111111111";
  const simultaneous = Array.from({ length: 5 }, (_, index): RadarEvent => ({
    ...eventFromSchedule({
      symbol: "tygary",
      mint: tygaryMint,
      escrow: `TygaryEscrow${index + 1}11111111111111111111111111111`,
      scheduledAt: DOGE.scheduledAt,
      amount: "435",
    }),
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    marketState: "fresh",
    market: assessMarket("435", {
      at,
      priceUsd: 1,
      reserveUsd: 25_000,
      volumeUsd: 52.49,
    }),
  }));
  feed.events.push(...simultaneous);
  feed.updates = mergeUpdates(feed.updates, feed.events, at).updates;
  const xml = buildRss(feed, site);
  const tygaryItems = xml.match(/<title>tygary · Market warning<\/title>/g) ?? [];
  assert.equal(tygaryItems.length, 1);
  assert.match(xml, /5 releases at the same time · \$2,175 combined/);
});
