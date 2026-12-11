import { feedbackEnabled, formResponse, handleFeedback } from "../../../lib/feedback";
import { reserveFormSubmission } from "../../../lib/form-rate-limit";
import { clientAddress } from "../request-key";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET() {
  return Response.json({ enabled: feedbackEnabled() }, { headers });
}

export async function POST(request: Request) {
  return formResponse(await handleFeedback({
    request,
    reserve: () => reserveFormSubmission("feedback", clientAddress(request)),
  }));
}
