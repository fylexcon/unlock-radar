import { formatUsd, formatUtcTimestamp } from "../app/format";
import { MAX_SNAPSHOT_AGE_MS } from "./cadence";
import type { EventStateKey, Feed, RadarEvent, RadarUpdate } from "./types";
import { addDecimalStrings, applyCliffGroupThresholds, cliffGroupKey, isThinPool } from "./watchlist";

export type ReplayStep = {
  id: string;
  at: string;
  clockMs: number;
  label: string;
  description: string;
  symbol: string;
  stage: "schedule" | "withdrawal" | "movement";
};

const STATE_PRIORITY: Record<EventStateKey, number> = {
  canceled: 5,
  new_lock: 4,
  transfer: 4,
  withdrawn: 3,
  warning: 2,
  scheduled: 1,
};

function formatDuration(fromIso: string, toIso: string): string | null {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  const diffSec = Math.round((to - from) / 1000);
  const sign = diffSec < 0 ? "-" : "+";
  const abs = Math.abs(diffSec);
  if (abs < 60) return `${sign}${abs}s`;
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  if (days > 0) return `${sign}${days}d ${hours}h`;
  if (hours > 0) return `${sign}${hours}h ${minutes}m`;
  return `${sign}${minutes}m ${seconds}s`;
}

function formatShare(part: string, total: string): string | null {
  const p = Number(part);
  const t = Number(total);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return null;
  return `${((p / t) * 100).toFixed(2)}%`;
}

function formatCompactAmount(raw: string): string {
  const [whole, frac] = raw.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (!frac) return grouped;
  const trimmed = frac.slice(0, 2).replace(/0+$/, "");
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

export function relockSummary(event: RadarEvent): string {
  if (event.movement?.kind !== "new_lock") return "";
  const amount = Number(event.movement.amount);
  const display = amount >= 1_000_000 ? `${(amount / 1_000_000).toFixed(2)}M` : event.movement.amount;
  const share = event.withdrawal && formatShare(event.movement.amount, event.withdrawal.amount);
  return `The first outgoing transaction included a verified ${display} ${event.symbol} relock${share ? ` (${share} of the claim)` : ""}.`;
}

export function buildReplaySteps(events: RadarEvent[]): ReplayStep[] {
  const raw: ReplayStep[] = [];
  for (const event of events) {
    const schedMs = Date.parse(event.scheduledAt);
    if (!Number.isNaN(schedMs)) {
      raw.push({
        id: `${event.id}:schedule`,
        at: event.scheduledAt,
        clockMs: schedMs,
        label: "1. Cliff Scheduled",
        description: `${event.symbol} escrow cliff unlocked; awaiting on-chain withdrawal.`,
        symbol: event.symbol,
        stage: "schedule",
      });
    }
    if (event.withdrawal) {
      const wMs = Date.parse(event.withdrawal.at);
      if (!Number.isNaN(wMs)) {
        const delta = formatDuration(event.scheduledAt, event.withdrawal.at);
        raw.push({
          id: `${event.id}:withdrawal`,
          at: event.withdrawal.at,
          clockMs: wMs,
          label: "2. Withdrawal Confirmed",
          description: `Streamflow claim credited recipient token account${delta ? ` (${delta} after cliff)` : ""}.`,
          symbol: event.symbol,
          stage: "withdrawal",
        });
      }
    }
    if (event.movement) {
      const mMs = Date.parse(event.movement.at);
      if (!Number.isNaN(mMs)) {
        const delta = event.withdrawal ? formatDuration(event.withdrawal.at, event.movement.at) : null;
        const share = event.withdrawal ? formatShare(event.movement.amount, event.withdrawal.amount) : null;
        raw.push({
          id: `${event.id}:movement`,
          at: event.movement.at,
          clockMs: mMs,
          label: event.movement.kind === "new_lock" ? "3. Relock Confirmed" : "3. Transfer Confirmed",
          description:
            event.movement.kind === "new_lock"
              ? relockSummary(event)
              : `Same-mint debit transferred from recipient account${share ? ` (equivalent to ${share} of the claim amount)` : ""}${delta ? ` ${delta} later` : ""}.`,
          symbol: event.symbol,
          stage: "movement",
        });
      }
    }
  }

  raw.sort((a, b) => {
    if (a.clockMs !== b.clockMs) return a.clockMs - b.clockMs;
    const order = { schedule: 0, withdrawal: 1, movement: 2 };
    return order[a.stage] - order[b.stage];
  });

  return raw.map((step, index) => ({
    ...step,
    label:
      step.stage === "schedule"
        ? `${index + 1}. Cliff Scheduled`
        : step.stage === "withdrawal"
          ? `${index + 1}. Withdrawal Confirmed`
          : `${index + 1}. ${step.label.replace(/^\d+\.\s*/, "")}`,
  }));
}

export function isActiveWarning(
  event: RadarEvent,
  referenceIso: string,
  maxMarketAgeMs = MAX_SNAPSHOT_AGE_MS,
): boolean {
  if (event.scheduleState !== "verified") return false;
  if (event.marketState !== "fresh") return false;
  if (event.market?.warning !== true) return false;
  const refMs = Date.parse(referenceIso);
  const schedMs = Date.parse(event.scheduledAt);
  const marketMs = Date.parse(event.market.at);
  if (Number.isNaN(refMs) || Number.isNaN(schedMs) || Number.isNaN(marketMs)) return false;
  if (schedMs <= refMs) return false;
  return refMs - marketMs <= maxMarketAgeMs;
}

export function deriveEventBadge(
  event: RadarEvent,
  referenceIso: string,
): { label: string; tone: "emerald" | "amber" | "sky" | "slate" } {
  if (event.scheduleState === "canceled") {
    return { label: "Canceled · Schedule Void", tone: "slate" };
  }
  if (event.movement) {
    return event.movement.kind === "new_lock"
      ? { label: "Relocked · New Escrow", tone: "emerald" }
      : { label: "Post-Claim Transfer", tone: "amber" };
  }
  if (event.withdrawal) {
    if (event.evidenceState === "incomplete_history") {
      return { label: "Withdrawn · History Incomplete", tone: "amber" };
    }
    if (event.evidenceState === "unavailable") {
      return { label: "Withdrawn · Follow-Up Unavailable", tone: "amber" };
    }
    if (event.evidenceState === "checked") {
      return { label: "Withdrawn · No Debit Observed", tone: "sky" };
    }
    return { label: "Withdrawn · Awaiting Follow-Up", tone: "sky" };
  }
  if (event.evidenceState === "incomplete_history") {
    return { label: "History Incomplete", tone: "amber" };
  }
  if (event.evidenceState === "unavailable") {
    return { label: "History Unavailable", tone: "amber" };
  }
  const refMs = Date.parse(referenceIso);
  const schedMs = Date.parse(event.scheduledAt);
  if (!Number.isNaN(refMs) && !Number.isNaN(schedMs) && schedMs > refMs) {
    return { label: "Scheduled Cliff", tone: "slate" };
  }
  return { label: "Cliff Reached · Awaiting Claim", tone: "sky" };
}

// Keep the original alert time and ID, but never pair the latest card with a prior quote.
export function warningSummary(event?: RadarEvent): string {
  const market = event?.market;
  if (!market) return "Advance warning recorded. No current market quote.";
  const reserves = market.reserveUsd === null ? "reserves unavailable" : `reserves ${formatUsd(market.reserveUsd)}`;
  const volume = market.volumeUsd === null ? "24h vol unavailable" : `24h vol ${formatUsd(market.volumeUsd)}`;
  const thin = isThinPool(market) ? " Thin pool." : "";
  if (market.groupCount && market.groupCount > 1 && market.groupEstimatedUsd !== undefined) {
    return `Advance warning recorded. ${market.groupCount} releases at the same time · ${formatUsd(market.groupEstimatedUsd)} combined as of ${formatUtcTimestamp(market.at)} (${reserves}, ${volume}).${thin}`;
  }
  return `Advance warning recorded. Estimated unlock value ${formatUsd(market.estimatedUsd)} as of ${formatUtcTimestamp(market.at)} (${reserves}, ${volume}).${thin}`;
}

export function deriveEventUpdates(
  event: RadarEvent,
  nowIso: string,
): Omit<RadarUpdate, "recordedAt">[] {
  const candidates: Omit<RadarUpdate, "recordedAt">[] = [];
  const nowMs = Date.parse(nowIso);
  const schedMs = Date.parse(event.scheduledAt);
  const cliffReached = !Number.isNaN(nowMs) && !Number.isNaN(schedMs) && schedMs <= nowMs;

  if (event.scheduleState === "canceled") {
    candidates.push({
      id: `${event.id}:canceled`,
      eventId: event.id,
      symbol: event.symbol,
      state: "canceled",
      at: event.canceledAt ?? nowIso,
      summary: "Streamflow schedule canceled on-chain; active unlock warnings suppressed.",
    });
  } else if (!cliffReached) {
    if (isActiveWarning(event, nowIso) && event.market) {
      candidates.push({
        id: `${event.id}:warning`,
        eventId: event.id,
        symbol: event.symbol,
        state: "warning",
        at: event.market.at,
        summary: warningSummary(event),
      });
    } else {
      candidates.push({
        id: `${event.id}:scheduled`,
        eventId: event.id,
        symbol: event.symbol,
        state: "scheduled",
        at: event.scheduledAt,
        summary: `Streamflow cliff scheduled for ${formatCompactAmount(event.amount)} ${event.symbol} at ${event.scheduledAt.slice(0, 16).replace("T", " ")} UTC.`,
      });
    }
  } else {
    candidates.push({
      id: `${event.id}:scheduled`,
      eventId: event.id,
      symbol: event.symbol,
      state: "scheduled",
      at: event.scheduledAt,
      summary: `Streamflow cliff scheduled for ${formatCompactAmount(event.amount)} ${event.symbol}.`,
    });
  }

  if (event.withdrawal) {
    const delta = formatDuration(event.scheduledAt, event.withdrawal.at);
    candidates.push({
      id: `${event.id}:withdrawn`,
      eventId: event.id,
      symbol: event.symbol,
      state: "withdrawn",
      at: event.withdrawal.at,
      txSignature: event.withdrawal.signature,
      summary: `Confirmed Streamflow withdrawal of ${formatCompactAmount(event.withdrawal.amount)} ${event.symbol}${delta ? ` (${delta} after cliff)` : ""}.`,
    });
  }

  if (event.movement) {
    const delta = event.withdrawal ? formatDuration(event.withdrawal.at, event.movement.at) : null;
    const share = event.withdrawal ? formatShare(event.movement.amount, event.withdrawal.amount) : null;
    candidates.push({
      id: `${event.id}:${event.movement.kind}`,
      eventId: event.id,
      symbol: event.symbol,
      state: event.movement.kind,
      at: event.movement.at,
      txSignature: event.movement.signature,
      summary:
        event.movement.kind === "new_lock"
          ? relockSummary(event)
          : `Confirmed same-mint debit of ${formatCompactAmount(event.movement.amount)} ${event.symbol}${share ? ` (equivalent to ${share} of the claim amount)` : ""}${delta ? ` ${delta} later` : ""}.`,
    });
  }

  return candidates;
}

export function mergeUpdates(
  previousUpdates: RadarUpdate[] | undefined,
  events: RadarEvent[],
  nowIso: string,
): { updates: RadarUpdate[]; newUpdates: number; suppressedDuplicates: number } {
  const normalized = applyCliffGroupThresholds(events);
  const map = new Map<string, RadarUpdate>();
  for (const existing of previousUpdates ?? []) {
    map.set(existing.id, existing);
  }

  const nowMs = Date.parse(nowIso);
  // Group upcoming non-canceled releases sharing (mint, scheduledAt) so one
  // warning or scheduled update represents the simultaneous cliff event.
  const upcomingGroups = new Map<string, RadarEvent[]>();
  for (const event of normalized) {
    if (event.scheduleState === "canceled") continue;
    const schedMs = Date.parse(event.scheduledAt);
    if (!Number.isNaN(nowMs) && !Number.isNaN(schedMs) && schedMs <= nowMs) continue;
    const key = cliffGroupKey(event.mint, event.scheduledAt);
    const list = upcomingGroups.get(key);
    if (list) list.push(event);
    else upcomingGroups.set(key, [event]);
  }

  const secondaryIds = new Set<string>();
  const groupScheduledSummary = new Map<string, string>();
  for (const members of upcomingGroups.values()) {
    if (members.length < 2) continue;
    const ordered = [...members].sort(
      (a, b) => Number(b.amount) - Number(a.amount) || a.id.localeCompare(b.id),
    );
    const primary = ordered[0];
    const groupCount = Math.max(ordered.length, primary.market?.groupCount ?? ordered.length);
    const combinedAmount = addDecimalStrings(ordered.map((item) => item.amount));
    groupScheduledSummary.set(
      primary.id,
      `${groupCount} releases at the same time scheduled for ${formatCompactAmount(combinedAmount)} ${primary.symbol} at ${primary.scheduledAt.slice(0, 16).replace("T", " ")} UTC.`,
    );
    for (const member of ordered.slice(1)) {
      secondaryIds.add(member.id);
      map.delete(`${member.id}:warning`);
      map.delete(`${member.id}:scheduled`);
    }
  }

  let newUpdates = 0;
  let suppressedDuplicates = 0;

  for (const event of normalized) {
    if (event.scheduleState === "canceled") {
      map.delete(`${event.id}:warning`);
      map.delete(`${event.id}:scheduled`);
    }
    for (const rawCandidate of deriveEventUpdates(event, nowIso)) {
      if (
        secondaryIds.has(event.id) &&
        (rawCandidate.state === "warning" || rawCandidate.state === "scheduled")
      ) {
        continue;
      }
      const candidate =
        rawCandidate.state === "scheduled" && groupScheduledSummary.has(event.id)
          ? { ...rawCandidate, summary: groupScheduledSummary.get(event.id)! }
          : rawCandidate;
      if (
        map.has(candidate.id) ||
        (candidate.state === "scheduled" && map.has(`${event.id}:warning`))
      ) {
        suppressedDuplicates += 1;
      } else {
        map.set(candidate.id, { ...candidate, recordedAt: nowIso });
        newUpdates += 1;
      }
    }
  }

  for (const event of normalized) {
    const warning = map.get(event.id + ":warning");
    if (warning) map.set(warning.id, { ...warning, summary: warningSummary(event) });
  }

  const updates = Array.from(map.values()).sort((a, b) => {
    const diff = Date.parse(b.at) - Date.parse(a.at);
    if (!Number.isNaN(diff) && diff !== 0) return diff;
    const priorityDiff = STATE_PRIORITY[b.state] - STATE_PRIORITY[a.state];
    if (priorityDiff !== 0) return priorityDiff;
    return a.id.localeCompare(b.id);
  });

  return { updates, newUpdates, suppressedDuplicates };
}

export function projectEventAtClock(event: RadarEvent, clockMs: number): RadarEvent {
  const withdrawalVisible =
    event.withdrawal && Date.parse(event.withdrawal.at) <= clockMs ? event.withdrawal : undefined;
  const movementVisible =
    withdrawalVisible && event.movement && Date.parse(event.movement.at) <= clockMs
      ? event.movement
      : undefined;

  const evidenceState: RadarEvent["evidenceState"] = withdrawalVisible
    ? (event.evidenceState ?? "checked")
    : "awaiting";

  return {
    ...event,
    withdrawal: withdrawalVisible,
    movement: movementVisible,
    evidenceState,
  };
}

export function projectFeedAtClock(feed: Feed, clockMs: number): Feed {
  const clockIso = new Date(clockMs).toISOString();
  const events = feed.events.map((event) => projectEventAtClock(event, clockMs));
  const existingById = new Map((feed.updates ?? []).map((update) => [update.id, update]));
  const { updates: rawUpdates } = mergeUpdates(undefined, events, clockIso);
  const updates = rawUpdates.map((update) => ({
    ...update,
    recordedAt: existingById.get(update.id)?.recordedAt ?? update.at,
  }));
  return {
    ...feed,
    checkedAt: clockIso,
    events,
    updates,
  };
}
