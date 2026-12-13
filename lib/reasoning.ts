// Turns each cliff decision into a readable reason, a check-by-check trace,
// a confidence level and the agent's next step. Everything here is derived
// from the recorded inputs (release value, CoinGecko reserves and volume,
// Solana schedule state and earlier receipts for the same mint). It adds no
// numbers of its own.
import { formatDurationBetween, formatRatio, formatShortUtc, formatUsd } from "../app/format";
import type { CliffGroup } from "./ranking";
import type { LinePosition, Market, RadarEvent, RunRecord } from "./types";
import { groupSimultaneousCliffs } from "./ranking";
import { MIN_WARNING_USD, THIN_POOL_RESERVE_USD } from "./watchlist";

export const RESERVE_LIMIT = 0.5;
export const VOLUME_LIMIT = 1;

export type CheckResult = "hit" | "clear" | "unknown";
export type DecisionCheck = {
  id: string;
  label: string;
  observed: string;
  rule: string;
  result: CheckResult;
  /** Observed value over the line, for the liquidity tests (1 = on the line). */
  pressure?: number;
};
export type AgentVerdict = "alert" | "hold" | "skip";
export type Confidence = "high" | "medium" | "low";

export type AgentReasoning = {
  key: string;
  symbol: string;
  mint: string;
  scheduledAt: string;
  usd: number;
  verdict: AgentVerdict;
  verdictLabel: string;
  confidence: Confidence;
  confidenceWhy: string;
  reason: string;
  checks: DecisionCheck[];
  history: string | null;
  next: string;
  /** How close the strongest liquidity test came to its line (1 = on the line). */
  pressure: number | null;
  /** The market change that would flip this verdict, worked out from the same inputs. */
  boundary: string | null;
  /** How the distance to the line moved across recorded runs, when earlier runs recorded it. */
  trend: string | null;
};

export type ReasoningInput = {
  key: string;
  symbol: string;
  mint: string;
  scheduledAt: string;
  usd: number;
  market?: Market;
  releaseCount: number;
  activeWarning: boolean;
  thinPool: boolean;
  verified: boolean;
};

export function groupInput(group: CliffGroup): ReasoningInput {
  return {
    key: group.key,
    symbol: group.symbol,
    mint: group.mint,
    scheduledAt: group.scheduledAt,
    usd: group.combinedEstimatedUsd,
    market: group.market,
    releaseCount: group.releaseCount,
    activeWarning: group.activeWarning,
    thinPool: group.thinPool,
    verified: group.primary.scheduleState === "verified",
  };
}

const ratioOf = (usd: number, denominator: number | null | undefined) =>
  denominator !== null && denominator !== undefined && Number.isFinite(denominator) && denominator > 0 ? usd / denominator : null;

function legObserved(usd: number, denominator: number | null | undefined, noun: string) {
  if (denominator === null || denominator === undefined) return `${noun} unavailable`;
  if (!(denominator > 0)) return `${noun} reported as $0`;
  return `${formatRatio(usd, denominator) ?? "—"} of ${formatUsd(denominator)}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Earlier recorded cliffs for the same mint, newest first, with what the recipient did. */
export function recipientHistory(mint: string, symbol: string, events: RadarEvent[] | undefined, nowIso: string): string | null {
  if (!events?.length) return null;
  const now = Date.parse(nowIso);
  const past = events
    .filter(event => event.mint === mint && Date.parse(event.scheduledAt) <= now && event.scheduleState !== "canceled")
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt));
  if (!past.length) return null;
  const claimed = past.filter(event => event.withdrawal);
  const last = claimed[0];
  if (!last?.withdrawal) {
    return `${plural(past.length, "earlier cliff")} for ${symbol} on record, none claimed yet.`;
  }
  const delay = formatDurationBetween(last.scheduledAt, last.withdrawal.at)?.replace(/^\+/, "");
  const move = last.movement
    ? last.movement.kind === "new_lock"
      ? "the first outgoing transaction relocked tokens into a new escrow"
      : "the first outgoing transaction moved tokens to another account"
    : "no outgoing transaction has been seen since";
  return `Last recorded ${symbol} cliff (${formatShortUtc(last.scheduledAt).replace(/:\d\d UTC$/, " UTC")}) was claimed ${delay ?? "after the unlock"} later and ${move}.`;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;
const ARTICLE: Record<AgentVerdict, string> = { alert: "an alert", hold: "a hold", skip: "a skip" };

/** Compares this cliff's distance to the line with the oldest recorded run that saw it. */
export function lineTrend(key: string, verdict: AgentVerdict, pressure: number | null, runHistory: RunRecord[] | undefined, nowIso: string): string | null {
  if (pressure === null || !runHistory?.length) return null;
  const seen = runHistory
    .map(run => ({ at: run.at, line: run.decisions?.lines?.find(line => line.key === key) }))
    .filter((entry): entry is { at: string; line: LinePosition } => Boolean(entry.line) && Date.parse(entry.at) < Date.parse(nowIso));
  const oldest = seen[seen.length - 1];
  if (!oldest) return null;
  const span = formatDurationBetween(oldest.at, nowIso)?.replace(/^\+/, "").replace(/ 0m$/, "");
  if (!span) return null;
  const from = oldest.line.pressure;
  const now = Math.round(pressure * 100) / 100;
  const runs = seen.length;
  const flipped = oldest.line.verdict !== verdict ? `, turning ${ARTICLE[oldest.line.verdict]} into ${ARTICLE[verdict]}` : "";
  if (Math.abs(now - from) < 0.05 && !flipped) {
    return `Steady at about ${pct(now)} of its line across ${plural(runs, "recorded run")} over the last ${span}.`;
  }
  const direction = now > from ? "toward" : "away from";
  return `Moved from ${pct(from)} to ${pct(now)} of its line over the last ${span} (${plural(runs, "recorded run")}), ${direction} a warning${flipped}.`;
}

/** The cliffs closest to a line this run, recorded in the run history. */
export function linePositions(events: RadarEvent[], nowIso: string, limit = 12): LinePosition[] {
  const now = Date.parse(nowIso);
  return groupSimultaneousCliffs(events, nowIso)
    .filter(group => Date.parse(group.scheduledAt) > now && group.primary.scheduleState === "verified" && group.market)
    .map(group => reasonAbout(groupInput(group), events, nowIso))
    .filter(r => r.pressure !== null && r.usd >= MIN_WARNING_USD)
    .sort((a, b) => (b.pressure ?? 0) - (a.pressure ?? 0))
    .slice(0, limit)
    .map(r => ({ key: r.key, symbol: r.symbol, verdict: r.verdict, pressure: Math.round((r.pressure ?? 0) * 100) / 100 }));
}

const multiple = (n: number) => (n >= 100 ? "more than 100×" : n >= 10 ? `about ${Math.round(n)}×` : `about ${n.toFixed(1)}×`);

/** What would have to change, with the price as it is, for the verdict to flip. */
export function verdictBoundary(
  verdict: AgentVerdict,
  usd: number,
  market: Market | undefined,
  legs: { reserveHit: boolean; volumeHit: boolean },
): string | null {
  if (!market || verdict === "hold") return null;
  const volumeLine = usd / VOLUME_LIMIT;
  const reserveLine = usd / RESERVE_LIMIT;
  if (verdict === "alert") {
    const needs = [
      legs.volumeHit ? `24h volume rose above ${formatUsd(volumeLine)}` : null,
      legs.reserveHit ? `DEX reserves rose above ${formatUsd(reserveLine)}` : null,
    ].filter(Boolean);
    if (!needs.length) return null;
    return `With the price unchanged, the warning clears only if ${needs.join(" and ")}.`;
  }
  if (usd < MIN_WARNING_USD) {
    if (!(usd > 0)) return null;
    return `The price would have to rise ${multiple(MIN_WARNING_USD / usd)} before this release reaches the ${formatUsd(MIN_WARNING_USD)} floor.`;
  }
  const flips = [
    market.volumeUsd !== null && market.volumeUsd !== undefined ? `24h volume fell to ${formatUsd(volumeLine)}` : null,
    market.reserveUsd !== null && market.reserveUsd !== undefined ? `DEX reserves fell to ${formatUsd(reserveLine)}` : null,
  ].filter(Boolean);
  if (!flips.length) return null;
  return `With the price unchanged, it becomes a warning if ${flips.join(" or ")}.`;
}

export function reasonAbout(input: ReasoningInput, events: RadarEvent[] | undefined, nowIso: string, runHistory?: RunRecord[]): AgentReasoning {
  const decided = decide(input, events, nowIso);
  return { ...decided, trend: lineTrend(input.key, decided.verdict, decided.pressure, runHistory, nowIso) };
}

function decide(input: ReasoningInput, events: RadarEvent[] | undefined, nowIso: string): Omit<AgentReasoning, "trend"> {
  const { symbol, usd, market, releaseCount } = input;
  const when = formatShortUtc(input.scheduledAt).replace(/:\d\d UTC$/, " UTC");
  const size = `${formatUsd(usd)}${releaseCount > 1 ? ` across ${releaseCount} same-time releases` : ""}`;
  const history = recipientHistory(input.mint, symbol, events, nowIso);
  const base = { key: input.key, symbol, mint: input.mint, scheduledAt: input.scheduledAt, usd, history };
  const followUp = `After ${when}, look for the claim and trace the first outgoing transaction on Solana.`;

  const schedule: DecisionCheck = {
    id: "schedule",
    label: "Schedule",
    observed: input.verified ? "Escrow read from finalized Solana state" : "Not verified on-chain",
    rule: "Must be verified",
    result: input.verified ? "hit" : "unknown",
  };

  if (!market) {
    return {
      ...base,
      verdict: "hold",
      verdictLabel: "No price",
      confidence: "low",
      confidenceWhy: "CoinGecko returned no price, so the release can't be sized.",
      reason: `${symbol} unlocks at ${when}, but CoinGecko has no price for it, so the agent can't size the release and leaves it unrated rather than guessing.`,
      checks: [schedule],
      next: "Ask CoinGecko again on the next run.",
      pressure: null,
      boundary: null,
    };
  }

  const reserveRatio = ratioOf(usd, market.reserveUsd);
  const volumeRatio = ratioOf(usd, market.volumeUsd);
  const reserveHit = reserveRatio !== null && usd >= MIN_WARNING_USD && reserveRatio >= RESERVE_LIMIT;
  const volumeHit = volumeRatio !== null && usd >= MIN_WARNING_USD && volumeRatio >= VOLUME_LIMIT;
  const pressures = [reserveRatio !== null ? reserveRatio / RESERVE_LIMIT : null, volumeRatio !== null ? volumeRatio / VOLUME_LIMIT : null]
    .filter((p): p is number => p !== null);
  const pressure = pressures.length ? Math.max(...pressures) : null;
  const unknownLegs = (reserveRatio === null ? 1 : 0) + (volumeRatio === null ? 1 : 0);

  const checks: DecisionCheck[] = [
    schedule,
    {
      id: "floor",
      label: "Release size",
      observed: size,
      rule: `At least ${formatUsd(MIN_WARNING_USD)}`,
      result: usd >= MIN_WARNING_USD ? "hit" : "clear",
    },
    {
      id: "reserves",
      label: "Vs DEX reserves",
      observed: legObserved(usd, market.reserveUsd, "Reserves"),
      rule: `${RESERVE_LIMIT.toFixed(2)}× or more`,
      pressure: reserveRatio === null ? undefined : reserveRatio / RESERVE_LIMIT,
      result: reserveRatio === null ? "unknown" : reserveRatio >= RESERVE_LIMIT ? "hit" : "clear",
    },
    {
      id: "volume",
      label: "Vs 24h volume",
      observed: legObserved(usd, market.volumeUsd, "Volume"),
      rule: `${VOLUME_LIMIT.toFixed(2)}× or more`,
      pressure: volumeRatio === null ? undefined : volumeRatio / VOLUME_LIMIT,
      result: volumeRatio === null ? "unknown" : volumeRatio >= VOLUME_LIMIT ? "hit" : "clear",
    },
    {
      id: "thin",
      label: "Pool depth",
      observed: market.reserveUsd === null ? "Reserves unavailable" : `${formatUsd(market.reserveUsd)} in reserves`,
      rule: `Thin below ${formatUsd(THIN_POOL_RESERVE_USD)}`,
      result: market.reserveUsd === null ? "unknown" : input.thinPool ? "hit" : "clear",
    },
  ];

  const boundary = (verdict: AgentVerdict) => verdictBoundary(verdict, usd, market, { reserveHit, volumeHit });
  const thinNote = input.thinPool ? ` The pool is thin, with under ${formatUsd(THIN_POOL_RESERVE_USD)} in DEX reserves.` : "";
  const legText = (denominator: number | null, noun: string) => {
    const ratio = denominator !== null && denominator > 0 ? formatRatio(usd, denominator) : null;
    return ratio ? `${ratio} its ${noun}` : null;
  };

  if (input.activeWarning) {
    const fired = [volumeHit ? legText(market.volumeUsd, "24h volume") : null, reserveHit ? legText(market.reserveUsd, "DEX reserves") : null]
      .filter(Boolean)
      .join(" and ");
    const both = reserveHit && volumeHit;
    const strong = pressure !== null && pressure >= 5;
    const confidence: Confidence = both || (strong && unknownLegs === 0) ? "high" : unknownLegs > 0 ? "low" : "medium";
    const confidenceWhy = both
      ? "Both liquidity tests fired."
      : strong && unknownLegs === 0
        ? `One test fired at ${pressure!.toFixed(1)} times its line; the other stayed under.`
        : unknownLegs > 0
          ? "Only one liquidity test could run; the other input is missing."
          : "One of two liquidity tests fired; the other stayed under its line.";
    return {
      ...base,
      verdict: "alert",
      verdictLabel: "Alert",
      confidence,
      confidenceWhy,
      reason: `${symbol} releases ${size} at ${when}. That is ${fired || "past a liquidity line"}, so the agent raises a market warning.${thinNote}`,
      checks,
      next: followUp,
      pressure,
      boundary: boundary("alert"),
    };
  }

  if (usd < MIN_WARNING_USD) {
    return {
      ...base,
      verdict: "skip",
      verdictLabel: "Skip",
      confidence: "high",
      confidenceWhy: "Below the size floor, so liquidity can't change the call.",
      reason: `${symbol} releases only ${size}, under the ${formatUsd(MIN_WARNING_USD)} floor, so the agent skips it whatever the liquidity.${thinNote}`,
      checks,
      next: followUp,
      pressure,
      boundary: boundary("skip"),
    };
  }

  if (market.warningStatus === "indeterminate" || (unknownLegs > 0 && !reserveHit && !volumeHit)) {
    const missing = [reserveRatio === null ? "DEX reserves" : null, volumeRatio === null ? "24h volume" : null].filter(Boolean).join(" or ");
    return {
      ...base,
      verdict: "hold",
      verdictLabel: "Hold",
      confidence: "low",
      confidenceWhy: `CoinGecko gave no usable ${missing}.`,
      reason: `${symbol} releases ${size} at ${when}, but CoinGecko reports no usable ${missing}, so the agent can't rule a warning in or out and keeps watching.`,
      checks,
      next: "Re-price on the next hourly run and decide once both inputs are present.",
      pressure,
      boundary: boundary("hold"),
    };
  }

  if (market.warning) {
    return {
      ...base,
      verdict: "hold",
      verdictLabel: "Hold",
      confidence: "low",
      confidenceWhy: "The market snapshot is too old to act on.",
      reason: `${symbol} crossed a line on an older market snapshot, but that snapshot is no longer fresh, so the agent holds the warning until it re-prices.`,
      checks,
      next: "Re-price on the next hourly run.",
      pressure,
      boundary: boundary("hold"),
    };
  }

  const parts = [legText(market.volumeUsd, "24h volume"), legText(market.reserveUsd, "DEX reserves")].filter(Boolean).join(" and ");
  const confidence: Confidence = pressure === null ? "medium" : pressure < 0.5 ? "high" : pressure < 0.8 ? "medium" : "low";
  const confidenceWhy =
    pressure === null
      ? "No liquidity ratio could be computed."
      : pressure < 0.5
        ? "Well inside both lines."
        : pressure < 0.8
          ? "Inside the lines with some room."
          : `Close to a line (${Math.round(pressure * 100)}% of the way), so a price move could flip it.`;
  return {
    ...base,
    verdict: "skip",
    verdictLabel: "Skip",
    confidence,
    confidenceWhy,
    reason: `${symbol} releases ${size} at ${when}, which is ${parts}. Both are under their lines, so the agent stays quiet.${thinNote}`,
    checks,
    next: confidence === "low" ? `Re-price on the next hourly run; this one is close. ${followUp}` : followUp,
    pressure,
    boundary: boundary("skip"),
  };
}

/** The decisions worth showing: every alert and hold, then the skips closest to a line. */
export function featuredReasoning(groups: CliffGroup[], events: RadarEvent[], nowIso: string, extraSkips = 3, runHistory?: RunRecord[]): AgentReasoning[] {
  const now = Date.parse(nowIso);
  const all = groups
    .filter(group => Date.parse(group.scheduledAt) > now && group.primary.scheduleState === "verified" && group.market)
    .map(group => reasonAbout(groupInput(group), events, nowIso, runHistory));
  const alerts = all.filter(r => r.verdict === "alert").sort((a, b) => b.usd - a.usd);
  const holds = all.filter(r => r.verdict === "hold");
  const skips = all
    .filter(r => r.verdict === "skip" && r.usd >= MIN_WARNING_USD)
    .sort((a, b) => (b.pressure ?? 0) - (a.pressure ?? 0))
    .slice(0, extraSkips);
  return [...alerts, ...holds, ...skips];
}

export function verdictCounts(groups: CliffGroup[], events: RadarEvent[], nowIso: string) {
  const now = Date.parse(nowIso);
  const counts = { alert: 0, hold: 0, skip: 0, high: 0, medium: 0, low: 0 };
  for (const group of groups) {
    if (!(Date.parse(group.scheduledAt) > now && group.primary.scheduleState === "verified" && group.market)) continue;
    const r = reasonAbout(groupInput(group), events, nowIso);
    counts[r.verdict] += 1;
    counts[r.confidence] += 1;
  }
  return counts;
}

export function eventInput(event: RadarEvent, activeWarning: boolean, thinPool: boolean): ReasoningInput {
  const market = event.market;
  const grouped = Boolean(market?.groupCount && market.groupCount > 1 && market.groupEstimatedUsd !== undefined);
  return {
    key: event.id,
    symbol: event.symbol,
    mint: event.mint,
    scheduledAt: event.scheduledAt,
    usd: grouped ? market!.groupEstimatedUsd! : (market?.estimatedUsd ?? 0),
    market,
    releaseCount: grouped ? market!.groupCount! : 1,
    activeWarning,
    thinPool,
    verified: event.scheduleState === "verified",
  };
}

/** Only upcoming, verified, priced cliffs get a verdict; past cliffs are followed up as receipts instead. */
export function isDecidable(event: RadarEvent, referenceIso: string) {
  return event.scheduleState === "verified" && Boolean(event.market) && Date.parse(event.scheduledAt) > Date.parse(referenceIso);
}
