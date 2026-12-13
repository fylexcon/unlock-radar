import { decodeStream } from "@streamflow/stream";
import { healthySnapshot } from "../lib/cadence";
import { test } from "node:test";
import assert from "node:assert/strict";
import escrowAccounts from "../fixtures/escrow-accounts.json";
import neetTransactions from "../fixtures/neet-transactions.json";
import { parseCoinGeckoNumber, refreshFeed } from "../lib/refresh";
import { groupRankedEvents } from "../lib/ranking";
import { deriveEventBadge, isActiveWarning } from "../lib/state";
import type { Transaction } from "../lib/transactions";
import { assessMarket, DOGE, NEET } from "../lib/watchlist";

const MOCK_RPC_URL = "https://rpc.example.invalid";
const MOCK_CG_KEY = "test-cg-key";
// Byte offsets of the u64 fields in @streamflow/stream's Solana streamLayout.
const MAGIC_OFFSET = 0;
const CANCELED_AT_OFFSET = 25;
const END_OFFSET = 33;
const START_OFFSET = 409;
const DEPOSITED_AMOUNT_OFFSET = 417;
const CLIFF_OFFSET = 441;
const CLIFF_AMOUNT_OFFSET = 449;
type EscrowAccount = (typeof escrowAccounts.escrows)[keyof typeof escrowAccounts.escrows];
const escrows: Record<string, EscrowAccount> = escrowAccounts.escrows;

function escrowDataWithTimestamp(escrow: string, offset: number, timestamp: bigint): string {
  const data = Buffer.from(escrows[escrow].value.data[0], "base64");
  data.writeBigUInt64LE(timestamp, offset);
  return data.toString("base64");
}

function escrowDataWithShiftedCliff(escrow: string, cliffSeconds: bigint): string {
  const data = Buffer.from(escrows[escrow].value.data[0], "base64");
  data.writeBigUInt64LE(cliffSeconds, START_OFFSET);
  data.writeBigUInt64LE(cliffSeconds, CLIFF_OFFSET);
  data.writeBigUInt64LE(cliffSeconds + 1n, END_OFFSET);
  return data.toString("base64");
}

type MockOverrides = {
  rpcStatus?: number;
  escrowData?: Record<string, string>;
  emptyHistory?: boolean;
  signaturesByAddress?: Record<
    string,
    (params: { before?: string; until?: string; limit?: number }) => { signature: string; blockTime: number | null; err: unknown }[]
  >;
  transactionsBySig?: Record<string, Transaction | null>;
  coingeckoStatus?: number;
  coingeckoAttributes?: {
    price_usd?: string | number | null;
    total_reserve_in_usd?: string | number | null;
    volume_usd?: { h24?: string | number | null };
  };
};

function createMockFetch(overrides: MockOverrides = {}): typeof fetch {
  const [claimTx, movementTx] = neetTransactions as Transaction[];
  const supplies = escrowAccounts.supplies as Record<string, unknown>;

  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (url === MOCK_RPC_URL) {
      if (overrides.rpcStatus && overrides.rpcStatus >= 400) {
        return new Response("RPC Error", { status: overrides.rpcStatus });
      }
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        method: string;
        params: unknown[];
      };

      if (payload.method === "getProgramAccounts") return Response.json({ result: [] });
      if (payload.method === "getAccountInfo") {
        const key = String(payload.params[0]);
        const escrow = escrows[key];
        const data = overrides.escrowData?.[key];
        const result = escrow && data
          ? { ...escrow, value: { ...escrow.value, data: [data, "base64"] } }
          : (escrow ?? { value: null });
        return Response.json({ jsonrpc: "2.0", id: 1, result });
      }
      if (payload.method === "getTokenSupply") {
        const key = String(payload.params[0]);
        return Response.json({ jsonrpc: "2.0", id: 1, result: supplies[key] });
      }
      if (payload.method === "getSignaturesForAddress") {
        const address = String(payload.params[0]);
        const opts = (payload.params[1] ?? {}) as { before?: string; until?: string; limit?: number };
        if (overrides.signaturesByAddress?.[address]) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: overrides.signaturesByAddress[address](opts),
          });
        }
        if (overrides.emptyHistory) return Response.json({ jsonrpc: "2.0", id: 1, result: [] });
        if (address === NEET.escrow) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: [{ signature: claimTx.transaction.signatures[0], blockTime: claimTx.blockTime, err: null }],
          });
        }
        if (address === "5sYvsCFdNxUxbWYxqbQt9zA9p8NAAcLndJ4sffeHduQC") {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: [{ signature: movementTx.transaction.signatures[0], blockTime: movementTx.blockTime, err: null }],
          });
        }
        return Response.json({ jsonrpc: "2.0", id: 1, result: [] });
      }
      if (payload.method === "getTransaction") {
        const sig = String(payload.params[0]);
        if (overrides.transactionsBySig && sig in overrides.transactionsBySig) {
          return Response.json({ jsonrpc: "2.0", id: 1, result: overrides.transactionsBySig[sig] });
        }
        const tx =
          sig === claimTx.transaction.signatures[0]
            ? claimTx
            : sig === movementTx.transaction.signatures[0]
              ? movementTx
              : null;
        return Response.json({ jsonrpc: "2.0", id: 1, result: tx });
      }
      throw new Error(`Unexpected RPC method in test mock: ${payload.method}`);
    }

    if (url.startsWith("https://pro-api.coingecko.com/")) {
      if (overrides.coingeckoStatus && overrides.coingeckoStatus >= 400) {
        return new Response("Rate limited", { status: overrides.coingeckoStatus });
      }
      const attrs = overrides.coingeckoAttributes ?? {
        price_usd: "1.20",
        total_reserve_in_usd: "213352.12",
        volume_usd: { h24: "113.35" },
      };
      return Response.json({
        data: [
          {
            attributes: {
              address: DOGE.mint,
              ...attrs,
            },
          },
        ],
      });
    }

    throw new Error(`Unexpected network URL in test mock: ${url}`);
  }) as typeof fetch;
}

test("retry transient RPC and pricing responses with backoff and Retry-After", async () => {
  const base = createMockFetch();
  let scans = 0, prices = 0;
  const delays: number[] = [];
  const feed = await refreshFeed(undefined, {
    now: () => new Date("2026-12-10T09:00:00Z"), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
    sleep: async (ms) => { delays.push(ms); },
    fetchImpl: async (input, init) => {
      if (input === MOCK_RPC_URL && JSON.parse(String(init?.body)).method === "getProgramAccounts" &&
          ++scans < 3) return new Response("", { status: 503 });
      if (input !== MOCK_RPC_URL && ++prices === 1) {
        return new Response("", { status: 429, headers: { "Retry-After": "2" } });
      }
      return base(input, init);
    },
  });
  assert.equal(scans, 3);
  assert.equal(prices, 2);
  assert.equal(feed.run?.ranking?.marketCalls, 2);
  assert.equal(feed.runHistory?.[0].status, "healthy");
  assert.equal(delays.length, 3);
  assert.ok(delays[0] > 0 && delays[1] > delays[0]);
  assert.equal(delays[2], 2000);
});

test("a thrown network error gets one retry, even if the second attempt also fails", async () => {
  for (const recover of [true, false]) {
    const base = createMockFetch();
    let calls = 0;
    const feed = await refreshFeed(undefined, {
      now: () => new Date("2026-12-10T09:00:00Z"), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
      sleep: async () => {},
      fetchImpl: async (input, init) => {
        if (input !== MOCK_RPC_URL && (++calls === 1 || !recover)) throw new TypeError("fetch failed");
        return base(input, init);
      },
    });
    assert.equal(calls, 2);
    assert.equal(feed.run?.ranking?.marketCalls, 2);
    assert.equal(healthySnapshot(feed), recover);
  }
});

test("a timed-out scan leaves pricing time and history stops at its earlier deadline", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const base = createMockFetch();
  let scans = 0;
  const feed = await refreshFeed(undefined, {
    now: () => new Date("2026-12-10T09:00:00Z"), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
    sleep: async (ms) => { clock += ms; },
    fetchImpl: async (input, init) => {
      if (input !== MOCK_RPC_URL) {
        clock += 30_000;
      } else if (JSON.parse(String(init?.body)).method === "getProgramAccounts") {
        scans++;
        clock += 210_000;
        throw new DOMException("Timed out", "TimeoutError");
      }
      return base(input, init);
    },
  });
  assert.equal(scans, 1);
  assert.equal(feed.run?.solana.error, "Refresh time budget exhausted.");
  assert.equal(feed.run?.coingecko.status, "ok");
  assert.equal(feed.events.find(e => e.escrow === NEET.escrow)?.evidenceState, "incomplete_history");
  assert.match(feed.run?.followUps?.error ?? "", /time budget/);
});

test("malformed source responses report the source without leaking response text", async () => {
  const base = createMockFetch();
  const feed = await refreshFeed(undefined, {
    now: () => new Date("2026-12-10T09:00:00Z"), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
    fetchImpl: async (input, init) => input !== MOCK_RPC_URL ||
      JSON.parse(String(init?.body)).method === "getProgramAccounts"
      ? new Response("<html>private text</html>") : base(input, init),
  });
  assert.equal(feed.run?.solana.error, "Solana getProgramAccounts returned invalid JSON.");
  assert.equal(feed.run?.coingecko.error, "CoinGecko returned invalid JSON.");
});

test("retry at most three times, never on permanent errors or beyond the time budget", async () => {
  for (const [status, after, attempts] of [[502, "", 3], [403, "", 1], [429, "3600", 1],
    [503, new Date(Date.now() + 3600000).toUTCString(), 1]] as const) {
    const base = createMockFetch();
    let calls = 0;
    const feed = await refreshFeed(undefined, {
      now: () => new Date("2026-12-10T09:00:00Z"), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
      sleep: async () => {},
      fetchImpl: async (input, init) => {
        if (input === MOCK_RPC_URL) return base(input, init);
        calls++;
        return new Response("", { status, headers: { "Retry-After": after } });
      },
    });
    assert.equal(calls, attempts);
    assert.equal(feed.runHistory?.[0].status, "partial");
  }
});

test("refreshFeed suppresses duplicate updates on consecutive identical runs", async () => {
  const t1 = new Date("2026-12-10T09:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:00.000Z");

  const run1 = await refreshFeed(undefined, {
    fetchImpl: createMockFetch(),
    now: () => t1,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  assert.equal(run1.mode, "live");
  assert.equal(run1.run?.runNumber, 1);
  assert.equal(run1.run?.newUpdates, 4);
  assert.equal(run1.run?.suppressedDuplicates, 0);
  assert.equal(run1.updates?.length, 4);
  assert.equal(run1.events.find((e) => e.symbol === DOGE.symbol)?.market?.warning, true);
  assert.equal(run1.events.find((e) => e.symbol === NEET.symbol)?.movement?.kind, "new_lock");

  const run2 = await refreshFeed(run1, {
    fetchImpl: createMockFetch(),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  assert.equal(run2.mode, "live");
  assert.equal(run2.run?.runNumber, 2);
  assert.equal(run2.run?.newUpdates, 0);
  assert.equal(run2.run?.suppressedDuplicates, 4);
  assert.equal(run2.updates?.length, 4);
  assert.deepEqual(
    run2.updates?.map((u) => [u.id, u.recordedAt]),
    run1.updates?.map((u) => [u.id, u.recordedAt]),
  );
});

test("run history starts with observed triggers only, keeps 24 attempts and timestamps failures independently", async () => {
  const start = Date.parse("2026-12-10T09:00:00Z");
  const options = { fetchImpl: createMockFetch(), rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY };
  const legacy = await refreshFeed(undefined, { ...options, now: () => new Date(start) });
  assert.equal(legacy.run?.trigger, "manual");
  delete legacy.run!.trigger;
  delete legacy.runHistory;
  let feed = await refreshFeed(legacy, {
    ...options, now: () => new Date(start + 3_600_000), trigger: "scheduler",
  });
  assert.equal(feed.run?.trigger, "scheduler");
  assert.deepEqual(feed.runHistory, [{
    at: "2026-12-10T10:00:00.000Z", trigger: "scheduler", status: "healthy",
    newUpdates: 0, suppressedDuplicates: 4,
    decisions: {
      candidatesFound: 0,
      unpricedCandidates: 0,
      cliffGroupsEvaluated: 1,
      belowThresholdGroups: 0,
      withinMarketLimitsGroups: 0,
      indeterminateGroups: 0,
      thinPoolGroups: 0,
      warningsActive: 1,
      warnedSymbols: [DOGE.symbol],
      warnedReasons: [
        `${DOGE.symbol} releases $601,393 at 25 Dec · 09:50 UTC. That is 5,306× its 24h volume and 2.82× its DEX reserves, so the agent raises a market warning.`,
      ],
      pendingFollowUps: 0,
      lines: [{ key: `${DOGE.mint}:${Date.parse(DOGE.scheduledAt)}`, symbol: DOGE.symbol, verdict: "alert", pressure: 5305.63 }],
    },
  }]);
  for (let hour = 2; hour <= 24; hour++) {
    feed = await refreshFeed(feed, {
      ...options, now: () => new Date(start + hour * 3_600_000), trigger: "github-schedule",
    });
  }
  const failed = await refreshFeed(feed, {
    ...options, fetchImpl: createMockFetch({ rpcStatus: 500, coingeckoStatus: 429 }),
    now: () => new Date(start + 25 * 3_600_000), trigger: "scheduler",
  });
  assert.equal(failed.checkedAt, feed.checkedAt);
  assert.equal(failed.runHistory?.length, 24);
  assert.equal(failed.runHistory?.[0].at, failed.lastAttemptAt);
  assert.equal(failed.runHistory?.[0].status, "failed");
  assert.equal(failed.runHistory?.[0].trigger, "scheduler");
  assert.equal(failed.runHistory?.[0].decisions, undefined);
  assert.equal(failed.runHistory?.at(-1)?.trigger, "github-schedule");
  assert.equal(failed.runHistory?.at(-1)?.at, "2026-12-10T11:00:00.000Z");
});

test("parseCoinGeckoNumber and refreshFeed separate valid zeros from missing values and recover", async () => {
  assert.equal(parseCoinGeckoNumber("0"), 0);
  assert.equal(parseCoinGeckoNumber(0), 0);
  assert.equal(parseCoinGeckoNumber(""), null);
  assert.equal(parseCoinGeckoNumber("   "), null);
  assert.equal(parseCoinGeckoNumber(null), null);
  assert.equal(parseCoinGeckoNumber(undefined), null);
  assert.equal(parseCoinGeckoNumber("-5"), null);

  const t1 = new Date("2026-12-10T09:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:00.000Z");
  const tThird = new Date("2026-12-10T11:00:00.000Z");

  // Run 1: valid zero reserves & valid zero volume -> fresh, warning false
  const run1 = await refreshFeed(undefined, {
    fetchImpl: createMockFetch({
      coingeckoAttributes: {
        price_usd: "1.20",
        total_reserve_in_usd: "0",
        volume_usd: { h24: "0" },
      },
    }),
    now: () => t1,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const doge1 = run1.events.find((e) => e.symbol === DOGE.symbol);
  assert.equal(doge1?.marketState, "fresh");
  assert.equal(doge1?.market?.reserveUsd, 0);
  assert.equal(doge1?.market?.volumeUsd, 0);
  assert.equal(doge1?.market?.warning, false);
  assert.equal(run1.run?.coingecko.status, "ok");

  // Run 2: missing/empty fields -> preserve prior market as stale instead of fabricating 0
  const run2 = await refreshFeed(run1, {
    fetchImpl: createMockFetch({
      coingeckoAttributes: {
        price_usd: "",
        total_reserve_in_usd: "",
        volume_usd: { h24: null },
      },
    }),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const doge2 = run2.events.find((e) => e.symbol === DOGE.symbol);
  assert.equal(doge2?.marketState, "stale");
  assert.equal(doge2?.market?.at, t1.toISOString());
  assert.equal(doge2?.market?.reserveUsd, 0);
  assert.equal(run2.run?.coingecko.status, "error");

  // Run 3: CoinGecko recovers with reserve/volume context -> recomputes warning and emits update once
  const run3 = await refreshFeed(run2, {
    fetchImpl: createMockFetch({
      coingeckoAttributes: {
        price_usd: "1.20",
        total_reserve_in_usd: "200000",
        volume_usd: { h24: "120" },
      },
    }),
    now: () => tThird,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const doge3 = run3.events.find((e) => e.symbol === DOGE.symbol);
  assert.equal(doge3?.marketState, "fresh");
  assert.equal(doge3?.market?.warning, true);
  assert.equal(run3.run?.coingecko.status, "ok");
  assert.equal(run3.run?.newUpdates, 1);
  assert.ok(run3.updates?.some((u) => u.state === "warning"));
});

test("refreshFeed isolates CoinGecko HTTP 429 and keeps prior snapshot age", async () => {
  const t1 = new Date("2026-12-10T09:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:00.000Z");

  const run1 = await refreshFeed(undefined, {
    fetchImpl: createMockFetch(),
    now: () => t1,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  const run2 = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ coingeckoStatus: 429 }),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  const doge2 = run2.events.find((e) => e.symbol === DOGE.symbol);
  const neet2 = run2.events.find((e) => e.symbol === NEET.symbol);
  assert.equal(doge2?.marketState, "stale");
  assert.equal(doge2?.market?.at, t1.toISOString());
  assert.equal(run2.run?.coingecko.status, "error");
  assert.equal(run2.run?.coingecko.lastOkAt, t1.toISOString());
  assert.equal(neet2?.evidenceState, "checked");
  assert.equal(neet2?.movement?.kind, "new_lock");
  assert.equal(run2.run?.newUpdates, 0);
  assert.equal(run2.run?.suppressedDuplicates, 4);
});

test("refreshFeed isolates Solana RPC HTTP 500 and preserves full cached snapshot on total outage", async () => {
  const t1 = new Date("2026-12-10T09:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:00.000Z");
  const tThird = new Date("2026-12-10T11:00:00.000Z");

  const run1 = await refreshFeed(undefined, {
    fetchImpl: createMockFetch(),
    now: () => t1,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  // Case A: Solana RPC fails while CoinGecko succeeds
  const rpcOutage = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ rpcStatus: 500 }),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  assert.equal(rpcOutage.mode, "live");
  assert.equal(rpcOutage.checkedAt, t1.toISOString());
  assert.equal(rpcOutage.lastAttemptAt, t2.toISOString());
  assert.equal(rpcOutage.runHistory?.[0].status, "partial");
  assert.equal(rpcOutage.runHistory?.[0].at, t2.toISOString());
  assert.equal(rpcOutage.run?.solana.status, "error");
  assert.equal(rpcOutage.run?.solana.lastOkAt, t1.toISOString());
  assert.equal(rpcOutage.run?.coingecko.status, "ok");
  assert.equal(rpcOutage.run?.coingecko.lastOkAt, t2.toISOString());
  const previousDoge = run1.events.find((e) => e.symbol === DOGE.symbol);
  assert.ok(previousDoge);
  const rpcOutageDoge = rpcOutage.events.find((e) => e.symbol === DOGE.symbol);
  assert.equal(rpcOutageDoge?.id, previousDoge.id);
  assert.equal(rpcOutageDoge?.scheduledAt, previousDoge.scheduledAt);
  assert.equal(rpcOutageDoge?.scheduleState, "unavailable");
  assert.equal(rpcOutageDoge?.marketState, "fresh");
  assert.equal(rpcOutage.events.find((e) => e.symbol === NEET.symbol)?.evidenceState, "checked");

  // Case B: Both Solana RPC and CoinGecko fail -> cached mode preserving previous checkedAt verbatim
  const totalOutage = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ rpcStatus: 500, coingeckoStatus: 429 }),
    now: () => tThird,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  assert.equal(totalOutage.mode, "cached");
  assert.equal(totalOutage.checkedAt, t1.toISOString());
  assert.equal(totalOutage.lastAttemptAt, tThird.toISOString());
  const outageDoge = totalOutage.events.find((e) => e.symbol === DOGE.symbol);
  const outageNeet = totalOutage.events.find((e) => e.symbol === NEET.symbol);
  assert.equal(outageDoge?.id, previousDoge.id);
  assert.equal(outageDoge?.scheduleState, "unavailable");
  assert.equal(outageDoge?.marketState, "stale");
  assert.equal(outageDoge?.evidenceState, "awaiting");
  assert.equal(outageNeet?.evidenceState, "checked");
  assert.equal(totalOutage.updates?.length, 4);
  assert.equal(totalOutage.run?.solana.status, "error");
  assert.equal(totalOutage.run?.coingecko.status, "error");
});

test("refreshFeed records a finalized cancellation and clears the active cliff warning", async (t) => {
  const options = { rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY };
  const previous = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch(),
    now: () => new Date("2026-12-10T09:00:00.000Z"),
  });
  const old = previous.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(old);
  assert.equal(old.market?.warning, true);
  assert.ok(previous.updates?.some((update) => update.id === `${old.id}:warning`));

  const canceledAt = "2026-12-10T09:30:00.000Z";
  const fetchImpl = t.mock.fn(createMockFetch({
    escrowData: {
      [DOGE.escrow]: escrowDataWithTimestamp(DOGE.escrow, CANCELED_AT_OFFSET, BigInt(Date.parse(canceledAt) / 1000)),
    },
  }));
  const result = await refreshFeed(previous, {
    ...options,
    fetchImpl,
    now: () => new Date("2026-12-10T10:00:00.000Z"),
  });

  const doge = result.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(doge);
  assert.equal(doge.id, old.id);
  assert.equal(doge.scheduleState, "canceled");
  assert.equal(doge.canceledAt, canceledAt);
  assert.equal(doge.market, undefined);
  assert.equal(doge.marketState, "missing");
  assert.deepEqual(deriveEventBadge(doge, result.checkedAt), { label: "Canceled · Schedule Void", tone: "slate" });
  assert.deepEqual(
    result.updates?.filter((update) => update.eventId === doge.id).map(({ id, state, at }) => ({ id, state, at })),
    [{ id: `${doge.id}:canceled`, state: "canceled", at: canceledAt }],
  );
  assert.equal(result.run?.solana.status, "ok");
  assert.equal(result.run?.schedulesLoaded, previous.events.length);
  assert.equal(result.run?.coingecko.status, "skipped");
  assert.equal(fetchImpl.mock.calls.filter(({ arguments: [url] }) => String(url).includes("coingecko.com")).length, 0);

  const outage = await refreshFeed(result, {
    ...options,
    fetchImpl: createMockFetch({ rpcStatus: 500 }),
    now: () => new Date("2026-12-10T11:00:00.000Z"),
  });
  assert.equal(outage.mode, "cached");
  assert.deepEqual(outage.events.find((event) => event.id === doge.id), doge);
});

test("refreshFeed checks a changed cliff without carrying over receipts from the prior event ID", async (t) => {
  const options = { rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY };
  const previous = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch(),
    now: () => new Date("2026-12-10T09:00:00.000Z"),
  });
  const old = previous.events.find((event) => event.escrow === NEET.escrow);
  assert.ok(old?.withdrawal);
  assert.ok(old.movement);

  const cliffMs = Date.parse(old.scheduledAt) - 60_000;
  const fetchImpl = t.mock.fn(createMockFetch({
    escrowData: { [NEET.escrow]: escrowDataWithShiftedCliff(NEET.escrow, BigInt(cliffMs / 1000)) },
    emptyHistory: true,
  }));
  const result = await refreshFeed(previous, {
    ...options,
    fetchImpl,
    now: () => new Date("2026-12-10T10:00:00.000Z"),
  });

  const neet = result.events.find((event) => event.escrow === NEET.escrow);
  assert.ok(neet);
  assert.notEqual(neet.id, old.id);
  assert.equal(neet.scheduledAt, new Date(cliffMs).toISOString());
  assert.equal(neet.scheduleState, "verified");
  assert.equal(neet.withdrawal, undefined);
  assert.equal(neet.movement, undefined);
  assert.equal(neet.evidenceState, "awaiting");
  assert.deepEqual(result.updates?.filter((update) => update.eventId === neet.id).map((update) => update.state), ["scheduled"]);
  assert.ok(fetchImpl.mock.calls.some(({ arguments: [url, init] }) => {
    if (url !== MOCK_RPC_URL || typeof init?.body !== "string") return false;
    const { method, params } = JSON.parse(init.body);
    return method === "getSignaturesForAddress" && params[0] === NEET.escrow;
  }));
});

test("Finding #4: pruned escrow history and truncated recipient history yield incomplete_history", async () => {
  const options = {
    now: () => new Date("2026-12-10T09:00:00.000Z"),
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  };

  // Case A: Pruned escrow history (only a post-cliff non-claim tx, no signature at/before scheduledAt)
  const postCliffSig = "NonClaimPostCliffSig111111111111111111111111111111";
  const postCliffTime = Math.floor(Date.parse(NEET.scheduledAt) / 1000) + 120;
  const nonClaimTx: Transaction = {
    blockTime: postCliffTime,
    transaction: {
      signatures: [postCliffSig],
      message: { accountKeys: [{ pubkey: NEET.escrow }], instructions: [] },
    },
    meta: { err: null, preTokenBalances: [], postTokenBalances: [] },
  };
  const prunedFeed = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch({
      signaturesByAddress: {
        [NEET.escrow]: () => [{ signature: postCliffSig, blockTime: postCliffTime, err: null }],
      },
      transactionsBySig: { [postCliffSig]: nonClaimTx },
    }),
  });
  const prunedNeet = prunedFeed.events.find((event) => event.escrow === NEET.escrow);
  assert.ok(prunedNeet);
  assert.equal(prunedNeet.withdrawal, undefined);
  assert.equal(prunedNeet.evidenceState, "incomplete_history");
  assert.deepEqual(deriveEventBadge(prunedNeet, prunedFeed.checkedAt), {
    label: "History Incomplete",
    tone: "amber",
  });

  // Case B: Recipient history hits MAX_PAGES (5 pages x 1000 sigs) without reaching withdrawal signature
  const recipientAta = "5sYvsCFdNxUxbWYxqbQt9zA9p8NAAcLndJ4sffeHduQC";
  let recipientPageCalls = 0;
  const truncatedFeed = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch({
      signaturesByAddress: {
        [recipientAta]: () => {
          recipientPageCalls += 1;
          const page = recipientPageCalls;
          return Array.from({ length: 1000 }, (_, i) => ({
            signature: `recipient-p${page}-tx-${i}`,
            blockTime: postCliffTime + 50_000 - page * 1000 - i,
            err: null,
          }));
        },
      },
    }),
  });
  const truncatedNeet = truncatedFeed.events.find((event) => event.escrow === NEET.escrow);
  assert.ok(truncatedNeet);
  assert.ok(truncatedNeet.withdrawal);
  assert.equal(truncatedNeet.movement, undefined);
  assert.equal(recipientPageCalls, 5);
  assert.equal(truncatedNeet.evidenceState, "incomplete_history");
  assert.deepEqual(deriveEventBadge(truncatedNeet, truncatedFeed.checkedAt), {
    label: "Withdrawn · History Incomplete",
    tone: "amber",
  });
});

test("Finding #5: isActiveWarning gates on verified schedule and fresh market while keeping historical updates", async () => {
  const t1 = new Date("2026-12-10T09:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:00.000Z");

  const run1 = await refreshFeed(undefined, {
    fetchImpl: createMockFetch(),
    now: () => t1,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const doge1 = run1.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(doge1);
  assert.equal(doge1.scheduleSource, "solana_rpc");
  assert.equal(doge1.scheduleVerifiedAt, t1.toISOString());
  assert.equal(isActiveWarning(doge1, t1.toISOString()), true);
  // Stale by clock (> 3h)
  assert.equal(isActiveWarning(doge1, "2026-12-10T13:00:01.000Z"), false);

  // Market becomes stale on CoinGecko 429 -> active warning false, historical warning preserved
  const cgOutage = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ coingeckoStatus: 429 }),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const dogeStale = cgOutage.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(dogeStale);
  assert.equal(dogeStale.marketState, "stale");
  assert.equal(isActiveWarning(dogeStale, t2.toISOString()), false);
  assert.ok(cgOutage.updates?.some((update) => update.id === `${dogeStale.id}:warning`));

  // Schedule becomes unavailable on RPC 500 -> active warning false, historical warning preserved
  const rpcOutage = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ rpcStatus: 500 }),
    now: () => t2,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const dogeUnverified = rpcOutage.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(dogeUnverified);
  assert.equal(dogeUnverified.scheduleState, "unavailable");
  assert.equal(dogeUnverified.scheduleVerifiedAt, t1.toISOString());
  assert.equal(isActiveWarning(dogeUnverified, t2.toISOString()), false);
  assert.ok(rpcOutage.updates?.some((update) => update.id === `${dogeUnverified.id}:warning`));
});

test("Finding #6: assessMarket and refreshFeed evaluate warning legs independently and track indeterminate status", async () => {
  const at = "2026-12-10T09:00:00.000Z";

  // Missing reserve + triggering volume -> warning true, triggered
  const missingReserveTrigger = assessMarket("10000", {
    at,
    priceUsd: 1,
    reserveUsd: null,
    volumeUsd: 500,
  });
  assert.equal(missingReserveTrigger.warning, true);
  assert.equal(missingReserveTrigger.warningStatus, "triggered");
  assert.equal(missingReserveTrigger.reserveLeg, "missing");
  assert.equal(missingReserveTrigger.volumeLeg, "triggered");

  // Zero reserve + non-triggering volume -> warning false, indeterminate
  const zeroReserveClearVol = assessMarket("10000", {
    at,
    priceUsd: 1,
    reserveUsd: 0,
    volumeUsd: 5_000_000,
  });
  assert.equal(zeroReserveClearVol.warning, false);
  assert.equal(zeroReserveClearVol.warningStatus, "indeterminate");
  assert.equal(zeroReserveClearVol.reserveLeg, "zero_denominator");
  assert.equal(zeroReserveClearVol.volumeLeg, "clear");

  // Live refresh with missing reserve and triggering volume -> fresh market with warning true
  const feed = await refreshFeed(undefined, {
    fetchImpl: createMockFetch({
      coingeckoAttributes: {
        price_usd: "1.20",
        total_reserve_in_usd: null,
        volume_usd: { h24: "500" },
      },
    }),
    now: () => new Date(at),
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });
  const doge = feed.events.find((event) => event.escrow === DOGE.escrow);
  assert.ok(doge);
  assert.equal(doge.marketState, "fresh");
  assert.equal(doge.market?.reserveUsd, null);
  assert.equal(doge.market?.volumeUsd, 500);
  assert.equal(doge.market?.warning, true);
  assert.equal(doge.market?.warningStatus, "triggered");
  assert.equal(feed.run?.coingecko.status, "ok");
});

test("Finding #10: invalid Streamflow layout, magic, or bounds are rejected and isolated cleanly", async () => {
  const options = {
    now: () => new Date("2026-12-10T09:00:00.000Z"),
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  };

  // Case 1: Truncated buffer (< 1104 bytes)
  const truncated = Buffer.from(escrows[DOGE.escrow].value.data[0], "base64")
    .subarray(0, 512)
    .toString("base64");
  const truncatedFeed = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch({ escrowData: { [DOGE.escrow]: truncated } }),
  });
  const dogeTruncated = truncatedFeed.events.find((event) => event.escrow === DOGE.escrow);
  assert.equal(dogeTruncated?.scheduleState, "unavailable");
  assert.equal(dogeTruncated?.scheduleSource, "watchlist_fallback");
  assert.equal(truncatedFeed.run?.solana.status, "partial");
  assert.match(truncatedFeed.run?.solana.error ?? "", /Unsupported Streamflow schedule layout/);

  // Case 2: Bad magic
  const badMagic = escrowDataWithTimestamp(DOGE.escrow, MAGIC_OFFSET, 99n);
  const badMagicFeed = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch({ escrowData: { [DOGE.escrow]: badMagic } }),
  });
  assert.equal(badMagicFeed.events.find((event) => event.escrow === DOGE.escrow)?.scheduleState, "unavailable");
  assert.equal(badMagicFeed.run?.solana.status, "partial");
  assert.match(badMagicFeed.run?.solana.error ?? "", /Unsupported Streamflow schedule layout/);

  // Case 3: cliffAmount > depositedAmount
  const badBoundsBuf = Buffer.from(escrows[DOGE.escrow].value.data[0], "base64");
  const deposited = badBoundsBuf.readBigUInt64LE(DEPOSITED_AMOUNT_OFFSET);
  badBoundsBuf.writeBigUInt64LE(deposited + 1n, CLIFF_AMOUNT_OFFSET);
  const badBoundsFeed = await refreshFeed(undefined, {
    ...options,
    fetchImpl: createMockFetch({ escrowData: { [DOGE.escrow]: badBoundsBuf.toString("base64") } }),
  });
  assert.equal(badBoundsFeed.events.find((event) => event.escrow === DOGE.escrow)?.scheduleState, "unavailable");
  assert.equal(badBoundsFeed.run?.solana.status, "partial");
  assert.match(badBoundsFeed.run?.solana.error ?? "", /Unsupported Streamflow schedule layout/);
});

// Exercise the production decoder with variations of the recorded Solana account.
// Each cliff is a separate escrow. The last two share a mint.
function scanFixture() {
  const now = Date.parse("2026-12-10T09:00:00Z");
  const cliff = now + 7 * 86_400_000;
  const base = escrows[DOGE.escrow].value;
  const rows = Array.from({ length: 36 }, (_, index) => {
    const data = Buffer.from(base.data[0], "base64");
    const at = index === 33 ? cliff + 1000 : index === 34 ? now : cliff;
    for (const offset of [START_OFFSET, CLIFF_OFFSET, END_OFFSET]) data.writeBigUInt64LE(BigInt(at / 1000), offset);
    data.writeBigUInt64LE(BigInt(index + 1) * 1_000_000_000n, CLIFF_AMOUNT_OFFSET);
    if (index === 35) data.writeBigUInt64LE(1n, CANCELED_AT_OFFSET);
    data.writeUInt32LE(Math.min(index, 31), 177);
    const mint = decodeStream(data).mint.toBase58();
    return { pubkey: "escrow-" + index, data, mint };
  });
  const fallback = createMockFetch();
  const batches: string[][] = [];
  const history: string[] = [];
  let failScan = false;
  let failBatch = 0;
  let unlisted = new Set<string>();
  const fetchImpl: typeof fetch = async (input, init) => {
    if (String(input) === MOCK_RPC_URL) {
      const { method, params } = JSON.parse(String(init?.body));
      if (method === "getProgramAccounts") {
        if (failScan) return new Response("", { status: 503 });
        const { offset, length } = params[1].dataSlice;
        return Response.json({ result: [...rows, rows[0]].map(({ pubkey, data }) => ({
          pubkey, account: { ...base, data: [data.subarray(offset, offset + length).toString("base64"), "base64"] },
        })) });
      }
      const account = (key: string) => {
        const row = rows.find(row => row.pubkey === key);
        if (row) return { ...base, data: [row.data.toString("base64"), "base64"] };
        if (rows.some(row => row.mint === key)) return {
          owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          data: [Buffer.from([9, 1]).toString("base64"), "base64"],
        };
      };
      if (method === "getMultipleAccounts") {
        return Response.json({ result: { value: params[0].map(account) } });
      }
      if (method === "getAccountInfo" && account(params[0])) {
        return Response.json({ result: { value: account(params[0]) } });
      }
      if (method === "getTokenSupply" && account(params[0])) {
        return Response.json({ result: { value: { decimals: 9 } } });
      }
      if (method === "getSignaturesForAddress") history.push(params[0]);
      return fallback(input, init);
    }
    const mints = String(input).split("/").at(-1)!.split(",");
    batches.push(mints);
    if (failBatch && batches.length >= failBatch) return new Response("", { status: 429 });
    return Response.json({ data: mints.filter(mint => mint !== rows[3].mint && !unlisted.has(mint)).map(address => ({
      attributes: { address, symbol: "TOKEN", price_usd: address === rows[0].mint ? "9000" : "100",
        total_reserve_in_usd: address === rows[0].mint ? null : "1000" },
    })) });
  };
  return {
    now, cliff, rows, batches, history,
    failScan: () => { failScan = true; },
    failBatch: (n: number) => { failBatch = n; },
    unlist: (mints: string[]) => { unlisted = new Set(mints); },
    options: (time = now) => ({ fetchImpl, rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY,
      now: () => new Date(time), sleep: async () => {} }),
  };
}

test("rank verified cliffs grouped by mint by summed USD, deduplicate mints, then follow through the cliff", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  assert.deepEqual(feed.run?.ranking, {
    complete: true, candidates: 33, priced: 32, pricedTokens: 31, ranked: 25, rankedEscrows: 26, omittedEscrows: 0, marketCalls: 2,
  });
  assert.deepEqual(scan.batches.map(batch => batch.length), [30, 3]);
  assert.equal(new Set(scan.batches.flat()).size, 33);
  assert.equal(feed.events.length, 28);
  assert.equal(feed.run?.watchlistTotal, feed.events.length);
  assert.equal(feed.events[0].escrow, "escrow-0");
  assert.equal(feed.events[0].rank, 1);
  assert.equal(feed.events[0].market?.estimatedUsd, 9000);
  assert.equal(feed.events[0].market?.warningStatus, "indeterminate");
  assert.equal(feed.events[0].market?.thinPool, false);
  // escrow-32 ($3,300) and escrow-31 ($3,200) share mint 31 and group together at rank #2 ($6,500 combined).
  assert.equal(feed.events[1].mint, feed.events[2].mint);
  assert.equal(feed.events[1].rank, 2);
  assert.equal(feed.events[2].rank, 2);
  assert.equal(feed.events[1].market?.estimatedUsd, 3300);
  assert.equal(feed.events[2].market?.estimatedUsd, 3200);
  assert.equal(feed.events[1].market?.thinPool, true);
  assert.equal(feed.events[25].rank, 25);
  assert.equal(new Set(feed.events.filter(e => e.rank).map(e => e.mint)).size, 25);
  assert.ok(healthySnapshot(feed));
  // Splitting a rank across two mints or putting a mint out of rank order fails the health check.
  const badRank = { ...feed.events[0], rank: 2 };
  assert.equal(healthySnapshot({ ...feed, events: [badRank, ...feed.events.slice(1)] }), false);

  const rerun = await refreshFeed(feed, scan.options());
  assert.equal(rerun.run?.newUpdates, 0);
  assert.deepEqual(rerun.events.map(e => e.id), feed.events.map(e => e.id));
  const rolled = await refreshFeed(rerun, scan.options(scan.now + 1000));
  assert.equal(rolled.run?.ranking?.candidates, 34);
  assert.ok(rolled.events.some(event => event.escrow === "escrow-33"));
  const past = await refreshFeed(rolled, scan.options(scan.cliff + 1000));
  assert.ok(scan.history.includes("escrow-0"));
  assert.equal(past.events.find(e => e.escrow === "escrow-0")?.market, undefined);
  assert.equal(past.run?.ranking?.ranked, 0);
  const later = await refreshFeed(past, scan.options(scan.cliff + 8 * 86_400_000));
  assert.equal(later.events.length, 2);
});

test("only the largest 15 of 20 escrows are stored, while all 20 determine value, rank and next cliff", async () => {
  const scan = scanFixture();
  const source = scan.rows[31];
  const early = scan.now + 60_000;
  for (let i = 0; i < 18; i++) {
    const data = Buffer.from(source.data);
    data.writeBigUInt64LE(i < 5 ? 1_000_000_000n : 1_700_000_000n, CLIFF_AMOUNT_OFFSET);
    if (i === 0) {
      for (const offset of [START_OFFSET, CLIFF_OFFSET, END_OFFSET]) data.writeBigUInt64LE(BigInt(early / 1000), offset);
    }
    scan.rows.push({ ...source, pubkey: "extra-" + i, data });
  }
  const feed = await refreshFeed(undefined, scan.options());
  const [first, second] = groupRankedEvents(feed.events);
  assert.equal(first.events.length, 15);
  assert.equal(first.omittedEscrows, 5);
  assert.equal(first.totalEstimatedUsd, 9210);
  assert.equal(second.totalEstimatedUsd, 9000);
  assert.equal(first.earliestAt, new Date(early).toISOString());
  assert.ok(first.events.every(e => e.market!.estimatedUsd >= 170));
  assert.equal(feed.events.filter(e => e.mint === source.mint).length, 15);
  assert.equal(feed.run?.ranking?.omittedEscrows, 5);
  assert.equal(feed.run?.ranking?.rankedEscrows, 39);
  assert.ok(healthySnapshot(feed));
  const malformed = structuredClone(feed);
  malformed.events[0].omitted!.count--;
  assert.equal(healthySnapshot(malformed), false);
  malformed.events[0].omitted!.count++;
  malformed.events[0].omitted!.estimatedUsd = 10_000;
  assert.equal(healthySnapshot(malformed), false);
  const rerun = await refreshFeed(feed, scan.options());
  assert.ok(healthySnapshot(rerun));
  assert.equal(rerun.run?.newUpdates, 0);
  const repriced = await refreshFeed(rerun, {
    ...scan.options(scan.now + 1000),
    fetchImpl: async (input, init) => {
      if (input === MOCK_RPC_URL) return new Response("", { status: 403 });
      const response = await scan.options().fetchImpl(input, init);
      const { data } = await response.json();
      for (const { attributes } of data) attributes.price_usd = Number(attributes.price_usd) * 2;
      return Response.json({ data });
    },
  });
  assert.equal(repriced.run?.ranking?.omittedEscrows, 5);
  assert.equal(groupRankedEvents(repriced.events)[0].totalEstimatedUsd, 18_420);
  scan.failBatch(1);
  const partial = await refreshFeed(rerun, scan.options());
  assert.equal(groupRankedEvents(partial.events)[0].totalEstimatedUsd, 9210);
  assert.equal(partial.run?.ranking?.omittedEscrows, 5);
});

test("the 150-escrow budget preserves all 25 token ranks and excludes omitted details from follow-ups", async () => {
  const scan = scanFixture();
  for (const source of scan.rows.slice(10, 22)) {
    for (let i = 0; i < 14; i++) scan.rows.push({ ...source, pubkey: source.pubkey + "-copy-" + i });
  }
  const feed = await refreshFeed(undefined, scan.options());
  assert.equal(feed.run?.ranking?.rankedEscrows, 150);
  assert.equal(feed.events.length, 152);
  const groups = groupRankedEvents(feed.events);
  assert.equal(groups.length, 25);
  assert.ok(groups.every(g => g.events.length > 0 && g.events.length <= 15));
  assert.equal(groups.reduce((sum, g) => sum + g.omittedEscrows, 0), 44);
  assert.ok(healthySnapshot(feed));
  const past = await refreshFeed(feed, scan.options(scan.cliff + 2000));
  assert.equal(past.run?.followUps?.total, 151); // Includes pinned NEET.
});

test("scan failures retain prior watches, and a failed price batch leaves a retryable partial ranking", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  scan.failScan();
  const next = await refreshFeed(feed, scan.options(scan.now + 3600000));
  assert.equal(next.run?.ranking?.complete, false);
  assert.equal(next.run?.solana.status, "partial");
  assert.equal(next.events.length, feed.events.length);
  assert.deepEqual(next.events.filter(e => e.rank).map(e => [e.escrow, e.rank]),
    feed.events.filter(e => e.rank).map(e => [e.escrow, e.rank]));
  assert.ok(next.events.filter(e => e.rank).every(e => e.scheduleVerifiedAt === next.checkedAt && e.marketState === "fresh"));
  assert.equal(healthySnapshot(next), false);

  const limited = scanFixture();
  limited.failBatch(2);
  const partial = await refreshFeed(undefined, limited.options());
  assert.equal(partial.run?.coingecko.status, "partial");
  assert.equal(partial.run?.ranking?.complete, false);
  assert.ok(partial.events.some(event => event.rank));
  assert.equal(healthySnapshot(partial), false);
});

test("a Solana outage keeps the previous ranking, and a failed prior batch cannot drop the leaders", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  const base = scan.options(scan.now + 3600000);

  const outage = await refreshFeed(feed, { ...base, fetchImpl: async (input, init) =>
    String(input) === MOCK_RPC_URL ? new Response("", { status: 429 }) : base.fetchImpl(input, init) });
  assert.equal(outage.run?.solana.status, "error");
  assert.equal(outage.run?.ranking?.complete, false);
  assert.equal(outage.run?.ranking?.ranked, 25);
  assert.equal(outage.run?.ranking?.candidates, feed.run?.ranking?.candidates);
  assert.deepEqual(outage.events.filter(e => e.rank).map(e => [e.escrow, e.rank]),
    feed.events.filter(e => e.rank).map(e => [e.escrow, e.rank]));
  assert.equal(healthySnapshot(outage), false);

  let batches = 0;
  const failed = await refreshFeed(feed, { ...base, fetchImpl: async (input, init) => {
    if (String(input) === MOCK_RPC_URL && JSON.parse(String(init?.body)).method === "getMultipleAccounts" &&
        ++batches <= 3) return new Response("", { status: 429 });
    return base.fetchImpl(input, init);
  } });
  assert.equal(failed.run?.ranking?.complete, false);
  // At now + 1h, escrow-33 ($3,400) joins mint 31 ($3,300 + $3,200 = $9,900 combined),
  // moving mint 31 to rank #1 while prior leader escrow-0 ($9,000) is still reloaded via scan at rank #2.
  assert.deepEqual(failed.events.filter(e => e.rank === 1).map(e => e.escrow), ["escrow-33", "escrow-32", "escrow-31"]);
  const leader = failed.events.find(e => e.escrow === "escrow-0")!;
  assert.equal(leader.rank, 2);
  assert.equal(leader.scheduleState, "verified");
  assert.equal(new Set(failed.events.map(e => e.escrow)).size, failed.events.length);
  assert.equal(failed.events.filter(e => e.rank).length, 27);
  assert.equal(new Set(failed.events.filter(e => e.rank).map(e => e.mint)).size, 25);
});

test("discovery restores prior leaders when both the prior batch and pricing fail", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  const base = scan.options(scan.now + 1000);
  scan.failBatch(1);
  let batches = 0;
  const next = await refreshFeed(feed, { ...base, fetchImpl: async (input, init) => {
    if (input === MOCK_RPC_URL && JSON.parse(String(init?.body)).method === "getMultipleAccounts" &&
        ++batches === 1) return new Response("", { status: 403 });
    return base.fetchImpl(input, init);
  } });
  assert.equal(next.run?.solana.status, "partial");
  assert.equal(next.run?.coingecko.status, "error");
  const ranked = next.events.filter(e => e.rank);
  assert.deepEqual(ranked.map(e => [e.escrow, e.rank]), feed.events.filter(e => e.rank).map(e => [e.escrow, e.rank]));
  assert.ok(ranked.every(e => e.scheduleVerifiedAt === next.checkedAt && e.marketState === "stale"));
});

test("fallback renumbers surviving mints after the leading cliff passes", async () => {
  const scan = scanFixture();
  for (const offset of [START_OFFSET, CLIFF_OFFSET, END_OFFSET]) {
    scan.rows[0].data.writeBigUInt64LE(BigInt(scan.now / 1000 + 1), offset);
  }
  const feed = await refreshFeed(undefined, scan.options());
  assert.equal(feed.events[0].rank, 1);
  scan.failBatch(1);
  const next = await refreshFeed(feed, scan.options(scan.now + 2000));
  assert.equal(next.events.find(e => e.escrow === "escrow-0")?.rank, undefined);
  assert.deepEqual(next.events.filter(e => e.rank === 1).map(e => e.escrow), ["escrow-32", "escrow-31"]);
  assert.deepEqual([...new Set(next.events.filter(e => e.rank).map(e => e.rank))],
    Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(next.run?.ranking?.ranked, 24);
});

test("a legacy per-escrow feed upgrades on refresh without losing watches or replaying updates", async () => {
  const scan = scanFixture();
  const legacy = await refreshFeed(undefined, scan.options());
  const ranking = legacy.run!.ranking!;
  delete ranking.pricedTokens;
  delete ranking.rankedEscrows;
  delete ranking.omittedEscrows;
  delete legacy.run!.followUps;
  legacy.events.splice(25, 1);
  legacy.run!.watchlistTotal--;
  legacy.run!.schedulesLoaded--;
  legacy.run!.upcomingPriced--;
  legacy.events.forEach((event, index) => {
    if (event.rank) event.rank = index + 1;
    if (event.market) delete event.market.thinPool;
  });
  assert.ok(healthySnapshot(legacy));
  const next = await refreshFeed(legacy, scan.options());
  assert.ok(healthySnapshot(next));
  assert.equal(next.run?.ranking?.pricedTokens, 31);
  assert.equal(next.run?.ranking?.rankedEscrows, 26);
  assert.equal(next.run?.newUpdates, 0);
  assert.ok(legacy.events.every(old => next.events.some(e => e.id === old.id)));
});

test("a finalized null drops an upcoming prior watch without claiming a cancellation or degrading health", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  const [closed] = scan.rows.splice(scan.rows.findIndex(row => row.pubkey === "escrow-32"), 1);
  const next = await refreshFeed(feed, scan.options(scan.now + 1000));
  assert.ok(feed.events.some(e => e.escrow === closed.pubkey));
  assert.ok(!next.events.some(e => e.escrow === closed.pubkey));
  assert.ok(!next.updates?.some(u => u.state === "canceled"));
  assert.ok(healthySnapshot(next));
});

test("closed post-cliff watches with both receipts keep their evidence without a follow-up error", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  const receipt = feed.events.find(e => e.escrow === NEET.escrow)!;
  const closed = feed.events.find(e => e.escrow === "escrow-32")!;
  closed.withdrawal = receipt.withdrawal;
  closed.movement = receipt.movement;
  scan.rows.splice(32, 1);
  const next = await refreshFeed(feed, scan.options(scan.cliff + 1000));
  assert.equal(next.events.find(e => e.id === closed.id)?.evidenceState, "checked");
  assert.equal(next.run?.followUps?.error, undefined);
  assert.ok(healthySnapshot(next));
});

test("a failed first price batch keeps the previous ranking, and history lookups stop at the run budget", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  scan.failBatch(scan.batches.length + 1);
  const unpriced = await refreshFeed(feed, scan.options(scan.now + 3600000));
  assert.equal(unpriced.run?.coingecko.status, "error");
  assert.equal(unpriced.run?.ranking?.complete, false);
  assert.equal(unpriced.run?.ranking?.ranked, 25);
  assert.deepEqual(unpriced.events.filter(e => e.rank).map(e => e.escrow),
    feed.events.filter(e => e.rank).map(e => e.escrow));
  assert.equal(new Set(unpriced.events.map(e => e.escrow)).size, unpriced.events.length);

  const fresh = scanFixture();
  const ranked = await refreshFeed(undefined, fresh.options());
  const late = await refreshFeed(ranked, { ...fresh.options(fresh.cliff + 1000), evidenceBudgetMs: -1 });
  assert.equal(late.events.find(e => e.escrow === "escrow-0")?.evidenceState, "incomplete_history");
  // Follow-ups cut by the run budget are still pending. They are reported, but the
  // run is healthy, so the scheduler does not rerun the whole scan within the hour.
  assert.equal(late.run?.solana.status, "ok");
  assert.match(late.run?.followUps?.error ?? "", /time budget/);
  assert.ok(late.run!.followUps!.incomplete >= 1);
  assert.equal(late.run?.followUps?.total, late.events.filter(e =>
    e.scheduleState !== "canceled" && Date.parse(e.scheduledAt) <= fresh.cliff + 1000).length);
  assert.equal(late.runHistory?.[0].status, "healthy");
  assert.equal(healthySnapshot(late), true);
});

test("a few unlisted watches stay healthy, a missing price batch or many unpriced watches do not", async () => {
  const scan = scanFixture();
  const feed = await refreshFeed(undefined, scan.options());
  const ranked = feed.events.filter(e => e.rank);
  const singleMint = ranked.filter(e => ranked.filter(other => other.mint === e.mint).length === 1);
  // Three single-escrow ranked tokens lose their CoinGecko listing: 27 of 30 upcoming watches priced (exact 90%).
  scan.unlist(singleMint.slice(0, 3).map(e => e.mint));
  const next = await refreshFeed(feed, scan.options(scan.now + 3600000));
  assert.equal(next.run?.upcomingPriced, next.events.filter(e => e.marketState === "fresh").length);
  assert.ok(next.events.some(e => e.marketState === "stale"));
  assert.equal(next.run?.coingecko.status, "ok");
  assert.equal(next.runHistory?.[0].status, "healthy");
  assert.equal(healthySnapshot(next), true);
  // A fourth unlisted token drops upcoming coverage to 27 of 31 (< 90%).
  scan.unlist(singleMint.slice(0, 4).map(e => e.mint));
  const thin = await refreshFeed(feed, scan.options(scan.now + 3600000));
  assert.equal(thin.run?.coingecko.status, "partial");
  assert.equal(thin.runHistory?.[0].status, "partial");
  assert.equal(healthySnapshot(thin), false);
});

test("refreshFeed aggregates simultaneous releases (tygary-like) before warning checks and emits one alert", async () => {
  const now = Date.parse("2026-12-10T09:00:00Z");
  const cliff = now + 3 * 86_400_000;
  const base = escrows[DOGE.escrow].value;
  const tygaryRows = Array.from({ length: 5 }, (_, index) => {
    const data = Buffer.from(base.data[0], "base64");
    for (const offset of [START_OFFSET, CLIFF_OFFSET, END_OFFSET]) {
      data.writeBigUInt64LE(BigInt(cliff / 1000), offset);
    }
    // 435 tokens (9 decimals) -> $435 each at $1, $2,175 combined across all 5 releases.
    data.writeBigUInt64LE(435_000_000_000n, CLIFF_AMOUNT_OFFSET);
    data.writeUInt32LE(777, 177);
    const mint = decodeStream(data).mint.toBase58();
    return { pubkey: `tygary-escrow-${index}`, data, mint };
  });
  const tygaryMint = tygaryRows[0].mint;
  const fallback = createMockFetch();
  const fetchImpl: typeof fetch = async (input, init) => {
    if (String(input) === MOCK_RPC_URL) {
      const { method, params } = JSON.parse(String(init?.body));
      if (method === "getProgramAccounts") {
        const { offset, length } = params[1].dataSlice;
        return Response.json({
          result: tygaryRows.map(({ pubkey, data }) => ({
            pubkey,
            account: { ...base, data: [data.subarray(offset, offset + length).toString("base64"), "base64"] },
          })),
        });
      }
      const account = (key: string) => {
        const row = tygaryRows.find((r) => r.pubkey === key);
        if (row) return { ...base, data: [row.data.toString("base64"), "base64"] };
        if (key === tygaryMint) {
          return {
            owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            data: [Buffer.from([9, 1]).toString("base64"), "base64"],
          };
        }
      };
      if (method === "getMultipleAccounts") {
        return Response.json({ result: { value: params[0].map(account) } });
      }
      return fallback(input, init);
    }
    return Response.json({
      data: [
        {
          attributes: {
            address: DOGE.mint,
            price_usd: "1.20",
            total_reserve_in_usd: "213352.12",
            volume_usd: { h24: "113.35" },
          },
        },
        {
          attributes: {
            address: tygaryMint,
            symbol: "tygary",
            price_usd: "1",
            total_reserve_in_usd: "25000",
            volume_usd: { h24: "52.49" },
          },
        },
      ],
    });
  };

  const options = { fetchImpl, rpcUrl: MOCK_RPC_URL, coingeckoApiKey: MOCK_CG_KEY, now: () => new Date(now), sleep: async () => {} };
  const feed = await refreshFeed(undefined, options);
  assert.equal(healthySnapshot(feed), true);

  const tygaryEvents = feed.events.filter((e) => e.mint === tygaryMint);
  assert.equal(tygaryEvents.length, 5);
  for (const ev of tygaryEvents) {
    assert.equal(ev.symbol, "tygary");
    assert.equal(ev.market?.estimatedUsd, 435);
    assert.equal(ev.market?.groupCount, 5);
    assert.equal(ev.market?.groupEstimatedUsd, 2175);
    assert.equal(ev.market?.warning, true);
    assert.equal(ev.market?.volumeLeg, "triggered");
    assert.equal(ev.market?.reserveLeg, "clear");
  }

  const tygaryWarnings = (feed.updates ?? []).filter((u) => u.symbol === "tygary" && u.state === "warning");
  assert.equal(tygaryWarnings.length, 1);
  assert.match(tygaryWarnings[0].summary, /5 releases at the same time · \$2,175 combined/);

  // Re-running with identical data suppresses the grouped warning as a duplicate.
  const rerun = await refreshFeed(feed, { ...options, now: () => new Date(now + 60_000) });
  assert.equal(rerun.run?.newUpdates, 0);
  assert.equal((rerun.updates ?? []).filter((u) => u.symbol === "tygary" && u.state === "warning").length, 1);
});
