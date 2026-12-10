import transactions from "../fixtures/neet-transactions.json";
import dogeMarket from "../fixtures/doge-market.json";
import { storedFeed } from "./store";
import { observeMovement, observeWithdrawal, type Transaction } from "./transactions";
import { assessMarket, DOGE, eventFromSchedule, NEET } from "./watchlist";
import type { Feed } from "./types";

export type { Feed, RadarEvent } from "./types";

export async function getReplay(): Promise<Feed> {
  const event = eventFromSchedule(NEET);
  const [claim, next] = transactions as Transaction[];
  const withdrawal = observeWithdrawal(claim, event, NEET.recipient);
  const movement = withdrawal && observeMovement(next, event, withdrawal);
  if (!withdrawal || !movement) throw new Error("Recorded NEET evidence failed to verify.");
  return {
    mode: "replay",
    checkedAt: movement.at,
    events: [{ ...event, withdrawal, movement, evidenceState: "checked" }],
  };
}

export async function getLive(): Promise<Feed> {
  try {
    const feed = await storedFeed();
    if (feed) {
      const age = Date.now() - Date.parse(feed.checkedAt);
      return age > 2 * 60 * 60 * 1000 ? { ...feed, mode: "cached" } : feed;
    }
  } catch {
    // The bundled source snapshot is available when storage is unreachable.
  }

  const event = eventFromSchedule(DOGE);
  return {
    mode: "cached",
    checkedAt: dogeMarket.at,
    events: [{ ...event, market: assessMarket(event.amount, dogeMarket), evidenceState: "awaiting" }],
  };
}
