// Read-only tools that let another AI agent ask Unlock Radar what it decided
// and why. They are served over the Model Context Protocol (JSON-RPC over
// HTTP) at /api/mcp. Every answer is built from the same feed and reasoning
// the website shows; nothing is computed here that the page doesn't show.
import { buildLedger } from "./ledger";
import { groupSimultaneousCliffs } from "./ranking";
import { groupInput, reasonAbout, type AgentReasoning } from "./reasoning";
import type { Feed } from "./types";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const ATTRIBUTION = "Market data powered by CoinGecko API (coingecko.com/en/api). Schedules and receipts read from Solana mainnet.";
const DAY_MS = 86_400_000;

export type ToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  annotations: { readOnlyHint: true; openWorldHint: false };
};

const readOnly = { readOnlyHint: true, openWorldHint: false } as const;

export const TOOLS: ToolDefinition[] = [
  {
    name: "list_upcoming_unlocks",
    title: "Upcoming Solana token unlocks with the agent's verdict",
    description:
      "Verified Streamflow cliff unlocks on Solana in the next days, largest first. Each one carries the agent's verdict (alert, hold or skip), its confidence, a one-sentence reason and the market change that would flip it.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 7, description: "Look-ahead window in days (default 7)." },
        verdict: { type: "string", enum: ["alert", "hold", "skip"], description: "Only return this verdict." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Maximum results (default 20)." },
      },
      additionalProperties: false,
    },
    annotations: readOnly,
  },
  {
    name: "explain_unlock",
    title: "Full decision trace for one token",
    description:
      "Every check the agent ran for a token's upcoming cliffs: schedule state, release size, ratio to DEX reserves and to 24h volume, pool depth, plus confidence, recipient history and next step. Look up by symbol or mint address.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Token symbol, case-insensitive, e.g. STREAM." },
        mint: { type: "string", description: "SPL token mint address." },
      },
      additionalProperties: false,
    },
    annotations: readOnly,
  },
  {
    name: "get_warning_outcomes",
    title: "What happened after each warning",
    description:
      "The outcomes ledger: for every warning the agent issued, whether the cliff has passed, whether the tokens were claimed, and whether the first outgoing transaction relocked or transferred them.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: readOnly,
  },
  {
    name: "get_latest_run",
    title: "The agent's latest hourly run",
    description: "When the agent last ran, whether it was healthy, how many candidates it scanned and filtered, and what it warned about.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: readOnly,
  },
];

export class ToolInputError extends Error {}

function compact(r: AgentReasoning) {
  return {
    symbol: r.symbol,
    mint: r.mint,
    scheduledAt: r.scheduledAt,
    estimatedUsd: Math.round(r.usd * 100) / 100,
    verdict: r.verdict,
    confidence: r.confidence,
    reason: r.reason,
    wouldChangeIf: r.boundary,
    trend: r.trend,
  };
}

function decisions(feed: Feed, nowIso: string) {
  const now = Date.parse(nowIso);
  return groupSimultaneousCliffs(feed.events, nowIso)
    .filter(group => Date.parse(group.scheduledAt) > now && group.primary.scheduleState === "verified")
    .map(group => ({ group, reasoning: reasonAbout(groupInput(group), feed.events, nowIso, feed.runHistory) }));
}

const asInt = (value: unknown, name: string, min: number, max: number, fallback: number) => {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
};

export function callTool(name: string, args: Record<string, unknown> | undefined, feed: Feed, nowIso: string) {
  const input = args ?? {};
  const base = { asOf: feed.checkedAt, mode: feed.mode, attribution: ATTRIBUTION };
  switch (name) {
    case "list_upcoming_unlocks": {
      const days = asInt(input.days, "days", 1, 7, 7);
      const limit = asInt(input.limit, "limit", 1, 50, 20);
      const verdict = input.verdict;
      if (verdict !== undefined && verdict !== "alert" && verdict !== "hold" && verdict !== "skip") {
        throw new ToolInputError("verdict must be alert, hold or skip.");
      }
      const horizon = Date.parse(nowIso) + days * DAY_MS;
      const rows = decisions(feed, nowIso)
        .filter(({ group }) => Date.parse(group.scheduledAt) <= horizon)
        .map(({ reasoning }) => reasoning)
        .filter(r => !verdict || r.verdict === verdict)
        .sort((a, b) => b.usd - a.usd);
      return { ...base, total: rows.length, unlocks: rows.slice(0, limit).map(compact) };
    }
    case "explain_unlock": {
      const symbol = typeof input.symbol === "string" ? input.symbol.trim().toLowerCase() : "";
      const mint = typeof input.mint === "string" ? input.mint.trim() : "";
      if (!symbol && !mint) throw new ToolInputError("Give a symbol or a mint.");
      const matches = decisions(feed, nowIso)
        .filter(({ group }) => (mint ? group.mint === mint : group.symbol.toLowerCase() === symbol))
        .map(({ reasoning }) => ({ ...compact(reasoning), checks: reasoning.checks, confidenceWhy: reasoning.confidenceWhy, recipientHistory: reasoning.history, nextStep: reasoning.next }));
      return { ...base, found: matches.length, cliffs: matches };
    }
    case "get_warning_outcomes": {
      const ledger = buildLedger(feed);
      return {
        ...base,
        summary: ledger.summary,
        nextCliff: ledger.nextCliff ?? null,
        warnings: ledger.entries.map(entry => ({
          symbol: entry.symbol,
          mint: entry.mint,
          scheduledAt: entry.scheduledAt,
          warnedAt: entry.warnedAt,
          cliffPassed: entry.cliffPassed,
          outcome: entry.status,
          escrows: entry.memberCounts,
        })),
      };
    }
    case "get_latest_run": {
      return {
        ...base,
        run: feed.run ?? null,
        recentRuns: (feed.runHistory ?? []).slice(0, 6).map(entry => ({
          at: entry.at,
          status: entry.status,
          newUpdates: entry.newUpdates,
          warned: entry.decisions?.warnedSymbols ?? [],
        })),
      };
    }
    default:
      return undefined;
  }
}

type JsonRpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const error = (id: JsonRpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Handles one JSON-RPC message. Returns undefined for notifications, which get no reply. */
export async function handleMcpMessage(message: JsonRpcRequest, loadFeed: () => Promise<Feed>, nowIso: string) {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return error(message?.id, -32600, "Invalid request");
  }
  const { id, method, params } = message;
  if (id === undefined) return undefined; // notification, e.g. notifications/initialized
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize": {
      const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : MCP_PROTOCOL_VERSION;
      return ok({
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "unlock-radar", title: "Unlock Radar", version: "0.1.0" },
        instructions:
          "Unlock Radar watches Streamflow token unlocks on Solana every hour and decides whether each upcoming release is large against DEX liquidity. All tools are read-only. Ratios describe the scale of a release, not a price forecast.",
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const name = typeof params?.name === "string" ? params.name : "";
      if (!TOOLS.some(tool => tool.name === name)) return error(id, -32602, `Unknown tool: ${name || "(none)"}`);
      try {
        const result = callTool(name, params?.arguments as Record<string, unknown> | undefined, await loadFeed(), nowIso);
        return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
      } catch (caught) {
        if (caught instanceof ToolInputError) {
          return ok({ content: [{ type: "text", text: caught.message }], isError: true });
        }
        throw caught;
      }
    }
    default:
      return error(id, -32601, `Method not found: ${method}`);
  }
}
