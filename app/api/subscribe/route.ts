import { createRateLimiter, handleSubscribe, subscribeEnabled } from "../../../lib/feedback";
import { clientKey } from "../request-key";

export const dynamic = "force-dynamic";
const allow = createRateLimiter();
const headers = { "Cache-Control": "no-store" };

export async function GET() {
  return Response.json({ enabled: subscribeEnabled() }, { headers });
}

export async function POST(request: Request) {
  const result = await handleSubscribe({
    rawBody: await request.text(), contentType: request.headers.get("content-type"),
    clientKey: clientKey(request), allow,
  });
  return Response.json(result.body, { status: result.status, headers });
}
