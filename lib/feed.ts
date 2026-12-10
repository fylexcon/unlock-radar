import transactions from "../fixtures/neet-transactions.json";
import dogeMarket from "../fixtures/doge-market.json";
import { mergeUpdates } from "./state";
import { storedFeed } from "./store";
import { observeMovement, observeWithdrawal, type Transaction } from "./transactions";
import { assessMarket, DOGE, eventFromSchedule, NEET } from "./watchlist";
import type { Feed, RadarEvent } from "./types";

export type { Feed, RadarEvent } from "./types";

export async function getReplay(): Promise<Feed> {
  const event = eventFromSchedule(NEET);
  const [claim, next] = transactions as Transaction[];
  const withdrawal = observeWithdrawal(claim, event, NEET.recipient);
  const movement = withdrawal && observeMovement(next, event, withdrawal);
  if (!withdrawal || !movement) throw new Error("Recorded NEET evidence failed to verify.");
  const replayEvent: RadarEvent = {
    ...event,
    marketState: "missing",
    withdrawal,
    movement,
    evidenceState: "checked",
  };
  const { updates } = mergeUpdates(undefined, [replayEvent], movement.at);
  return {
    mode: "replay",
    checkedAt: movement.at,
    events: [replayEvent],
    updates,
  };
}

export async function getLive(): Promise<Feed> {
  try {
    const feed = await storedFeed();
    if (feed) {
      const updates =
        feed.updates ?? mergeUpdates(undefined, feed.events, feed.checkedAt).updates;
      const age = Date.now() - Date.parse(feed.checkedAt);
      const mode = age > 2 * 60 * 60 * 1000 ? "cached" : feed.mode;
      return { ...feed, mode, updates };
    }
  } catch {
    // The bundled source snapshot is available when storage is unreachable.
  }

  const dogeBase = eventFromSchedule(DOGE);
  const dogeEvent: RadarEvent = {
    ...dogeBase,
    market: assessMarket(dogeBase.amount, dogeMarket),
    marketState: "stale",
    evidenceState: "awaiting",
  };

  const neetBase = eventFromSchedule(NEET);
  const [claim, next] = transactions as Transaction[];
  const withdrawal = observeWithdrawal(claim, neetBase, NEET.recipient);
  const movement = withdrawal ? observeMovement(next, neetBase, withdrawal) : undefined;
  const neetEvent: RadarEvent = {
    ...neetBase,
    marketState: "missing",
    withdrawal,
    movement,
    evidenceState: withdrawal && movement ? "checked" : "unavailable",
  };

  const events = [dogeEvent, neetEvent];
  const { updates } = mergeUpdates(undefined, events, dogeMarket.at);
  return {
    mode: "cached",
    checkedAt: dogeMarket.at,
    lastAttemptAt: dogeMarket.at,
    events,
    updates,
    run: {
      runNumber: 0,
      checkedAt: dogeMarket.at,
      newUpdates: updates.length,
      suppressedDuplicates: 0,
      watchlistTotal: 2,
      schedulesLoaded: 2,
      upcomingPriced: 1,
      solana: {
        status: "skipped",
        lastOkAt: dogeMarket.at,
        lastCheckedAt: dogeMarket.at,
      },
      coingecko: {
        status: "skipped",
        lastOkAt: dogeMarket.at,
        lastCheckedAt: dogeMarket.at,
      },
    },
  };
}
