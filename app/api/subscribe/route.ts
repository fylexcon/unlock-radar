import { formResponse, handleSubscribe, subscribeEnabled } from "../../../lib/feedback";
import { reserveFormSubmission } from "../../../lib/form-rate-limit";
import { clientAddress } from "../request-key";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET() {
  return Response.json({ enabled: subscribeEnabled() }, { headers });
}

export async function POST(request: Request) {
  return formResponse(await handleSubscribe({
    request,
    reserve: () => reserveFormSubmission("subscribe", clientAddress(request)),
  }));
}
