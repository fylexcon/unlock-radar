import type { CliffGroup } from "../lib/ranking";
import { isThinPool } from "../lib/watchlist";
import { formatRatio, formatUsd } from "./format";

export const DAY = 86_400_000;

export function scopeSignals(groups: CliffGroup[]) {
  return groups.filter(group => group.primary.scheduleState === "verified")
    .map(({ key, mint, symbol, scheduledAt, activeWarning, combinedEstimatedUsd, market, releaseCount }) => ({
      key, mint, symbol, scheduledAt, activeWarning, releaseCount,
      estimatedUsd: market ? combinedEstimatedUsd : null,
      value: market ? formatUsd(combinedEstimatedUsd) : "Unpriced",
      thin: isThinPool(market),
      volume: market && market.volumeUsd !== null ? formatRatio(combinedEstimatedUsd, market.volumeUsd) : null,
      reserve: market && market.reserveUsd !== null ? formatRatio(combinedEstimatedUsd, market.reserveUsd) : null,
    }))
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}

export type Signal = ReturnType<typeof scopeSignals>[number];

// Equal areas represent equal time intervals. Keep the radius exact when
// separating nearby mints or multiple cliffs for a single mint.
export function plotSignals(signals: Signal[], now: number) {
  const placed: { x: number; y: number }[] = [];
  return signals.flatMap(signal => {
    const remaining = Date.parse(signal.scheduledAt) - now;
    if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 7 * DAY) return [];
    const radius = Math.sqrt(remaining / (7 * DAY)) * 44;
    let hash = 0;
    for (const char of signal.mint) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    let best = { x: 50, y: 50, clearance: -1 };
    for (let i = 0; i < 36; i++) {
      const angle = (hash % 360 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 10) * Math.PI / 180;
      const x = 50 + radius * Math.cos(angle);
      const y = 50 + radius * Math.sin(angle);
      const clearance = Math.min(...placed.map(p => Math.hypot(p.x - x, p.y - y)));
      if (clearance > best.clearance) best = { x, y, clearance };
      if (clearance >= 7.6) break;
    }
    const { x, y } = best;
    placed.push({ x, y });
    return [{ ...signal, x, y }];
  });
}
