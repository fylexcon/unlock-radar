import { Contract, decodeStream } from "@streamflow/stream";
import { observeMovement, observeWithdrawal, formatAmount, type Transaction } from "./transactions";
import { assessMarket, eventFromSchedule, STREAMFLOW, WATCHLIST } from "./watchlist";
import type { Feed, RadarEvent, Withdrawal } from "./types";

type Signature = { signature: string; blockTime: number | null; err: unknown };
const HISTORY_LIMIT = 1000;

function rpcClient(url: string) {
  return async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new Error(`Solana ${method} could not connect.`);
    }
    if (!response.ok) throw new Error(`Solana ${method} failed (HTTP ${response.status}).`);
    const envelope: { result?: T; error?: { code: number } } = await response.json();
    if (envelope.error || !("result" in envelope)) throw new Error(`Solana ${method} returned an RPC error.`);
    return envelope.result as T;
  };
}

type Rpc = ReturnType<typeof rpcClient>;

function transaction(rpc: Rpc, signature: string) {
  return rpc<Transaction | null>("getTransaction", [
    signature, { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
  ]);
}

async function loadSchedule(rpc: Rpc, target: (typeof WATCHLIST)[number]) {
  const account = await rpc<{ value: { owner: string; data: [string, string] } | null }>(
    "getAccountInfo", [target.escrow, { commitment: "finalized", encoding: "base64" }],
  );
  if (account.value?.owner !== STREAMFLOW) throw new Error(`Unsupported or missing schedule for ${target.symbol}.`);
  const stream = new Contract(decodeStream(Buffer.from(account.value.data[0], "base64")));
  if (stream.mint !== target.mint || stream.canceledAt || stream.cliff <= 0) {
    throw new Error(`Schedule is canceled or invalid for ${target.symbol}.`);
  }
  const supply = await rpc<{ value: { decimals: number } }>("getTokenSupply", [
    target.mint, { commitment: "finalized" },
  ]);
  const amount = BigInt(stream.cliffAmount.toString());
  if (amount <= 0n) throw new Error(`No cliff release found for ${target.symbol}.`);
  const event = eventFromSchedule({
    ...target,
    scheduledAt: new Date(stream.cliff * 1000).toISOString(),
    amount: formatAmount(amount, supply.value.decimals),
  });
  return { event, recipient: stream.recipient };
}

async function withdrawalFor(rpc: Rpc, event: RadarEvent, recipient: string) {
  const history = await rpc<Signature[]>("getSignaturesForAddress", [
    event.escrow, { commitment: "finalized", limit: HISTORY_LIMIT },
  ]);
  if (history.length === HISTORY_LIMIT || history.some((row) => row.blockTime == null)) {
    throw new Error("Incomplete escrow history.");
  }
  for (const entry of history.reverse()) {
    if (entry.err || entry.blockTime! * 1000 < Date.parse(event.scheduledAt)) continue;
    const tx = await transaction(rpc, entry.signature);
    if (!tx) throw new Error("Escrow transaction unavailable.");
    const receipt = observeWithdrawal(tx, event, recipient);
    if (receipt) return receipt;
  }
}

function debitsTokenAccount(tx: Transaction, mint: string, account: string) {
  const index = tx.transaction.message.accountKeys.findIndex((key) => key.pubkey === account);
  const before = tx.meta?.preTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  const after = tx.meta?.postTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  return BigInt(before?.uiTokenAmount.amount ?? 0) > BigInt(after?.uiTokenAmount.amount ?? 0);
}

async function movementFor(rpc: Rpc, event: RadarEvent, withdrawal: Withdrawal) {
  const history = await rpc<Signature[]>("getSignaturesForAddress", [
    withdrawal.tokenAccount, { until: withdrawal.signature, commitment: "finalized", limit: HISTORY_LIMIT },
  ]);
  if (history.length === HISTORY_LIMIT) throw new Error("Incomplete recipient token-account history.");
  for (const entry of history.reverse()) {
    if (entry.err) continue;
    const tx = await transaction(rpc, entry.signature);
    if (!tx || !tx.meta || tx.blockTime == null) throw new Error("Recipient transaction unavailable.");
    if (!debitsTokenAccount(tx, event.mint, withdrawal.tokenAccount)) continue;
    const receipt = observeMovement(tx, event, withdrawal);
    if (!receipt) throw new Error("First outgoing token movement could not be classified.");
    return receipt;
  }
}

type CoinGeckoToken = {
  address: string;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
  volume_usd?: { h24: string | null };
};

async function marketsFor(events: RadarEvent[], key: string) {
  const tokens = events.map((event) => event.mint).join(",");
  const endpoint = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${tokens}`;
  const response = await fetch(endpoint, {
    headers: { "x-cg-pro-api-key": key, accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`CoinGecko failed (HTTP ${response.status}).`);
  const result: { data: { attributes: CoinGeckoToken }[] } = await response.json();
  const at = new Date().toISOString();
  return new Map(result.data.map(({ attributes: token }) => [
    token.address, {
      at, priceUsd: Number(token.price_usd ?? NaN), reserveUsd: Number(token.total_reserve_in_usd ?? NaN),
      volumeUsd: Number(token.volume_usd?.h24 ?? NaN),
    },
  ]));
}

export async function refreshFeed(previous?: Feed): Promise<Feed> {
  const url = process.env.SOLANA_RPC_URL;
  const key = process.env.COINGECKO_API_KEY;
  if (!url || !key) throw new Error("Set SOLANA_RPC_URL and COINGECKO_API_KEY before refreshing.");

  const rpc = rpcClient(url);
  const schedules = await Promise.all(WATCHLIST.map((target) => loadSchedule(rpc, target)));
  const upcoming = schedules.map(({ event }) => event).filter((event) => Date.parse(event.scheduledAt) > Date.now());
  const markets = upcoming.length ? await marketsFor(upcoming, key) : new Map();
  const events = await Promise.all(schedules.map(async ({ event, recipient }): Promise<RadarEvent> => {
    const old = previous?.events.find((entry) => entry.id === event.id);
    const market = markets.get(event.mint);
    if (market && market.priceUsd > 0 && market.reserveUsd > 0 && market.volumeUsd >= 0 &&
      [market.priceUsd, market.reserveUsd, market.volumeUsd].every(Number.isFinite)) {
      event.market = assessMarket(event.amount, market);
    } else if (old?.market) {
      event.market = old.market;
    }
    if (Date.parse(event.scheduledAt) > Date.now()) return { ...event, evidenceState: "awaiting" };

    event.withdrawal = old?.withdrawal;
    event.movement = old?.movement;
    try {
      event.withdrawal ??= await withdrawalFor(rpc, event, recipient);
      if (event.withdrawal) event.movement ??= await movementFor(rpc, event, event.withdrawal);
      event.evidenceState = event.withdrawal ? "checked" : "awaiting";
    } catch {
      event.evidenceState = "unavailable";
    }
    return event;
  }));
  return { mode: "live", checkedAt: new Date().toISOString(), events };
}
