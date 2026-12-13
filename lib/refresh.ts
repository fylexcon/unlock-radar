import { Contract, decodeStream } from "@streamflow/stream";
import { healthySnapshot } from "./cadence";
import { mergeUpdates } from "./state";
import { observeMovement, observeWithdrawal, formatAmount, type Transaction } from "./transactions";
import { assessMarket, eventFromSchedule, STREAMFLOW, WATCHLIST } from "./watchlist";
import type {
  Feed,
  MarketState,
  Movement,
  RadarEvent,
  RefreshTrigger,
  RunRecord,
  RunSummary,
  SourceHealth,
  Withdrawal,
} from "./types";

type Signature = { signature: string; blockTime: number | null; err: unknown };
type HistoryLookup<T> =
  | { status: "found"; receipt: T }
  | { status: "none" }
  | { status: "incomplete"; reason: string };

const HISTORY_LIMIT = 1000;
const MAX_PAGES = 5;
const STREAMFLOW_ACCOUNT_SIZE = 1104;

export type RefreshOptions = {
  trigger?: RefreshTrigger;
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

type LoadedSchedule =
  | { kind: "active"; event: RadarEvent; recipient: string }
  | { kind: "canceled"; event: RadarEvent; canceledAt: string };

async function loadSchedule(rpc: Rpc, target: (typeof WATCHLIST)[number]): Promise<LoadedSchedule> {
  const account = await rpc<{ value: { owner: string; data: [string, string] } | null }>(
    "getAccountInfo", [target.escrow, { commitment: "finalized", encoding: "base64" }],
  );
  if (account.value?.owner !== STREAMFLOW) throw new Error(`Unsupported or missing schedule for ${target.symbol}.`);
  const rawBuf = Buffer.from(account.value.data[0], "base64");
  if (rawBuf.length !== STREAMFLOW_ACCOUNT_SIZE) {
    throw new Error(`Unsupported Streamflow schedule layout for ${target.symbol}.`);
  }
  const raw = decodeStream(rawBuf);
  const stream = new Contract(raw);
  if (
    raw.magic.toString() !== "4" ||
    raw.version.toString() !== "4" ||
    stream.mint !== target.mint
  ) {
    throw new Error(`Unsupported Streamflow schedule layout for ${target.symbol}.`);
  }
  const canceled = stream.canceledAt > 0;
  const depositedAmount = BigInt(stream.depositedAmount.toString());
  const cliffAmount = BigInt(stream.cliffAmount.toString());

  if (!canceled) {
    const validBounds =
      stream.period > 0 &&
      stream.start > 0 &&
      stream.cliff >= stream.start &&
      stream.end >= stream.cliff &&
      Number(raw.currentPauseStart) === 0 &&
      Number(raw.lastRateChangeTime) === 0 &&
      depositedAmount > 0n &&
      cliffAmount > 0n &&
      cliffAmount <= depositedAmount &&
      stream.cliff === stream.start &&
      stream.end === stream.cliff + stream.period;
    if (!validBounds) {
      throw new Error(`Unsupported Streamflow schedule layout for ${target.symbol}.`);
    }
  }

  const supply = await rpc<{ value: { decimals: number } }>("getTokenSupply", [
    target.mint, { commitment: "finalized" },
  ]);
  const event = eventFromSchedule({
    ...target,
    scheduledAt: stream.cliff > 0 ? new Date(stream.cliff * 1000).toISOString() : target.scheduledAt,
    amount: formatAmount(cliffAmount > 0n ? cliffAmount : 0n, supply.value.decimals),
  });
  if (canceled) {
    return { kind: "canceled", event, canceledAt: new Date(stream.canceledAt * 1000).toISOString() };
  }
  return { kind: "active", event, recipient: stream.recipient };
}

async function withdrawalFor(
  rpc: Rpc,
  event: RadarEvent,
  recipient: string,
): Promise<HistoryLookup<Withdrawal>> {
  const scheduledMs = Date.parse(event.scheduledAt);
  const history: Signature[] = [];
  let before: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params: Record<string, unknown> = { commitment: "finalized", limit: HISTORY_LIMIT };
    if (before) params.before = before;
    const rows = await rpc<Signature[]>("getSignaturesForAddress", [event.escrow, params]);
    if (rows.some((row) => row.blockTime == null)) {
      return { status: "incomplete", reason: "Incomplete escrow history: missing blockTime." };
    }
    history.push(...rows);
    if (rows.length < HISTORY_LIMIT) break;
    const oldest = rows[rows.length - 1];
    if (oldest.blockTime! * 1000 <= scheduledMs) break;
    if (page === MAX_PAGES - 1) {
      return {
        status: "incomplete",
        reason: "Incomplete escrow history: pagination limit reached before scheduled cliff.",
      };
    }
    before = oldest.signature;
  }

  for (const entry of history.reverse()) {
    if (entry.err || entry.blockTime! * 1000 < scheduledMs) continue;
    const tx = await transaction(rpc, entry.signature);
    if (!tx || !tx.meta) {
      return { status: "incomplete", reason: "Escrow transaction unavailable or missing metadata." };
    }
    const receipt = observeWithdrawal(tx, event, recipient);
    if (receipt) return { status: "found", receipt };
  }

  if (history.length > 0 && !history.some((row) => row.blockTime! * 1000 <= scheduledMs)) {
    return {
      status: "incomplete",
      reason: "Incomplete escrow history: provider history does not reach back to scheduled cliff.",
    };
  }

  return { status: "none" };
}

function debitsTokenAccount(tx: Transaction, mint: string, account: string) {
  const index = tx.transaction.message.accountKeys.findIndex((key) => key.pubkey === account);
  const before = tx.meta?.preTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  const after = tx.meta?.postTokenBalances?.find((row) => row.accountIndex === index && row.mint === mint);
  return BigInt(before?.uiTokenAmount.amount ?? 0) > BigInt(after?.uiTokenAmount.amount ?? 0);
}

async function movementFor(
  rpc: Rpc,
  event: RadarEvent,
  withdrawal: Withdrawal,
): Promise<HistoryLookup<Movement>> {
  const history: Signature[] = [];
  let before: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params: Record<string, unknown> = {
      until: withdrawal.signature,
      commitment: "finalized",
      limit: HISTORY_LIMIT,
    };
    if (before) params.before = before;
    const rows = await rpc<Signature[]>("getSignaturesForAddress", [withdrawal.tokenAccount, params]);
    if (rows.some((row) => row.blockTime == null)) {
      return {
        status: "incomplete",
        reason: "Incomplete recipient token-account history: missing blockTime.",
      };
    }
    history.push(...rows);
    if (rows.length < HISTORY_LIMIT) break;
    if (page === MAX_PAGES - 1) {
      return {
        status: "incomplete",
        reason: "Incomplete recipient token-account history: pagination limit reached.",
      };
    }
    before = rows[rows.length - 1].signature;
  }

  for (const entry of history.reverse()) {
    if (entry.err) continue;
    const tx = await transaction(rpc, entry.signature);
    if (!tx || !tx.meta || tx.blockTime == null) {
      return {
        status: "incomplete",
        reason: "Recipient transaction unavailable or missing metadata.",
      };
    }
    if (!debitsTokenAccount(tx, event.mint, withdrawal.tokenAccount)) continue;
    const receipt = observeMovement(tx, event, withdrawal);
    if (!receipt) {
      return {
        status: "incomplete",
        reason: "First outgoing token movement could not be classified.",
      };
    }
    return { status: "found", receipt };
  }

  return { status: "none" };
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
  reserveUsd: number | null;
  volumeUsd: number | null;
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
    if (priceUsd === null || priceUsd <= 0) continue;
    const reserveUsd = parseCoinGeckoNumber(token.total_reserve_in_usd);
    const volumeUsd = parseCoinGeckoNumber(token.volume_usd?.h24);
    if (reserveUsd === null && volumeUsd === null) continue;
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

  function recordRun(snapshot: Feed & { run: RunSummary }): Feed {
    const trigger = options?.trigger ?? "manual";
    const { newUpdates, suppressedDuplicates } = snapshot.run;
    const record: RunRecord = {
      at: nowIso,
      trigger,
      status: snapshot.mode === "cached" ? "failed" : healthySnapshot(snapshot) ? "healthy" : "partial",
      newUpdates,
      suppressedDuplicates,
    };
    return {
      ...snapshot,
      run: { ...snapshot.run, trigger },
      runHistory: [record, ...(previous?.runHistory ?? [])].slice(0, 24),
    };
  }

  let schedulesLoaded = 0;
  const solanaErrors: string[] = [];

  const scheduleResults = await Promise.all(
    WATCHLIST.map(async (target) => {
      try {
        const loaded = await loadSchedule(rpc, target);
        schedulesLoaded += 1;
        const { event } = loaded;
        event.scheduleSource = "solana_rpc";
        event.scheduleVerifiedAt = nowIso;
        const old = previous?.events.find((entry) => entry.id === event.id);
        if (loaded.kind === "canceled") {
          event.scheduleState = "canceled";
          event.canceledAt = loaded.canceledAt;
          return { event, old };
        }
        event.scheduleState = "verified";
        return { event, recipient: loaded.recipient, old };
      } catch (err) {
        solanaErrors.push(
          err instanceof Error ? err.message : `Failed to load schedule for ${target.symbol}.`,
        );
        const old = previous?.events.find((entry) => entry.escrow === target.escrow);
        const event = old ? { ...old } : eventFromSchedule(target);
        event.scheduleState = event.scheduleState === "canceled" ? "canceled" : "unavailable";
        if (!event.scheduleSource) {
          event.scheduleSource = "watchlist_fallback";
        }
        return { event, old };
      }
    }),
  );

  const upcoming = scheduleResults
    .map((row) => row.event)
    .filter((event) => event.scheduleState !== "canceled" && Date.parse(event.scheduledAt) > nowMs);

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
    scheduleResults.map(async ({ event: baseEvent, recipient, old }): Promise<RadarEvent> => {
      const event: RadarEvent = { ...baseEvent };

      if (event.scheduleState !== "canceled" && Date.parse(event.scheduledAt) > nowMs) {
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
        event.evidenceState = event.scheduleState === "verified"
          ? "awaiting"
          : (old?.evidenceState ?? "unavailable");
        return event;
      }

      event.market = undefined;
      event.marketState = "missing";
      event.withdrawal = old?.withdrawal ? { ...old.withdrawal } : undefined;
      event.movement = old?.movement ? { ...old.movement } : undefined;

      if (event.scheduleState === "canceled") {
        event.evidenceState = event.withdrawal ? "checked" : "awaiting";
        return event;
      }

      if (event.scheduleState === "unavailable") {
        event.evidenceState = event.withdrawal && event.movement ? "checked" : "unavailable";
        return event;
      }

      try {
        let incompleteReason: string | undefined;
        if (!event.withdrawal && recipient) {
          const wResult = await withdrawalFor(rpc, event, recipient);
          if (wResult.status === "found") {
            event.withdrawal = wResult.receipt;
          } else if (wResult.status === "incomplete") {
            incompleteReason = wResult.reason;
          }
        }
        if (event.withdrawal && !event.movement && !incompleteReason) {
          const mResult = await movementFor(rpc, event, event.withdrawal);
          if (mResult.status === "found") {
            event.movement = mResult.receipt;
          } else if (mResult.status === "incomplete") {
            incompleteReason = mResult.reason;
          }
        }
        if (incompleteReason) {
          solanaErrors.push(incompleteReason);
          event.evidenceState = "incomplete_history";
        } else {
          event.evidenceState = event.withdrawal ? "checked" : "awaiting";
        }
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
      if (event.scheduleState === "canceled") return event;

      const marketState: MarketState | undefined = event.market ? "stale" : event.marketState;
      const isUpcoming = Date.parse(event.scheduledAt) > nowMs;
      const evidenceState: RadarEvent["evidenceState"] = isUpcoming
        ? (event.evidenceState ?? "awaiting")
        : event.withdrawal && event.movement
          ? "checked"
          : "unavailable";
      return { ...event, scheduleState: "unavailable", marketState, evidenceState };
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
    return recordRun({
      mode: "cached",
      checkedAt: previous.checkedAt,
      lastAttemptAt: nowIso,
      events: preservedEvents,
      updates: preservedUpdates,
      run,
    });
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

  return recordRun({
    mode: "live",
    checkedAt: snapshotCheckedAt,
    lastAttemptAt: nowIso,
    events,
    updates,
    run,
  });
}
