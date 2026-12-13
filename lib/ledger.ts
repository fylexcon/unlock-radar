import { isActiveWarning } from "./state";
import type { Feed, RadarEvent, RadarUpdate } from "./types";
import { cliffGroupKey } from "./watchlist";

// The outcomes ledger: for every cliff warning the agent recorded, what the
// chain showed next. It reads only recorded fields (warning updates, event
// receipts and receipt updates) and never fills a gap by inference.

export type LedgerStatus =
  | "awaiting_cliff" // cliff is still ahead of the snapshot
  | "canceled" // schedule canceled on-chain
  | "awaiting_claim" // cliff passed, no withdrawal recorded yet
  | "claimed" // withdrawal recorded, no outgoing transfer recorded yet
  | "transferred" // first same-mint debit after the claim was a plain transfer
  | "relocked" // first same-mint debit after the claim funded a new Streamflow escrow
  | "unknown" // cliff passed, but transaction history was incomplete or unavailable
  | "untracked"; // the escrow is no longer in the snapshot and no receipt was recorded

export type LedgerReceipt = {
  signature: string;
  at: string;
  amount?: string;
  /** The recorded update text, when the receipt comes from update history only. */
  summary?: string;
};

export type LedgerMovement = LedgerReceipt & {
  kind: "new_lock" | "transfer";
  destination?: string;
  additionalTransfers?: { amount: string; destination: string }[];
};

export type LedgerMember = {
  eventId: string;
  escrow: string;
  amount?: string;
  status: LedgerStatus;
  evidenceState?: RadarEvent["evidenceState"];
  claim?: LedgerReceipt;
  movement?: LedgerMovement;
  canceledAt?: string;
  /** "event": read from the latest snapshot's event. "updates": from recorded update history only. */
  source: "event" | "updates";
};

export type LedgerEntry = {
  warningId: string;
  symbol: string;
  mint?: string;
  scheduledAt: string;
  /** When the warning was first issued (the market quote time of that first warning). */
  warnedAt: string;
  /** When the worker recorded it. */
  recordedAt: string;
  /** Escrows releasing the same mint at the same time, as grouped by the app. */
  releaseCount: number;
  members: LedgerMember[];
  /** True when at least one escrow of the group is in the latest snapshot. */
  tracked: boolean;
  cliffPassed: boolean;
  status: LedgerStatus;
  /** For a cliff still ahead: whether the warning is still active in the latest snapshot. */
  warningActive?: boolean;
  /** Latest recorded valuation. Re-quoted every run, so not the value at warning time. */
  latestEstimate?: { usd: number; at: string; combined: boolean };
};

export type LedgerSummary = {
  warned: number;
  cliffPassed: number;
  claimed: number;
  moved: number;
  relocked: number;
  transferred: number;
  /** Cliff passed and no claim recorded (awaiting claim, unknown history or no longer tracked). */
  unresolved: number;
  awaitingCliff: number;
  canceled: number;
  untracked: number;
};

export type Ledger = {
  asOf: string;
  entries: LedgerEntry[];
  summary: LedgerSummary;
  nextCliff?: { symbol: string; scheduledAt: string };
};

const RANK: Record<LedgerStatus, number> = {
  relocked: 7,
  transferred: 6,
  claimed: 5,
  unknown: 4,
  awaiting_claim: 3,
  awaiting_cliff: 2,
  canceled: 1,
  untracked: 0,
};

/** Event ids are `${escrow}:${scheduledAt}`; base58 escrows contain no colon. */
export function splitEventId(eventId: string): { escrow: string; scheduledAt: string } {
  const i = eventId.indexOf(":");
  return i < 0 ? { escrow: eventId, scheduledAt: "" } : { escrow: eventId.slice(0, i), scheduledAt: eventId.slice(i + 1) };
}

function passed(scheduledAt: string, asOfMs: number): boolean {
  const ms = Date.parse(scheduledAt);
  return Number.isFinite(ms) && Number.isFinite(asOfMs) && ms <= asOfMs;
}

export function memberFromEvent(event: RadarEvent, asOfMs: number): LedgerMember {
  const claim = event.withdrawal && {
    signature: event.withdrawal.signature, at: event.withdrawal.at, amount: event.withdrawal.amount,
  };
  const movement = event.movement && {
    signature: event.movement.signature,
    at: event.movement.at,
    amount: event.movement.amount,
    kind: event.movement.kind,
    destination: event.movement.destination,
    ...(event.movement.additionalTransfers ? { additionalTransfers: event.movement.additionalTransfers } : {}),
  };
  let status: LedgerStatus;
  if (event.scheduleState === "canceled") status = "canceled";
  else if (movement) status = movement.kind === "new_lock" ? "relocked" : "transferred";
  else if (claim) status = "claimed";
  else if (!passed(event.scheduledAt, asOfMs)) status = "awaiting_cliff";
  else if (event.evidenceState === "incomplete_history" || event.evidenceState === "unavailable" ||
    event.scheduleState === "unavailable") status = "unknown";
  else status = "awaiting_claim";
  return {
    eventId: event.id,
    escrow: event.escrow,
    amount: event.amount,
    status,
    ...(event.evidenceState ? { evidenceState: event.evidenceState } : {}),
    ...(claim ? { claim } : {}),
    ...(movement ? { movement } : {}),
    ...(event.canceledAt ? { canceledAt: event.canceledAt } : {}),
    source: "event",
  };
}

function receiptUpdate(byId: Map<string, RadarUpdate>, id: string): LedgerReceipt | undefined {
  const update = byId.get(id);
  if (!update?.txSignature) return;
  return { signature: update.txSignature, at: update.at, summary: update.summary };
}

/** A warned escrow that left the snapshot: only its recorded receipt updates remain. */
function memberFromUpdates(eventId: string, byId: Map<string, RadarUpdate>): LedgerMember {
  const claim = receiptUpdate(byId, `${eventId}:withdrawn`);
  const relock = receiptUpdate(byId, `${eventId}:new_lock`);
  const transfer = receiptUpdate(byId, `${eventId}:transfer`);
  const movement: LedgerMovement | undefined = relock
    ? { ...relock, kind: "new_lock" }
    : transfer ? { ...transfer, kind: "transfer" } : undefined;
  const canceled = byId.get(`${eventId}:canceled`);
  const status: LedgerStatus = canceled ? "canceled"
    : movement ? (movement.kind === "new_lock" ? "relocked" : "transferred")
    : claim ? "claimed" : "untracked";
  return {
    eventId,
    escrow: splitEventId(eventId).escrow,
    status,
    ...(claim ? { claim } : {}),
    ...(movement ? { movement } : {}),
    ...(canceled ? { canceledAt: canceled.at } : {}),
    source: "updates",
  };
}

function groupStatus(members: LedgerMember[], cliffPassed: boolean): LedgerStatus {
  if (members.some((m) => m.status === "relocked")) return "relocked";
  if (members.some((m) => m.status === "transferred")) return "transferred";
  if (members.some((m) => m.status === "claimed")) return "claimed";
  const live = members.filter((m) => m.status !== "canceled");
  if (!live.length) return members.length ? "canceled" : "untracked";
  if (live.every((m) => m.status === "untracked")) return "untracked";
  if (!cliffPassed) return "awaiting_cliff";
  if (live.some((m) => m.status === "unknown")) return "unknown";
  return "awaiting_claim";
}

function byAmountDesc(a: RadarEvent, b: RadarEvent) {
  return Number(b.amount) - Number(a.amount) || a.id.localeCompare(b.id);
}

export function buildLedger(feed: Pick<Feed, "checkedAt" | "events" | "updates">): Ledger {
  const asOf = feed.checkedAt;
  const asOfMs = Date.parse(asOf);
  const updates = feed.updates ?? [];
  const byId = new Map(updates.map((update) => [update.id, update]));
  const eventsById = new Map(feed.events.map((event) => [event.id, event]));
  const warnings = updates
    .filter((update) => update.state === "warning")
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));

  const entries = new Map<string, LedgerEntry>();
  for (const warning of warnings) {
    const warned = eventsById.get(warning.eventId);
    const key = warned ? cliffGroupKey(warned.mint, warned.scheduledAt) : `untracked:${warning.eventId}`;
    if (entries.has(key)) continue; // The earliest warning for a group stands.

    const scheduledAt = warned?.scheduledAt ?? splitEventId(warning.eventId).scheduledAt;
    const cliffPassed = passed(scheduledAt, asOfMs);
    const groupEvents = warned
      ? feed.events.filter((event) => cliffGroupKey(event.mint, event.scheduledAt) === key).sort(byAmountDesc)
      : [];
    const members = groupEvents.length
      ? groupEvents.map((event) => memberFromEvent(event, asOfMs))
      : [memberFromUpdates(warning.eventId, byId)];
    const market = groupEvents.find((event) => event.market)?.market;
    const combined = !!market?.groupCount && market.groupCount > 1 && market.groupEstimatedUsd !== undefined;
    const entry: LedgerEntry = {
      warningId: warning.id,
      symbol: warned?.symbol ?? warning.symbol,
      ...(warned ? { mint: warned.mint } : {}),
      scheduledAt,
      warnedAt: warning.at,
      recordedAt: warning.recordedAt,
      releaseCount: Math.max(members.length, market?.groupCount ?? 0),
      members,
      tracked: groupEvents.length > 0,
      cliffPassed,
      status: groupStatus(members, cliffPassed),
      ...(groupEvents.length && !cliffPassed
        ? { warningActive: groupEvents.some((event) => isActiveWarning(event, asOf)) }
        : {}),
      ...(market && !cliffPassed
        ? { latestEstimate: { usd: combined ? market.groupEstimatedUsd! : market.estimatedUsd, at: market.at, combined } }
        : {}),
    };
    entries.set(key, entry);
  }

  const list = [...entries.values()].sort((a, b) =>
    Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) || a.warningId.localeCompare(b.warningId));
  const summary: LedgerSummary = {
    warned: list.length,
    cliffPassed: 0, claimed: 0, moved: 0, relocked: 0, transferred: 0,
    unresolved: 0, awaitingCliff: 0, canceled: 0, untracked: 0,
  };
  for (const entry of list) {
    const status = entry.status;
    if (status === "canceled") summary.canceled++;
    if (status === "untracked") summary.untracked++;
    if (status === "awaiting_cliff") summary.awaitingCliff++;
    if (!entry.cliffPassed || status === "canceled") continue;
    summary.cliffPassed++;
    if (RANK[status] >= RANK.claimed) summary.claimed++;
    if (status === "relocked" || status === "transferred") summary.moved++;
    if (status === "relocked") summary.relocked++;
    if (status === "transferred") summary.transferred++;
    if (RANK[status] < RANK.claimed) summary.unresolved++;
  }
  const next = list.find((entry) => !entry.cliffPassed && entry.status !== "canceled");
  return {
    asOf,
    entries: list,
    summary,
    ...(next ? { nextCliff: { symbol: next.symbol, scheduledAt: next.scheduledAt } } : {}),
  };
}

export type HistoricalExample = {
  symbol: string;
  mint: string;
  scheduledAt: string;
  member: LedgerMember;
};

/** The recorded NEET replay, kept apart from live warnings and every count. */
export function buildHistoricalExample(replay: Pick<Feed, "mode" | "checkedAt" | "events">): HistoricalExample | undefined {
  if (replay.mode !== "replay") return;
  const event = replay.events.find((item) => item.withdrawal);
  if (!event) return;
  return {
    symbol: event.symbol,
    mint: event.mint,
    scheduledAt: event.scheduledAt,
    member: memberFromEvent(event, Date.parse(replay.checkedAt)),
  };
}
