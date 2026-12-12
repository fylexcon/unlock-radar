import type { Feed } from "./types";

// Delayed workflow starts use the actual clock, not their scheduled minute.
export function refreshedThisHour(feed: Feed | undefined, now: number): boolean {
  if (!feed || feed.mode !== "live") return false;
  const run = feed.run;
  if (!run || run.checkedAt !== feed.checkedAt || run.solana?.status !== "ok") return false;
  // refresh() skips market data only when there are no upcoming cliffs.
  if (run.coingecko?.status !== "ok" && run.coingecko?.status !== "skipped") return false;
  const checked = Date.parse(feed.checkedAt);
  const hour = 3_600_000;
  return checked <= now && Math.floor(checked / hour) === Math.floor(now / hour);
}
