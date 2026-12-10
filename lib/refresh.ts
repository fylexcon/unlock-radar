import { Contract, decodeStream } from "@streamflow/stream";
import { mergeUpdates } from "./state";
import { observeMovement, observeWithdrawal, formatAmount, type Transaction } from "./transactions";
import { assessMarket, eventFromSchedule, STREAMFLOW, WATCHLIST } from "./watchlist";
import type { Feed, MarketState, RadarEvent, RunSummary, SourceHealth, Withdrawal } from "./types";

type Signature = { signature: string; blockTime: number | null; err: unknown };
const HISTORY_LIMIT = 1000;

export type RefreshOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  rpcUrl?: string;
  coingeckoApiKey?: string;
};

export function parseCoinGeckoNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function rpcClient(url: string, fetchImpl: typeof fetch) {
  return async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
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
  price_usd?: string | number | null;
  total_reserve_in_usd?: string | number | null;
  volume_usd?: { h24?: string | number | null };
};

type ParsedMarket = {
  at: string;
  priceUsd: number;
  reserveUsd: number;
  volumeUsd: number;
};

async function marketsFor(
  events: RadarEvent[],
  key: string,
  at: string,
  fetchImpl: typeof fetch,
): Promise<Map<string, ParsedMarket>> {
  const tokens = events.map((event) => event.mint).join(",");
  const endpoint = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${tokens}`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      headers: { "x-cg-pro-api-key": key, accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Error("CoinGecko could not connect.");
  }
  if (!response.ok) throw new Error(`CoinGecko failed (HTTP ${response.status}).`);
  const result: { data?: { attributes?: CoinGeckoToken }[] } = await response.json();
  const map = new Map<string, ParsedMarket>();
  for (const entry of result.data ?? []) {
    const token = entry.attributes;
    if (!token?.address) continue;
    const priceUsd = parseCoinGeckoNumber(token.price_usd);
    const reserveUsd = parseCoinGeckoNumber(token.total_reserve_in_usd);
    const volumeUsd = parseCoinGeckoNumber(token.volume_usd?.h24);
    if (
      priceUsd === null || priceUsd <= 0 ||
      reserveUsd === null || reserveUsd < 0 ||
      volumeUsd === null || volumeUsd < 0
    ) {
      continue;
    }
    map.set(token.address, { at, priceUsd, reserveUsd, volumeUsd });
  }
  return map;
}

export async function refreshFeed(previous?: Feed, options?: RefreshOptions): Promise<Feed> {
  const url = options?.rpcUrl ?? process.env.SOLANA_RPC_URL;
  const key = options?.coingeckoApiKey ?? process.env.COINGECKO_API_KEY;
  if (!url || !key) throw new Error("Set SOLANA_RPC_URL and COINGECKO_API_KEY before refreshing.");

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const nowDate = options?.now ? options.now() : new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();
  const rpc = rpcClient(url, fetchImpl);

  let schedulesLoaded = 0;
  const solanaErrors: string[] = [];

  const scheduleResults = await Promise.all(
    WATCHLIST.map(async (target) => {
      try {
        const loaded = await loadSchedule(rpc, target);
        schedulesLoaded += 1;
        const old =
          previous?.events.find((entry) => entry.id === loaded.event.id) ??
          previous?.events.find((entry) => entry.escrow === target.escrow);
        return { scheduleOk: true, event: loaded.event, recipient: loaded.recipient, old };
      } catch (err) {
        solanaErrors.push(
          err instanceof Error ? err.message : `Failed to load schedule for ${target.symbol}.`,
        );
        const old = previous?.events.find((entry) => entry.escrow === target.escrow);
        const fallbackEvent = old ? { ...old } : eventFromSchedule(target);
        const fallbackRecipient =
          "recipient" in target && typeof target.recipient === "string"
            ? target.recipient
            : undefined;
        return { scheduleOk: false, event: fallbackEvent, recipient: fallbackRecipient, old };
      }
    }),
  );

  const upcoming = scheduleResults
    .map((row) => row.event)
    .filter((event) => Date.parse(event.scheduledAt) > nowMs);

  const previousMarketAt =
    previous?.run?.coingecko?.lastOkAt ??
    previous?.events.map((event) => event.market?.at).find(Boolean);

  let markets = new Map<string, ParsedMarket>();
  let coingeckoError: string | undefined;
  if (upcoming.length > 0) {
    try {
      markets = await marketsFor(upcoming, key, nowIso, fetchImpl);
    } catch (err) {
      coingeckoError = err instanceof Error ? err.message : "CoinGecko market fetch failed.";
    }
  }

  let upcomingPriced = 0;
  const events = await Promise.all(
    scheduleResults.map(async ({ scheduleOk, event: baseEvent, recipient, old }): Promise<RadarEvent> => {
      const event: RadarEvent = { ...baseEvent };

      if (Date.parse(event.scheduledAt) > nowMs) {
        const freshMarket = markets.get(event.mint);
        if (freshMarket) {
          event.market = assessMarket(event.amount, freshMarket);
          event.marketState = "fresh";
          upcomingPriced += 1;
        } else if (old?.market) {
          event.market = { ...old.market };
          event.marketState = "stale";
        } else {
          event.market = undefined;
          event.marketState = "missing";
        }
        event.evidenceState = scheduleOk ? "awaiting" : (old?.evidenceState ?? "unavailable");
        return event;
      }

      event.market = undefined;
      event.marketState = "missing";
      event.withdrawal = old?.withdrawal ? { ...old.withdrawal } : undefined;
      event.movement = old?.movement ? { ...old.movement } : undefined;

      if (!scheduleOk) {
        event.evidenceState = event.withdrawal && event.movement ? "checked" : "unavailable";
        return event;
      }

      try {
        if (!event.withdrawal && recipient) {
          event.withdrawal = await withdrawalFor(rpc, event, recipient);
        }
        if (event.withdrawal && !event.movement) {
          event.movement = await movementFor(rpc, event, event.withdrawal);
        }
        event.evidenceState = event.withdrawal ? "checked" : "awaiting";
      } catch (err) {
        solanaErrors.push(
          err instanceof Error ? err.message : `Transaction evidence failed for ${event.symbol}.`,
        );
        event.evidenceState = "unavailable";
      }
      return event;
    }),
  );

  const solanaHealth: SourceHealth =
    schedulesLoaded === WATCHLIST.length && solanaErrors.length === 0
      ? { status: "ok", lastOkAt: nowIso, lastCheckedAt: nowIso }
      : schedulesLoaded > 0
        ? {
            status: "partial",
            lastOkAt: nowIso,
            lastCheckedAt: nowIso,
            error: solanaErrors[0],
          }
        : {
            status: "error",
            lastOkAt: previous?.run?.solana?.lastOkAt ?? previous?.checkedAt,
            lastCheckedAt: nowIso,
            error: solanaErrors[0],
          };

  const coingeckoHealth: SourceHealth =
    upcoming.length === 0
      ? {
          status: "skipped",
          lastOkAt: previous?.run?.coingecko?.lastOkAt,
          lastCheckedAt: nowIso,
        }
      : coingeckoError
        ? {
            status: "error",
            lastOkAt: previousMarketAt,
            lastCheckedAt: nowIso,
            error: coingeckoError,
          }
        : upcomingPriced === 0
          ? {
              status: "error",
              lastOkAt: previousMarketAt,
              lastCheckedAt: nowIso,
              error: "CoinGecko returned no valid market fields for upcoming watchlist.",
            }
          : upcomingPriced < upcoming.length
            ? {
                status: "partial",
                lastOkAt: nowIso,
                lastCheckedAt: nowIso,
                error: `CoinGecko priced ${upcomingPriced}/${upcoming.length} upcoming tokens.`,
              }
            : {
                status: "ok",
                lastOkAt: nowIso,
                lastCheckedAt: nowIso,
              };

  const anyLiveSuccess = schedulesLoaded > 0 || upcomingPriced > 0;
  if (!anyLiveSuccess) {
    if (!previous) {
      throw new Error("All live sources failed and no previous snapshot is available.");
    }
    const preservedEvents = previous.events.map((event): RadarEvent => {
      const marketState: MarketState | undefined = event.market ? "stale" : event.marketState;
      const isUpcoming = Date.parse(event.scheduledAt) > nowMs;
      const evidenceState: RadarEvent["evidenceState"] = isUpcoming
        ? (event.evidenceState ?? "awaiting")
        : event.withdrawal && event.movement
          ? "checked"
          : "unavailable";
      return { ...event, marketState, evidenceState };
    });
    const preservedUpdates = previous.updates ?? [];
    const run: RunSummary = {
      runNumber: (previous.run?.runNumber ?? 0) + 1,
      checkedAt: nowIso,
      newUpdates: 0,
      suppressedDuplicates: preservedUpdates.length,
      watchlistTotal: WATCHLIST.length,
      schedulesLoaded: 0,
      upcomingPriced: 0,
      solana: solanaHealth,
      coingecko: coingeckoHealth,
    };
    return {
      mode: "cached",
      checkedAt: previous.checkedAt,
      lastAttemptAt: nowIso,
      events: preservedEvents,
      updates: preservedUpdates,
      run,
    };
  }

  const snapshotCheckedAt = schedulesLoaded > 0 ? nowIso : (previous?.checkedAt ?? nowIso);
  const { updates, newUpdates, suppressedDuplicates } = mergeUpdates(previous?.updates, events, nowIso);
  const run: RunSummary = {
    runNumber: (previous?.run?.runNumber ?? 0) + 1,
    checkedAt: snapshotCheckedAt,
    newUpdates,
    suppressedDuplicates,
    watchlistTotal: WATCHLIST.length,
    schedulesLoaded,
    upcomingPriced,
    solana: solanaHealth,
    coingecko: coingeckoHealth,
  };

  return {
    mode: "live",
    checkedAt: snapshotCheckedAt,
    lastAttemptAt: nowIso,
    events,
    updates,
    run,
  };
}
