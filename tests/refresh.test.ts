import { test } from "node:test";
import assert from "node:assert/strict";
import escrowAccounts from "../fixtures/escrow-accounts.json";
import neetTransactions from "../fixtures/neet-transactions.json";
import { parseCoinGeckoNumber, refreshFeed } from "../lib/refresh";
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
        price_usd: "1.20",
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
