import { decodeCliff, discoverCliffs, readPriorWatches, type Rpc } from "./discovery";
import { healthySnapshot, meetsPriceTolerance } from "./cadence";
import { computeRunDecisions, summarizeRecordDecisions } from "./decisions";
import { linePositions } from "./reasoning";
import { mergeUpdates } from "./state";
import { observeMovement, observeWithdrawal, formatAmount, type Transaction } from "./transactions";
import {
  assessMarket, cliffGroupKey, eventFromSchedule, rankedEscrowLimit, RANK_LIMIT, STREAMFLOW, WATCHLIST, WEEK,
  type CliffGroupTotals,
} from "./watchlist";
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
const MARKET_BATCH = 30;
const MAX_MARKET_CALLS = 80;

async function mapLimited<T, U>(items: T[], action: (item: T) => Promise<U>): Promise<U[]> {
  const results: U[] = [];
  for (let i = 0; i < items.length; i += 4) {
    results.push(...await Promise.all(items.slice(i, i + 4).map(action)));
  }
  return results;
}

export type RefreshOptions = {
  trigger?: RefreshTrigger;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  rpcUrl?: string;
  coingeckoApiKey?: string;
  evidenceBudgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

// The workflow job stops after eight minutes, and a killed job saves nothing.
// Stop history lookups first, so the run still publishes an honest partial snapshot.
const RUN_BUDGET_MS = 300_000;
const SCAN_BUDGET_MS = RUN_BUDGET_MS - 90_000;
const HISTORY_BUDGET_MS = 240_000;
const OUT_OF_TIME = { status: "incomplete", reason: "Run time budget reached before the history check finished." } as const;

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

type RequestSource = (url: string, init: RequestInit, timeoutMs?: number) => Promise<Response>;

class BudgetError extends Error {}

async function readJson<T>(response: Response, source: string): Promise<T> {
  try {
    return await response.json();
  } catch {
    throw new Error(`${source} returned invalid JSON.`);
  }
}

function retryingRequests(fetchImpl: typeof fetch, deadline: number,
  sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
): RequestSource {
  return async (url, init, timeoutMs = 12_000) => {
    for (let attempt = 0; ; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new BudgetError("Refresh time budget exhausted.");
      let response: Response;
      try {
        response = await fetchImpl(url, {
          ...init, signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
        });
      } catch (err) {
        if (err instanceof BudgetError) throw err;
        if (Date.now() >= deadline) throw new BudgetError("Refresh time budget exhausted.");
        const delay = Math.floor(250 * (1 + Math.random()));
        if (attempt !== 0 || Date.now() + delay >= deadline) throw err;
        await sleep(delay);
        continue;
      }
      if (attempt === 2 || ![429, 500, 502, 503, 504].includes(response.status)) return response;

      const after = response.headers.get("Retry-After")?.trim();
      const requested = !after ? 0 : /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
      const backoff = Math.floor(250 * 2 ** attempt * (1 + Math.random()));
      const delay = Math.max(backoff, requested || 0);
      // Never retry earlier than requested or let a long cooldown consume the run.
      if (delay > 30_000 || Date.now() + delay >= deadline) return response;
      await response.body?.cancel();
      await sleep(delay);
    }
  };
}

function rpcClient(url: string, fetchImpl: RequestSource) {
  return async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }, method === "getProgramAccounts" ? 210_000 : 12_000);
    } catch (err) {
      if (err instanceof BudgetError) throw err;
      throw new Error(`Solana ${method} could not connect.`);
    }
    if (!response.ok) throw new Error(`Solana ${method} failed (HTTP ${response.status}).`);
    const envelope = await readJson<{ result?: T; error?: { code: number } }>(response, `Solana ${method}`);
    if (!envelope || typeof envelope !== "object" || envelope.error || !("result" in envelope)) {
      throw new Error(`Solana ${method} returned an RPC error.`);
    }
    return envelope.result as T;
  };
}

function transaction(rpc: Rpc, signature: string) {
  return rpc<Transaction | null>("getTransaction", [
    signature, { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
  ]);
}

type LoadedSchedule =
  | { kind: "active"; event: RadarEvent; recipient: string }
  | { kind: "canceled"; event: RadarEvent; canceledAt: string };

async function loadSchedule(
  rpc: Rpc, target: Omit<RadarEvent, "id">, nowMs: number,
  batch?: Awaited<ReturnType<typeof readPriorWatches>>,
): Promise<LoadedSchedule> {
  const account = batch ? batch.escrows.get(target.escrow) : (await rpc<{
    value: { owner: string; data: [string, string] } | null;
  }>("getAccountInfo", [target.escrow, { commitment: "finalized", encoding: "base64" }])).value;
  if (account?.owner !== STREAMFLOW) throw new Error(`Unsupported or missing schedule for ${target.symbol}.`);
  const stream = decodeCliff(account, nowMs);
  if (!stream || stream.mint !== target.mint) {
    throw new Error(`Unsupported Streamflow schedule layout for ${target.symbol}.`);
  }
  const canceled = stream.canceledAt > 0;
  const cliffAmount = BigInt(stream.cliffAmount.toString());

  const decimals = batch ? batch.decimals.get(target.mint) :
    (await rpc<{ value: { decimals: number } }>("getTokenSupply", [
      target.mint, { commitment: "finalized" },
    ])).value.decimals;
  if (decimals === undefined) throw new Error("Missing mint decimals.");
  const event = eventFromSchedule({
    ...target,
    scheduledAt: stream.cliff > 0 ? new Date(stream.cliff * 1000).toISOString() : target.scheduledAt,
    amount: formatAmount(cliffAmount > 0n ? cliffAmount : 0n, decimals),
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
  deadline: number,
): Promise<HistoryLookup<Withdrawal>> {
  if (Date.now() > deadline) return OUT_OF_TIME;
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
    if (Date.now() > deadline) return OUT_OF_TIME;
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
  deadline: number,
): Promise<HistoryLookup<Movement>> {
  if (Date.now() > deadline) return OUT_OF_TIME;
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
    if (Date.now() > deadline) return OUT_OF_TIME;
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
  symbol?: string;
  price_usd?: string | number | null;
  total_reserve_in_usd?: string | number | null;
  volume_usd?: { h24?: string | number | null };
};

type ParsedMarket = {
  symbol?: string;
  at: string;
  priceUsd: number;
  reserveUsd: number | null;
  volumeUsd: number | null;
};

async function marketsFor(
  mints: string[],
  key: string,
  at: string,
  fetchImpl: RequestSource,
): Promise<Map<string, ParsedMarket>> {
  const tokens = mints.join(",");
  const endpoint = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${tokens}`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      headers: { "x-cg-pro-api-key": key, accept: "application/json" },
    });
  } catch (err) {
    if (err instanceof BudgetError) throw err;
    throw new Error("CoinGecko could not connect.");
  }
  if (!response.ok) throw new Error(`CoinGecko failed (HTTP ${response.status}).`);
  const result = await readJson<{ data?: { attributes?: CoinGeckoToken }[] }>(response, "CoinGecko");
  if (!Array.isArray(result?.data)) throw new Error("CoinGecko returned invalid market data.");
  const map = new Map<string, ParsedMarket>();
  for (const entry of result.data) {
    const token = entry?.attributes;
    if (!token?.address || !mints.includes(token.address)) continue;
    const priceUsd = parseCoinGeckoNumber(token.price_usd);
    if (priceUsd === null || priceUsd <= 0) continue;
    const reserveUsd = parseCoinGeckoNumber(token.total_reserve_in_usd);
    const volumeUsd = parseCoinGeckoNumber(token.volume_usd?.h24);
    const symbol = typeof token.symbol === "string" ? token.symbol.trim().slice(0, 32) : undefined;
    map.set(token.address, { at, priceUsd, reserveUsd, volumeUsd, symbol });
  }
  return map;
}

export async function refreshFeed(previous?: Feed, options?: RefreshOptions): Promise<Feed> {
  const url = options?.rpcUrl ?? process.env.SOLANA_RPC_URL;
  const key = options?.coingeckoApiKey ?? process.env.COINGECKO_API_KEY;
  if (!url || !key) throw new Error("Set SOLANA_RPC_URL and COINGECKO_API_KEY before refreshing.");

  const start = Date.now();
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const nowDate = options?.now ? options.now() : new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();
  // Share the scan deadline across discovery retries and account batches.
  const rpc = rpcClient(url, retryingRequests(fetchImpl, start + SCAN_BUDGET_MS, options?.sleep));
  const deadline = start + (options?.evidenceBudgetMs ?? HISTORY_BUDGET_MS);
  const historyRpc = rpcClient(url, retryingRequests(fetchImpl, deadline, options?.sleep));

  function recordRun(snapshot: Feed & { run: RunSummary }): Feed {
    const trigger = options?.trigger ?? "manual";
    const { newUpdates, suppressedDuplicates, decisions } = snapshot.run;
    const record: RunRecord = {
      at: nowIso,
      trigger,
      status: snapshot.mode === "cached" ? "failed" : healthySnapshot(snapshot) ? "healthy" : "partial",
      newUpdates,
      suppressedDuplicates,
      ...(decisions ? { decisions: { ...summarizeRecordDecisions(decisions), lines: linePositions(snapshot.events, nowIso) } } : {}),
    };
    return {
      ...snapshot,
      run: { ...snapshot.run, trigger },
      runHistory: [record, ...(previous?.runHistory ?? [])].slice(0, 24),
    };
  }

  // Core errors make the snapshot partial. Receipt checks for cliffs that have
  // passed are follow-ups: they are reported per card and in run.followUps.
  const solanaErrors: string[] = [];
  const followUpErrors: string[] = [];
  const pinned = new Set(WATCHLIST.map(target => target.escrow));
  // Re-read prior picks even when they disappear from the open-account scan.
  // This catches cancellations and follows recipients after the cliff.
  const prior = (previous?.events ?? []).filter(event =>
    !pinned.has(event.escrow) && event.scheduleState !== "canceled" &&
    Date.parse(event.scheduledAt) >= nowMs - WEEK);
  const batch = await readPriorWatches(rpc, prior).catch(() => {
    solanaErrors.push("Could not load the previous watchlist batch.");
    return { escrows: new Map(), decimals: new Map() };
  });
  // Only an explicit null in a successful finalized batch confirms disappearance.
  // Keep past cliffs for receipts and keep unavailable watches on RPC failures.
  const targets = [...WATCHLIST, ...prior.filter(event =>
    Date.parse(event.scheduledAt) <= nowMs || batch.escrows.get(event.escrow) !== null)];
  type Row = { event: RadarEvent; recipient?: string; old?: RadarEvent };
  const watched: Row[] = await mapLimited(targets, async (target) => {
    try {
      const loaded = await loadSchedule(rpc, target, nowMs, pinned.has(target.escrow) ? undefined : batch);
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
      const followUp = !pinned.has(target.escrow) && Date.parse(target.scheduledAt) <= nowMs;
      const old = previous?.events.find((entry) => entry.escrow === target.escrow);
      if (!followUp || !old?.withdrawal || !old.movement) {
        (followUp ? followUpErrors : solanaErrors).push(
          err instanceof Error ? err.message : `Failed to load schedule for ${target.symbol}.`,
        );
      }
      const event = old ? { ...old } : eventFromSchedule(target);
      delete event.rank;
      delete event.omitted;
      event.scheduleState = event.scheduleState === "canceled" ? "canceled" : "unavailable";
      if (!event.scheduleSource) {
        event.scheduleSource = "watchlist_fallback";
      }
      return { event, old };
    }
  });

  // Let the scan pick up prior watches that failed to load, so a failed batch
  // cannot push the previous leaders out of the ranking. A found row replaces its fallback.
  const loadedEscrows = new Set(watched.filter(({ event }) => event.scheduleState !== "unavailable")
    .map(({ event }) => event.escrow));
  let kept = watched;
  const pool = [...watched];
  try {
    const found = await discoverCliffs(rpc, nowMs, new Set([...pinned, ...loadedEscrows]));
    const replaced = new Set(found.map(event => event.escrow));
    kept = watched.filter(({ event }) => !replaced.has(event.escrow));
    pool.splice(0, pool.length, ...kept);
    for (const event of found) {
      pool.push({
        event: { ...event, scheduleSource: "solana_rpc", scheduleVerifiedAt: nowIso, scheduleState: "verified" },
        old: previous?.events.find(entry => entry.id === event.id),
      });
    }
  } catch (err) {
    solanaErrors.push(err instanceof Error ? err.message : "Streamflow discovery unavailable.");
  }

  const isUpcoming = ({ event }: Row) =>
    event.scheduleState !== "canceled" && Date.parse(event.scheduledAt) > nowMs;
  const upcoming = pool.filter(isUpcoming);
  const candidates = upcoming.filter(({ event }) =>
    event.scheduleState === "verified" && Date.parse(event.scheduledAt) <= nowMs + WEEK);
  const previousMarketAt =
    previous?.run?.coingecko?.lastOkAt ??
    previous?.events.map((event) => event.market?.at).find(Boolean);

  // Prioritize already watched addresses on a partial run. Never request a mint twice.
  const mints = [...new Set(upcoming.map(({ event }) => event.mint))];
  const markets = new Map<string, ParsedMarket>();
  let coingeckoError: string | undefined;
  let marketCalls = 0;
  const marketFetch = retryingRequests(async (input, init) => {
    if (marketCalls >= MAX_MARKET_CALLS) throw new BudgetError("CoinGecko batch budget reached.");
    marketCalls++;
    return fetchImpl(input, init);
  }, start + RUN_BUDGET_MS, options?.sleep);
  for (let i = 0; i < mints.length; i += MARKET_BATCH) {
    if (marketCalls >= MAX_MARKET_CALLS) {
      coingeckoError = "CoinGecko batch budget reached. Ranking is partial.";
      break;
    }
    try {
      const batch = await marketsFor(mints.slice(i, i + MARKET_BATCH), key, nowIso, marketFetch);
      for (const [mint, market] of batch) markets.set(mint, market);
    } catch (err) {
      coingeckoError = err instanceof Error ? err.message : "CoinGecko market fetch failed.";
      break;
    }
  }

  const priced = candidates.flatMap(row => {
    const quote = markets.get(row.event.mint);
    if (!quote) return [];
    const value = Number(row.event.amount) * quote.priceUsd;
    return Number.isFinite(value) && value > 0 ? [{ row, value }] : [];
  });
  const complete = !solanaErrors.length && !coingeckoError && (!candidates.length || !!priced.length);
  // A recovered leader may be in the scan even if its prior batch failed.
  const scanned = pool.some(({ event }) => !pinned.has(event.escrow) && event.scheduleState === "verified");
  const fallback = !complete && (!scanned || !priced.length) && previous?.run?.ranking?.ranked
    ? previous.run.ranking : undefined;
  const entries = fallback
    ? upcoming.filter(row => row.old?.rank)
      .sort((a, b) => a.old!.rank! - b.old!.rank!)
      .map(row => {
        const quote = markets.get(row.event.mint);
        return { row, value: quote ? Number(row.event.amount) * quote.priceUsd : row.old!.market?.estimatedUsd ?? 0 };
      })
    : priced;
  const byMint = new Map<string, { mint: string; totalValue: number; entries: typeof entries }>();
  for (const entry of entries) {
    const mint = entry.row.event.mint;
    let group = byMint.get(mint);
    if (!group) {
      group = { mint, totalValue: 0, entries: [] };
      byMint.set(mint, group);
    }
    group.totalValue += entry.value;
    group.entries.push(entry);
  }
  // In fallback mode insertion order already reflects the surviving prior ranks.
  const groups = [...byMint.values()];
  if (!fallback) groups.sort((a, b) => b.totalValue - a.totalValue || a.mint.localeCompare(b.mint));
  const rankedGroups = groups.slice(0, RANK_LIMIT);
  const ranked: Row[] = [];
  const omitted = new Set<Row>();
  let omittedEscrows = 0;
  for (const [index, group] of rankedGroups.entries()) {
    group.entries.sort((a, b) => b.value - a.value || a.row.event.id.localeCompare(b.row.event.id));
    const limit = rankedEscrowLimit(ranked.length, rankedGroups.length - index - 1);
    const leader = group.entries[0].row;
    for (const { row } of group.entries.slice(0, limit)) {
      row.event.rank = index + 1;
      ranked.push(row);
    }
    for (const { row, value } of group.entries.slice(limit)) {
      omitted.add(row);
      const summary = leader.event.omitted ??= { count: 0, estimatedUsd: 0, earliestAt: row.event.scheduledAt };
      summary.count++;
      summary.estimatedUsd += value;
      if (row.event.scheduledAt < summary.earliestAt) summary.earliestAt = row.event.scheduledAt;
    }
    // Prior detail caps hide individual dates. Keep the aggregate only while
    // every omitted cliff is still upcoming, using the same quote as the cards.
    if (fallback) {
      const priorLeader = previous?.events.find(event => event.mint === group.mint && event.omitted);
      const summary = priorLeader?.omitted;
      const oldPrice = priorLeader?.market?.priceUsd;
      const newPrice = markets.get(group.mint)?.priceUsd;
      if (summary && oldPrice && Date.parse(summary.earliestAt) > nowMs) {
        leader.event.omitted = {
          ...summary,
          estimatedUsd: newPrice ? summary.estimatedUsd * (newPrice / oldPrice) : summary.estimatedUsd,
        };
      }
    }
    omittedEscrows += leader.event.omitted?.count ?? 0;
  }
  const ranking: NonNullable<RunSummary["ranking"]> = {
    ...(fallback ?? { candidates: candidates.length, priced: priced.length, pricedTokens: byMint.size }),
    complete, ranked: rankedGroups.length, rankedEscrows: ranked.length, omittedEscrows, marketCalls,
  };
  // Keep pinned examples, past cliffs and prior evidence on degraded runs.
  const scheduleResults = [...ranked, ...kept.filter(row => !row.event.rank && (
    pinned.has(row.event.escrow) || (!omitted.has(row) && (
      !isUpcoming(row) || !ranking.complete || !markets.has(row.event.mint)
    ))
  ))];
  const schedulesLoaded = scheduleResults.filter(({ event }) => event.scheduleVerifiedAt === nowIso &&
    event.scheduleState !== "unavailable").length;
  const watchedUpcoming = scheduleResults.filter(isUpcoming).length;
  // Aggregate verified upcoming releases sharing (mint, scheduledAt) before threshold checks.
  const simultaneousTotals = new Map<string, CliffGroupTotals>();
  const seenSimultaneous = new Set<string>();
  for (const { event } of pool) {
    if (seenSimultaneous.has(event.escrow)) continue;
    seenSimultaneous.add(event.escrow);
    if (event.scheduleState !== "verified" || Date.parse(event.scheduledAt) <= nowMs) continue;
    const quote = markets.get(event.mint);
    if (!quote) continue;
    const usd = Number(event.amount) * quote.priceUsd;
    if (!Number.isFinite(usd) || usd <= 0) continue;
    const key = cliffGroupKey(event.mint, event.scheduledAt);
    const total = simultaneousTotals.get(key) ?? { count: 0, estimatedUsd: 0 };
    total.count += 1;
    total.estimatedUsd += usd;
    simultaneousTotals.set(key, total);
  }
  let upcomingPriced = 0;
  const events = await mapLimited(scheduleResults,
    async ({ event: baseEvent, recipient, old }): Promise<RadarEvent> => {
      const event: RadarEvent = { ...baseEvent };

      if (event.scheduleState !== "canceled" && Date.parse(event.scheduledAt) > nowMs) {
        const freshMarket = markets.get(event.mint);
        if (freshMarket) {
          const { symbol, ...quote } = freshMarket;
          if (symbol && !pinned.has(event.escrow)) event.symbol = symbol;
          const groupTotal = event.scheduleState === "verified"
            ? simultaneousTotals.get(cliffGroupKey(event.mint, event.scheduledAt))
            : undefined;
          event.market = assessMarket(event.amount, quote, groupTotal);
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
          const wResult = await withdrawalFor(historyRpc, event, recipient, deadline);
          if (wResult.status === "found") {
            event.withdrawal = wResult.receipt;
          } else if (wResult.status === "incomplete") {
            incompleteReason = wResult.reason;
          }
        }
        if (event.withdrawal && !event.movement && !incompleteReason) {
          const mResult = await movementFor(historyRpc, event, event.withdrawal, deadline);
          if (mResult.status === "found") {
            event.movement = mResult.receipt;
          } else if (mResult.status === "incomplete") {
            incompleteReason = mResult.reason;
          }
        }
        if (incompleteReason) {
          followUpErrors.push(incompleteReason);
          event.evidenceState = "incomplete_history";
        } else {
          event.evidenceState = event.withdrawal ? "checked" : "awaiting";
        }
      } catch (err) {
        if (err instanceof BudgetError || Date.now() >= deadline) {
          followUpErrors.push(OUT_OF_TIME.reason);
          event.evidenceState = "incomplete_history";
          return event;
        }
        followUpErrors.push(
          err instanceof Error ? err.message : `Transaction evidence failed for ${event.symbol}.`,
        );
        event.evidenceState = "unavailable";
      }
      return event;
    },
  );

  const solanaHealth: SourceHealth =
    schedulesLoaded > 0 && solanaErrors.length === 0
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
            status: upcomingPriced ? "partial" : "error",
            lastOkAt: upcomingPriced ? nowIso : previousMarketAt,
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
          : !meetsPriceTolerance(upcomingPriced, watchedUpcoming) || (candidates.length > 0 && priced.length === 0)
            ? {
                status: "partial",
                lastOkAt: nowIso,
                lastCheckedAt: nowIso,
                error: `CoinGecko priced ${upcomingPriced}/${watchedUpcoming} upcoming watches and ${priced.length}/${candidates.length} candidate cliffs.`,
              }
            : {
                status: "ok",
                lastOkAt: nowIso,
                lastCheckedAt: nowIso,
              };

  const pastCliff = events.filter(event =>
    event.scheduleState !== "canceled" && Date.parse(event.scheduledAt) <= nowMs);
  const followUps: NonNullable<RunSummary["followUps"]> = {
    total: pastCliff.length,
    awaiting: pastCliff.filter(event => event.evidenceState === "awaiting").length,
    incomplete: pastCliff.filter(event =>
      event.evidenceState === "incomplete_history" || event.evidenceState === "unavailable").length,
    ...(followUpErrors.length ? { error: followUpErrors[0] } : {}),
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
      watchlistTotal: preservedEvents.length,
      ranking: previous.run?.ranking && { ...previous.run.ranking, complete: false, marketCalls },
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
  // Keep the deduplication keys for every open watch and a rolling month of
  // history for rotated escrows, without growing the published JSON forever.
  const watchedIds = new Set(events.map(event => event.id));
  const history = previous?.updates?.filter(update =>
    watchedIds.has(update.eventId) || nowMs - Date.parse(update.recordedAt) <= 30 * 86_400_000);
  const { updates, newUpdates, suppressedDuplicates } = mergeUpdates(history, events, nowIso);
  // On fallback runs `ranking` carries the previous scan's counts; report this run's own scan instead.
  const decisions = computeRunDecisions(events, nowIso, fallback
    ? { ...ranking, candidates: candidates.length, priced: priced.length, pricedTokens: byMint.size }
    : ranking);
  const run: RunSummary = {
    runNumber: (previous?.run?.runNumber ?? 0) + 1,
    checkedAt: snapshotCheckedAt,
    newUpdates,
    suppressedDuplicates,
    watchlistTotal: events.length,
    ranking,
    schedulesLoaded,
    upcomingPriced,
    followUps,
    decisions,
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
