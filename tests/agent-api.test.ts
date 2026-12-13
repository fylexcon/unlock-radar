import { test } from "node:test";
import assert from "node:assert/strict";
import { callTool, handleMcpMessage, TOOLS } from "../lib/agent-api";
import { applyCliffGroupThresholds, assessMarket, eventFromSchedule } from "../lib/watchlist";
import type { Feed, RadarEvent } from "../lib/types";
import { POST, GET } from "../app/api/mcp/route";

const checkedAt = "2026-12-13T10:00:00.000Z";
function upcoming(escrow: string, symbol: string, amount: string, reserveUsd: number | null, volumeUsd: number | null, scheduledAt: string): RadarEvent {
  return {
    ...eventFromSchedule({ escrow, mint: `mint-${symbol}`, symbol, scheduledAt, amount }),
    scheduleState: "verified",
    scheduleSource: "solana_rpc",
    scheduleVerifiedAt: checkedAt,
    marketState: "fresh",
    market: assessMarket(amount, { at: checkedAt, priceUsd: 1, reserveUsd, volumeUsd }),
    evidenceState: "awaiting",
  };
}
const feed = {
  mode: "live",
  checkedAt,
  events: applyCliffGroupThresholds([
    upcoming("a", "STREAM", "17657", 407_901, 990, "2026-12-17T13:00:00.000Z"),
    upcoming("b", "KMNO", "319853", 1_685_827, 1_139_001, "2026-12-14T07:00:00.000Z"),
    upcoming("c", "LATE", "50000", 1_000, 10, "2026-12-30T07:00:00.000Z"),
  ]),
  updates: [],
} as unknown as Feed;
const load = async () => feed;

test("tools are listed as read-only with input schemas", async () => {
  const reply = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, load, checkedAt);
  const tools = (reply as { result: { tools: typeof TOOLS } }).result.tools;
  assert.deepEqual(tools.map(t => t.name), ["list_upcoming_unlocks", "explain_unlock", "get_warning_outcomes", "get_latest_run"]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && t.inputSchema.type === "object"));
});

test("list_upcoming_unlocks keeps the 7-day window, sorts by value and carries the reasoning", () => {
  const result = callTool("list_upcoming_unlocks", {}, feed, checkedAt) as { unlocks: { symbol: string; verdict: string; reason: string; wouldChangeIf: string | null }[]; attribution: string };
  assert.deepEqual(result.unlocks.map(u => u.symbol), ["KMNO", "STREAM"]);
  assert.equal(result.unlocks[1].verdict, "alert");
  assert.match(result.unlocks[1].reason, /17\.8× its 24h volume/);
  assert.match(result.unlocks[1].wouldChangeIf ?? "", /24h volume rose above \$17,657/);
  assert.match(result.attribution, /CoinGecko/);
  const alerts = callTool("list_upcoming_unlocks", { verdict: "alert" }, feed, checkedAt) as { unlocks: unknown[] };
  assert.equal(alerts.unlocks.length, 1);
});

test("explain_unlock returns every check, and bad input is a tool error, not a crash", async () => {
  const result = callTool("explain_unlock", { symbol: "stream" }, feed, checkedAt) as { found: number; cliffs: { checks: { id: string }[] }[] };
  assert.equal(result.found, 1);
  assert.deepEqual(result.cliffs[0].checks.map(c => c.id), ["schedule", "floor", "reserves", "volume", "thin"]);
  const reply = await handleMcpMessage(
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_upcoming_unlocks", arguments: { days: 30 } } },
    load,
    checkedAt,
  );
  assert.equal((reply as { result: { isError: boolean } }).result.isError, true);
});

test("the HTTP endpoint answers initialize, ignores notifications and refuses GET streams", async () => {
  const post = (body: unknown) => POST(new Request("http://localhost/api/mcp", { method: "POST", body: JSON.stringify(body) }));
  const init = await (await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
  assert.equal(init.result.serverInfo.name, "unlock-radar");
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const unknown = await (await post({ jsonrpc: "2.0", id: 3, method: "resources/list" })).json();
  assert.equal(unknown.error.code, -32601);
  assert.equal((await POST(new Request("http://localhost/api/mcp", { method: "POST", body: "{" }))).status, 400);
  assert.equal(GET().status, 405);
});
