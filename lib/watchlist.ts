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
export const MIN_WARNING_USD = 1_000;

export function cliffGroupKey(mint: string, scheduledAt: string): string {
  const ms = Date.parse(scheduledAt);
  return `${mint}:${Number.isFinite(ms) ? ms : scheduledAt}`;
}

export function addDecimalStrings(values: string[]): string {
  const parsed: { whole: string; frac: string }[] = [];
  let scale = 0;
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) continue;
    const [whole, frac = ""] = trimmed.split(".");
    if (frac.length > scale) scale = frac.length;
    parsed.push({ whole, frac });
  }
  if (!parsed.length) return "0";
  let sum = 0n;
  for (const { whole, frac } of parsed) {
    sum += BigInt(whole + frac.padEnd(scale, "0"));
  }
  if (scale === 0) return sum.toString();
  const digits = sum.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const frac = digits.slice(-scale).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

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

export type CliffGroupTotals = {
  count: number;
  estimatedUsd: number;
};

function evaluateThresholds(assessedUsd: number, input: Pick<MarketInput, "reserveUsd" | "volumeUsd">): {
  warning: boolean;
  warningStatus: MarketWarningStatus;
  reserveLeg: MarketLegStatus;
  volumeLeg: MarketLegStatus;
  thinPool: boolean;
} {
  const reserveLeg: MarketLegStatus =
    input.reserveUsd === null
      ? "missing"
      : input.reserveUsd === 0
        ? "zero_denominator"
        : assessedUsd >= MIN_WARNING_USD && assessedUsd >= input.reserveUsd / 2
          ? "triggered"
          : "clear";
  const volumeLeg: MarketLegStatus =
    input.volumeUsd === null
      ? "missing"
      : input.volumeUsd === 0
        ? "zero_denominator"
        : assessedUsd >= MIN_WARNING_USD && assessedUsd >= input.volumeUsd
          ? "triggered"
          : "clear";

  let warning = false;
  let warningStatus: MarketWarningStatus;
  if (assessedUsd < MIN_WARNING_USD) {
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

  return { warning, warningStatus, reserveLeg, volumeLeg, thinPool };
}

export function assessMarket(amount: string, input: MarketInput, group?: CliffGroupTotals): Market {
  const estimatedUsd = Number(amount) * input.priceUsd;
  const grouped = Boolean(group && group.count > 1 && Number.isFinite(group.estimatedUsd));
  const assessedUsd = grouped ? group!.estimatedUsd : estimatedUsd;
  const thresholds = evaluateThresholds(assessedUsd, input);

  return {
    ...input,
    estimatedUsd,
    ...thresholds,
    ...(grouped ? { groupCount: group!.count, groupEstimatedUsd: group!.estimatedUsd } : {}),
  };
}

// Re-evaluate thresholds across simultaneous releases sharing (mint, scheduledAt)
// when reading snapshots or test fixtures that predate grouped market assessment.
export function applyCliffGroupThresholds(events: RadarEvent[]): RadarEvent[] {
  const groups = new Map<string, number[]>();
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (!event.market || event.scheduleState === "canceled" || event.scheduleState === "unavailable") continue;
    const key = cliffGroupKey(event.mint, event.scheduledAt);
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }

  let changed = false;
  const next = [...events];
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    // Skip groups already assessed with simultaneous-cliff totals by refreshFeed.
    if (indices.every((idx) => {
      const m = events[idx].market!;
      return typeof m.groupCount === "number" && m.groupCount >= indices.length &&
        typeof m.groupEstimatedUsd === "number" && Number.isFinite(m.groupEstimatedUsd);
    })) continue;

    let combinedUsd = 0;
    for (const idx of indices) {
      combinedUsd += events[idx].market!.estimatedUsd;
    }
    if (!Number.isFinite(combinedUsd) || combinedUsd <= 0) continue;

    for (const idx of indices) {
      const event = events[idx];
      const market = event.market!;
      const thresholds = evaluateThresholds(combinedUsd, market);
      next[idx] = {
        ...event,
        market: {
          ...market,
          ...thresholds,
          groupCount: indices.length,
          groupEstimatedUsd: combinedUsd,
        },
      };
      changed = true;
    }
  }
  return changed ? next : events;
}
