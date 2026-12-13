import { getLive } from "../../../lib/feed";
import { handleMcpMessage } from "../../../lib/agent-api";
import type { Feed } from "../../../lib/types";

// Model Context Protocol endpoint (streamable HTTP, stateless, JSON replies).
// Read-only: other AI agents can list upcoming unlocks with the agent's
// verdicts, read a full decision trace and check warning outcomes.
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
};
const MAX_BODY_BYTES = 64_000;
const MAX_BATCH = 20;

export function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export function GET() {
  // No server-initiated stream: this server only answers requests.
  return new Response("Unlock Radar MCP endpoint. Send JSON-RPC 2.0 messages with POST.", {
    status: 405,
    headers: { ...headers, Allow: "POST, OPTIONS", "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413, headers });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers });
  }
  let feed: Promise<Feed> | undefined;
  const loadFeed = () => (feed ??= getLive());
  const now = new Date().toISOString();
  const messages = Array.isArray(body) ? body.slice(0, MAX_BATCH) : [body];
  const replies = [];
  for (const message of messages) {
    try {
      const reply = await handleMcpMessage(message as Parameters<typeof handleMcpMessage>[0], loadFeed, now);
      if (reply) replies.push(reply);
    } catch {
      const id = (message as { id?: string | number })?.id ?? null;
      replies.push({ jsonrpc: "2.0", id, error: { code: -32603, message: "Internal error" } });
    }
  }
  if (!replies.length) return new Response(null, { status: 202, headers });
  return Response.json(Array.isArray(body) ? replies : replies[0], { headers });
}
