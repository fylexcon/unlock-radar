import { test } from "node:test";
import assert from "node:assert/strict";
import escrowAccounts from "../fixtures/escrow-accounts.json";
import neetTransactions from "../fixtures/neet-transactions.json";
import { parseCoinGeckoNumber, refreshFeed } from "../lib/refresh";
import type { Transaction } from "../lib/transactions";
import { DOGE, NEET } from "../lib/watchlist";

const MOCK_RPC_URL = "https://rpc.example.invalid";
const MOCK_CG_KEY = "test-cg-key";

type MockOverrides = {
  rpcStatus?: number;
  coingeckoStatus?: number;
  coingeckoAttributes?: {
    price_usd?: string | number | null;
    total_reserve_in_usd?: string | number | null;
    volume_usd?: { h24?: string | number | null };
  };
};

function createMockFetch(overrides: MockOverrides = {}): typeof fetch {
  const [claimTx, movementTx] = neetTransactions as Transaction[];
  const escrows = escrowAccounts.escrows as Record<string, unknown>;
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
        return Response.json({ jsonrpc: "2.0", id: 1, result: escrows[key] ?? { value: null } });
      }
      if (payload.method === "getTokenSupply") {
        const key = String(payload.params[0]);
        return Response.json({ jsonrpc: "2.0", id: 1, result: supplies[key] });
      }
      if (payload.method === "getSignaturesForAddress") {
        const address = String(payload.params[0]);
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
  const t3 = new Date("2026-12-10T11:00:00.000Z");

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
    now: () => t3,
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
  const t3 = new Date("2026-12-10T11:00:00.000Z");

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
  assert.equal(rpcOutage.run?.solana.status, "error");
  assert.equal(rpcOutage.run?.solana.lastOkAt, t1.toISOString());
  assert.equal(rpcOutage.run?.coingecko.status, "ok");
  assert.equal(rpcOutage.run?.coingecko.lastOkAt, t2.toISOString());
  assert.equal(rpcOutage.events.find((e) => e.symbol === DOGE.symbol)?.marketState, "fresh");
  assert.equal(rpcOutage.events.find((e) => e.symbol === NEET.symbol)?.evidenceState, "checked");

  // Case B: Both Solana RPC and CoinGecko fail -> cached mode preserving previous checkedAt verbatim
  const totalOutage = await refreshFeed(run1, {
    fetchImpl: createMockFetch({ rpcStatus: 500, coingeckoStatus: 429 }),
    now: () => t3,
    rpcUrl: MOCK_RPC_URL,
    coingeckoApiKey: MOCK_CG_KEY,
  });

  assert.equal(totalOutage.mode, "cached");
  assert.equal(totalOutage.checkedAt, t1.toISOString());
  assert.equal(totalOutage.lastAttemptAt, t3.toISOString());
  const outageDoge = totalOutage.events.find((e) => e.symbol === DOGE.symbol);
  const outageNeet = totalOutage.events.find((e) => e.symbol === NEET.symbol);
  assert.equal(outageDoge?.marketState, "stale");
  assert.equal(outageDoge?.evidenceState, "awaiting");
  assert.equal(outageNeet?.evidenceState, "checked");
  assert.equal(totalOutage.updates?.length, 4);
  assert.equal(totalOutage.run?.solana.status, "error");
  assert.equal(totalOutage.run?.coingecko.status, "error");
});
