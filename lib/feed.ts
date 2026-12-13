import transactions from "../fixtures/neet-transactions.json";
import dogeMarket from "../fixtures/doge-market.json";
import { snapshotMode } from "./cadence";
import { mergeUpdates, relockSummary, warningSummary } from "./state";
import { storedFeed } from "./store";
import { observeMovement, observeWithdrawal, type Transaction } from "./transactions";
import { applyCliffGroupThresholds, assessMarket, DOGE, eventFromSchedule, NEET } from "./watchlist";
import type { Feed, Movement, RadarEvent, Withdrawal } from "./types";

export type { Feed, RadarEvent } from "./types";

function debitsTokenAccount(tx: Transaction, mint: string, account: string): boolean {
  const index = tx.transaction.message.accountKeys.findIndex((key) => key.pubkey === account);
  if (index < 0) return false;
  const before = tx.meta?.preTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  const after = tx.meta?.postTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  return BigInt(before?.uiTokenAmount.amount ?? 0) > BigInt(after?.uiTokenAmount.amount ?? 0);
}

function verifyRecordedNeet(
  recorded: Transaction[],
  event: RadarEvent,
): { withdrawal: Withdrawal; movement: Movement } {
  const ordered = [...recorded];
  if (ordered.some((tx) => tx.blockTime == null)) {
    throw new Error("Recorded NEET evidence contains a transaction with missing blockTime.");
  }
  ordered.sort((a, b) => a.blockTime! - b.blockTime!);

  let withdrawalIndex = -1;
  let withdrawal: Withdrawal | undefined;
  for (let i = 0; i < ordered.length; i += 1) {
    const candidate = observeWithdrawal(ordered[i], event, NEET.recipient);
    if (candidate) {
      withdrawalIndex = i;
      withdrawal = candidate;
      break;
    }
  }
  if (!withdrawal) throw new Error("Recorded NEET evidence failed to verify.");

  let movement: Movement | undefined;
  for (let i = withdrawalIndex + 1; i < ordered.length; i += 1) {
    const tx = ordered[i];
    if (!tx.meta || tx.meta.err) continue;
    if (!debitsTokenAccount(tx, event.mint, withdrawal.tokenAccount)) continue;
    const candidate = observeMovement(tx, event, withdrawal);
    if (!candidate || candidate.kind !== "new_lock") {
      throw new Error("Intervening same-mint debit occurred before recorded NEET relock.");
    }
    movement = candidate;
    break;
  }
  if (!movement) throw new Error("Recorded NEET evidence failed to verify.");
  return { withdrawal, movement };
}

export async function getReplay(): Promise<Feed> {
  const event = eventFromSchedule(NEET);
  const { withdrawal, movement } = verifyRecordedNeet(transactions as Transaction[], event);
  const replayEvent: RadarEvent = {
    ...event,
    scheduleState: "verified",
    scheduleSource: "recorded_fixture",
    scheduleVerifiedAt: NEET.scheduledAt,
    marketState: "missing",
    withdrawal,
    movement,
    evidenceState: "checked",
  };
  const { updates: merged } = mergeUpdates(undefined, [replayEvent], movement.at);
  const updates = merged.map((update) => ({
    ...update,
    recordedAt:
      update.state === "scheduled"
        ? replayEvent.scheduledAt
        : update.state === "withdrawn"
          ? withdrawal.at
          : update.state === "new_lock" || update.state === "transfer"
            ? movement.at
            : update.at,
  }));
  return {
    mode: "replay",
    checkedAt: movement.at,
    events: [replayEvent],
    updates,
  };
}

// Older feeds retain the original movement indefinitely. Match the exact receipt
// before adding details from the recorded transaction, without a new RPC call.
export function withRecordedTransfers(event: RadarEvent): RadarEvent {
  const { withdrawal, movement } = event;
  if (event.escrow !== NEET.escrow || !withdrawal || movement?.kind !== "new_lock" ||
      movement.additionalTransfers) return event;
  const tx = transactions.find((tx) => tx.transaction.signatures[0] === movement.signature);
  const receipt = tx && observeMovement(tx as Transaction, event, withdrawal);
  if (receipt?.kind !== movement.kind || receipt.amount !== movement.amount ||
      receipt.destination !== movement.destination || receipt.at !== movement.at) return event;
  return { ...event, movement: receipt };
}

export async function getLive(): Promise<Feed> {
  try {
    const feed = await storedFeed();
    if (feed) {
      const events = applyCliffGroupThresholds(feed.events.map(withRecordedTransfers));
      const updates = feed.updates?.map((update) => {
        if (update.state === "warning") {
          return { ...update, summary: warningSummary(events.find(event => event.id === update.eventId)) };
        }
        if (update.state !== "new_lock") return update;
        const event = events.find((event) => event.id === update.eventId &&
          event.movement?.kind === "new_lock" && event.movement.signature === update.txSignature);
        return event ? { ...update, summary: relockSummary(event) } : update;
      }) ?? mergeUpdates(undefined, events, feed.checkedAt).updates;
      const mode = snapshotMode(feed, Date.now());
      return { ...feed, mode, events, updates };
    }
  } catch {
    // The bundled source snapshot is available when storage is unreachable.
  }

  const dogeBase = eventFromSchedule(DOGE);
  const dogeEvent: RadarEvent = {
    ...dogeBase,
    scheduleState: "verified",
    scheduleSource: "recorded_fixture",
    scheduleVerifiedAt: dogeMarket.at,
    market: assessMarket(dogeBase.amount, dogeMarket),
    marketState: "stale",
    evidenceState: "awaiting",
  };

  const neetBase = eventFromSchedule(NEET);
  let withdrawal: Withdrawal | undefined;
  let movement: Movement | undefined;
  try {
    ({ withdrawal, movement } = verifyRecordedNeet(transactions as Transaction[], neetBase));
  } catch {
    withdrawal = undefined;
    movement = undefined;
  }
  const neetEvent: RadarEvent = {
    ...neetBase,
    scheduleState: "verified",
    scheduleSource: "recorded_fixture",
    scheduleVerifiedAt: NEET.scheduledAt,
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
