import type { Market, MarketLegStatus, MarketWarningStatus, RadarEvent } from "./types";

export const STREAMFLOW = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
export const NEET = {
  symbol: "NEET",
  mint: "Ce2gx9KGXJ6C9Mp5b5x1sn9Mg87JwEbrQby4Zqo3pump",
  escrow: "6BAe3es9sNWi3t7xmL7M4Evo66oVqf6r55ntghweLPhX",
  scheduledAt: "2026-05-31T07:00:00.000Z",
  amount: "25642128.226968",
  recipient: "Au1GUWfcadx7jMzhsg6gHGUgViYJrnPfL1vbdqnvLK4i",
  decimals: 6,
};
export const DOGE = {
  symbol: "doge-head-coin",
  mint: "DCHLn5uLCDjPcmyxqeV3EFA1hAT518RR3u7gQe8iUiYQ",
  escrow: "9RrqCZDTX3ZE7zSb3kqJNCSAddi84H9x1EgsLL3S27PD",
  scheduledAt: "2026-12-25T09:50:00.000Z",
  amount: "501160.999999999",
};
export const WATCHLIST = [DOGE, NEET];
export const WEEK = 7 * 86_400_000;
export const RANK_LIMIT = 25;
export const MAX_ESCROWS_PER_TOKEN = 15;
export const MAX_RANKED_ESCROWS = 150;
export const THIN_POOL_RESERVE_USD = 5_000;

// Reserve one detail slot for each lower-ranked mint.
export function rankedEscrowLimit(stored: number, remainingMints: number) {
  return Math.min(MAX_ESCROWS_PER_TOKEN, MAX_RANKED_ESCROWS - stored - remainingMints);
}

export function isThinPool(market?: Pick<Market, "reserveUsd" | "thinPool">): boolean {
  if (!market) return false;
  if (typeof market.thinPool === "boolean") return market.thinPool;
  return market.reserveUsd !== null && Number.isFinite(market.reserveUsd) && market.reserveUsd < THIN_POOL_RESERVE_USD;
}

export function eventFromSchedule(schedule: Omit<RadarEvent, "id">): RadarEvent {
  const { symbol, mint, escrow, scheduledAt, amount } = schedule;
  return { id: `${escrow}:${scheduledAt}`, symbol, mint, escrow, scheduledAt, amount };
}

type MarketInput = {
  at: string;
  priceUsd: number;
  reserveUsd: number | null;
  volumeUsd: number | null;
};

export function assessMarket(amount: string, input: MarketInput): Market {
  const estimatedUsd = Number(amount) * input.priceUsd;
  const reserveLeg: MarketLegStatus =
    input.reserveUsd === null
      ? "missing"
      : input.reserveUsd === 0
        ? "zero_denominator"
        : estimatedUsd >= 1000 && estimatedUsd >= input.reserveUsd / 2
          ? "triggered"
          : "clear";
  const volumeLeg: MarketLegStatus =
    input.volumeUsd === null
      ? "missing"
      : input.volumeUsd === 0
        ? "zero_denominator"
        : estimatedUsd >= 1000 && estimatedUsd >= input.volumeUsd
          ? "triggered"
          : "clear";

  let warning = false;
  let warningStatus: MarketWarningStatus;
  if (estimatedUsd < 1000) {
    warning = false;
    warningStatus = "clear";
  } else if (reserveLeg === "triggered" || volumeLeg === "triggered") {
    warning = true;
    warningStatus = "triggered";
  } else if (reserveLeg === "clear" && volumeLeg === "clear") {
    warning = false;
    warningStatus = "clear";
  } else {
    warning = false;
    warningStatus = "indeterminate";
  }

  const thinPool = input.reserveUsd !== null && input.reserveUsd < THIN_POOL_RESERVE_USD;

  return {
    ...input,
    estimatedUsd,
    warning,
    warningStatus,
    reserveLeg,
    volumeLeg,
    thinPool,
  };
}
