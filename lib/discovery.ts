import { Contract, decodeStream } from "@streamflow/stream";
import { formatAmount } from "./transactions";
import { eventFromSchedule, STREAMFLOW, WEEK } from "./watchlist";
import type { RadarEvent } from "./types";

export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;
type Account = { owner: string; data: [string, string] };
const SIZE = 1104;
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

export function decodeCliff(account: Account, nowMs: number) {
  const bytes = Buffer.from(account.data[0], "base64");
  if (account.owner !== STREAMFLOW || bytes.length !== SIZE) return;
  const stream = new Contract(decodeStream(bytes));
  if (stream.magic !== 4 || stream.version !== 4) return;
  if (stream.canceledAt) return stream;
  if (stream.period <= 0 || stream.start <= 0 || stream.cliff < stream.start ||
      stream.end < stream.cliff || stream.currentPauseStart || stream.lastRateChangeTime ||
      !stream.pauseCumulative.isZero() || stream.cliffAmount.isZero() ||
      stream.cliffAmount.gt(stream.depositedAmount)) return;
  // A closed account can still be needed to verify a past withdrawal.
  if (stream.cliff * 1000 > nowMs && (stream.closed || !stream.withdrawnAmount.isZero())) return;
  return stream;
}

async function accounts(rpc: Rpc, keys: string[], dataSlice?: { offset: number; length: number }) {
  const result = new Map<string, Account | null>();
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100);
    const { value } = await rpc<{ value: (Account | null)[] }>("getMultipleAccounts", [
      batch, { encoding: "base64", commitment: "finalized", dataSlice },
    ]);
    if (value.length !== batch.length) throw new Error("Incomplete Solana account batch.");
    value.forEach((account, index) => result.set(batch[index], account));
  }
  return result;
}

// Both SPL Token and Token-2022 store decimals and isInitialized at bytes 44–45.
async function mintDecimals(rpc: Rpc, mints: string[]) {
  const decimals = new Map<string, number>();
  const tokens = await accounts(rpc, [...new Set(mints)], { offset: 44, length: 2 });
  for (const [mint, token] of tokens) {
    if (!token || !TOKEN_PROGRAMS.has(token.owner)) continue;
    const data = Buffer.from(token.data[0], "base64");
    if (data.length === 2 && data[1] === 1) decimals.set(mint, data[0]);
  }
  return decimals;
}

export async function readPriorWatches(rpc: Rpc, prior: RadarEvent[]) {
  const escrows = await accounts(rpc, prior.map(event => event.escrow));
  const decimals = await mintDecimals(rpc, prior.map(event => event.mint));
  return { escrows, decimals };
}

// Read only the cliff timestamp and raw cliff amount for the broad scan. The
// slice is a prefilter. Every candidate is decoded again from a full account.
export async function discoverCliffs(rpc: Rpc, nowMs: number, watched: Set<string>): Promise<RadarEvent[]> {
  const rows = await rpc<{ pubkey: string; account: Account }[]>("getProgramAccounts", [
    STREAMFLOW, {
      commitment: "finalized", encoding: "base64",
      filters: [{ dataSize: SIZE }, { memcmp: { offset: 671, bytes: "1" } }],
      dataSlice: { offset: 441, length: 16 },
    },
  ]);
  const keys = new Set<string>();
  for (const { pubkey, account } of rows) {
    if (watched.has(pubkey) || account.owner !== STREAMFLOW) continue;
    const slice = Buffer.from(account.data[0], "base64");
    if (slice.length !== 16) throw new Error("Invalid Streamflow scan response.");
    const at = Number(slice.readBigUInt64LE(0)) * 1000;
    if (at > nowMs && at <= nowMs + WEEK && slice.readBigUInt64LE(8) > 0n) keys.add(pubkey);
  }

  const candidates = [];
  for (const [escrow, account] of await accounts(rpc, [...keys].sort())) {
    if (!account) continue;
    try {
      const stream = decodeCliff(account, nowMs);
      if (!stream || stream.canceledAt) continue;
      const at = stream.cliff * 1000;
      if (at <= nowMs || at > nowMs + WEEK) continue;
      candidates.push({ escrow, stream, at });
    } catch {
      // Unknown or malformed account layouts cannot establish a schedule.
    }
  }

  const decimals = await mintDecimals(rpc, candidates.map(({ stream }) => stream.mint));
  const events: RadarEvent[] = [];
  for (const { escrow, stream, at } of candidates) {
    const mint = stream.mint;
    const precision = decimals.get(mint);
    if (precision === undefined) continue;
    events.push(eventFromSchedule({
      escrow, mint, symbol: mint.slice(0, 6) + "…" + mint.slice(-4),
      scheduledAt: new Date(at).toISOString(),
      amount: formatAmount(BigInt(stream.cliffAmount.toString()), precision),
    }));
  }
  return events;
}
