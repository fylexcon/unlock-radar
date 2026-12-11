export const LIMITS = {
  messageMin: 3,
  messageMax: 2000,
  emailMax: 254,
  bodyMax: 8192,
} as const;

export const DEFAULT_FROM = "Unlock Radar <onboarding@resend.dev>";
const RESEND_API = "https://api.resend.com";

export type MailEnv = {
  RESEND_API_KEY?: string;
  FEEDBACK_TO_EMAIL?: string;
  FEEDBACK_FROM_EMAIL?: string;
  RESEND_AUDIENCE_ID?: string;
  [key: string]: string | undefined;
};
type ApiResult = { status: number; body: { ok: boolean; state: string; message: string }; retryAfter?: number };
type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
type RequestParts = {
  request: Request;
  reserve: () => Promise<number>;
  env?: MailEnv;
  fetchImpl?: FetchLike;
};

const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const AUDIENCE = /^[A-Za-z0-9-]{8,64}$/;
const PAGE = /^\/[A-Za-z0-9/_?=&.-]{0,200}$/;
const JSON_MEDIA_TYPE = /^application\/json(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*(?:utf-8|"utf-8"))?$/i;
const PENDING_SIGNUP = "Your signup is pending. No confirmation email was sent.";

export function isEmail(value: string): boolean {
  return value.length <= LIMITS.emailMax && EMAIL.test(value);
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function feedbackConfig(env: MailEnv = process.env) {
  const apiKey = clean(env.RESEND_API_KEY);
  const to = clean(env.FEEDBACK_TO_EMAIL);
  if (!apiKey || !to || !isEmail(to)) return undefined;
  return { apiKey, to, from: clean(env.FEEDBACK_FROM_EMAIL) ?? DEFAULT_FROM };
}

export function subscribeConfig(env: MailEnv = process.env) {
  const apiKey = clean(env.RESEND_API_KEY);
  const audienceId = clean(env.RESEND_AUDIENCE_ID);
  if (!apiKey || !audienceId || !AUDIENCE.test(audienceId)) return undefined;
  return { apiKey, audienceId };
}

export const feedbackEnabled = (env: MailEnv = process.env) => feedbackConfig(env) !== undefined;
export const subscribeEnabled = (env: MailEnv = process.env) => subscribeConfig(env) !== undefined;

const reply = (status: number, ok: boolean, state: string, message: string): ApiResult =>
  ({ status, body: { ok, state, message } });

export function formResponse(result: ApiResult) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (result.retryAfter !== undefined) headers.set("Retry-After", String(result.retryAfter));
  return Response.json(result.body, { status: result.status, headers });
}

function sameOrigin(request: Request, env: MailEnv): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  // Next can use its internal listener address in request.url. Host keeps the domain the visitor opened.
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (!/^[a-z0-9.:[\]-]+$/i.test(host)) return false;
  const forwarded = env.VERCEL === "1" ? request.headers.get("x-forwarded-proto") : null;
  const protocol = forwarded === "https" || forwarded === "http" ? `${forwarded}:` : url.protocol;
  if (protocol !== "http:" && protocol !== "https:") return false;
  try {
    return origin === new URL(`${protocol}//${host}`).origin;
  } catch {
    return false;
  }
}

/** Shared request checks. Returns parsed JSON, or an early reply. */
async function readJson(request: Request, env: MailEnv): Promise<{ data: Record<string, unknown> } | { early: ApiResult }> {
  const reject = (status: number, message: string) => {
    void request.body?.cancel().catch(() => {});
    return { early: reply(status, false, "invalid", message) };
  };
  if (!sameOrigin(request, env)) return reject(403, "Open the form on Unlock Radar and try again.");
  if (!JSON_MEDIA_TYPE.test(request.headers.get("content-type") ?? "")) {
    return reject(415, "Send the form as JSON.");
  }
  if (Number(request.headers.get("content-length")) > LIMITS.bodyMax) return reject(413, "The message is too long.");

  const reader = request.body?.getReader();
  if (!reader) return { early: reply(400, false, "invalid", "Send a JSON object.") };
  let json: unknown;
  try {
    const buffer = new Uint8Array(LIMITS.bodyMax);
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes + value.byteLength > LIMITS.bodyMax) {
        void reader.cancel().catch(() => {});
        return { early: reply(413, false, "invalid", "The message is too long.") };
      }
      buffer.set(value, bytes);
      bytes += value.byteLength;
    }
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes)));
  } catch {
    return { early: reply(400, false, "invalid", "Send a JSON object.") };
  } finally {
    reader.releaseLock();
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return { early: reply(400, false, "invalid", "Send a JSON object.") };
  }
  return { data: json as Record<string, unknown> };
}

const isHoneypot = (data: Record<string, unknown>) => typeof data.website === "string" && data.website.trim() !== "";

const limited = (retryAfter: number, message: string): ApiResult =>
  ({ ...reply(429, false, "rate_limited", message), retryAfter });

async function checkLimit(reserve: RequestParts["reserve"], message: string, unavailable: string): Promise<ApiResult | undefined> {
  try {
    const retryAfter = await reserve();
    if (!Number.isSafeInteger(retryAfter) || retryAfter < 0) {
      return reply(503, false, "unavailable", unavailable);
    }
    if (retryAfter > 0) return limited(retryAfter, message);
  } catch {
    return reply(503, false, "unavailable", unavailable);
  }
}

function upstreamRetryAfter(value: string | null): number {
  const seconds = value && /^\d{1,5}$/.test(value) ? Number(value) : 0;
  return seconds > 0 && seconds <= 86400 ? seconds : 60;
}

async function callResend(fetchImpl: FetchLike, apiKey: string, path: string, payload: unknown) {
  try {
    const response = await fetchImpl(RESEND_API + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "User-Agent": "unlock-radar" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    void response.body?.cancel().catch(() => {});
    return {
      ok: response.ok,
      status: response.status,
      retryAfter: upstreamRetryAfter(response.headers.get("retry-after")),
    };
  } catch {
    return { ok: false, status: 0, retryAfter: 60 };
  }
}

type Feedback = { rating: number; message: string; email?: string; page?: string };

export function parseFeedback(data: Record<string, unknown>): { value?: Feedback; error?: string } {
  const rating = data.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: "Choose a rating from 1 to 5." };
  }
  if (typeof data.message !== "string") return { error: "Write a short message." };
  const message = data.message.replace(/\r\n/g, "\n").trim();
  if (message.length < LIMITS.messageMin) return { error: "Write a short message." };
  if (message.length > LIMITS.messageMax) return { error: `Keep the message under ${LIMITS.messageMax} characters.` };
  let email: string | undefined;
  if (data.email !== undefined && data.email !== "") {
    if (typeof data.email !== "string" || !isEmail(data.email.trim())) return { error: "Enter a valid email, or leave it empty." };
    email = data.email.trim();
  }
  let page: string | undefined;
  if (data.page !== undefined) {
    if (typeof data.page !== "string" || !PAGE.test(data.page)) return { error: "Invalid page." };
    page = data.page;
  }
  return { value: { rating, message, email, page } };
}

export function feedbackEmail(feedback: Feedback, config: { to: string; from: string }) {
  const stars = "★".repeat(feedback.rating) + "☆".repeat(5 - feedback.rating);
  const firstLine = feedback.message.split("\n")[0].replace(/[\r\n]/g, " ").slice(0, 60);
  return {
    from: config.from,
    to: [config.to],
    subject: `Unlock Radar feedback ${stars}: ${firstLine}`,
    // Plain text only, so user input is never rendered as HTML.
    text: [
      `Rating: ${feedback.rating}/5`,
      feedback.page ? `Page: ${feedback.page}` : undefined,
      feedback.email ? `Reply to: ${feedback.email}` : "Reply to: (not provided)",
      "",
      feedback.message,
    ].filter((line) => line !== undefined).join("\n"),
    ...(feedback.email ? { reply_to: feedback.email } : {}),
  };
}

export async function handleFeedback(parts: RequestParts): Promise<ApiResult> {
  const env = parts.env ?? process.env;
  const parsedRequest = await readJson(parts.request, env);
  if ("early" in parsedRequest) return parsedRequest.early;
  if (isHoneypot(parsedRequest.data)) return reply(200, true, "sent", "Thanks.");

  const config = feedbackConfig(env);
  if (!config) return reply(503, false, "unavailable", "Feedback opens soon.");
  const parsed = parseFeedback(parsedRequest.data);
  if (!parsed.value) return reply(400, false, "invalid", parsed.error ?? "Invalid feedback.");
  const rateMessage = "Too many messages. Wait before trying again.";
  const limit = await checkLimit(parts.reserve, rateMessage, "Feedback is temporarily unavailable. Try again later.");
  if (limit) return limit;
  const sent = await callResend(parts.fetchImpl ?? fetch, config.apiKey, "/emails", feedbackEmail(parsed.value, config));
  if (sent.status === 429) return limited(sent.retryAfter, rateMessage);
  return sent.ok
    ? reply(201, true, "sent", "Thanks for the feedback.")
    : reply(502, false, "error", "Feedback could not be delivered. Try again later.");
}

export async function handleSubscribe(parts: RequestParts): Promise<ApiResult> {
  const env = parts.env ?? process.env;
  const parsedRequest = await readJson(parts.request, env);
  if ("early" in parsedRequest) return parsedRequest.early;
  const { data } = parsedRequest;
  if (isHoneypot(data)) return reply(200, true, "pending", PENDING_SIGNUP);

  const config = subscribeConfig(env);
  if (!config) return reply(503, false, "unavailable", "Alerts open soon.");
  const email = typeof data.email === "string" ? data.email.trim() : "";
  if (!isEmail(email)) return reply(400, false, "invalid", "Enter a valid email address.");
  if (data.consent !== true) return reply(400, false, "invalid", "Tick the box to agree to receive emails.");
  const rateMessage = "Too many requests. Wait before trying again.";
  const limit = await checkLimit(parts.reserve, rateMessage, "Signup is temporarily unavailable. Try again later.");
  if (limit) return limit;
  const added = await callResend(parts.fetchImpl ?? fetch, config.apiKey,
    `/audiences/${encodeURIComponent(config.audienceId)}/contacts`, { email, unsubscribed: true });
  if (added.status === 429) return limited(added.retryAfter, rateMessage);
  return added.ok
    ? reply(201, true, "pending", PENDING_SIGNUP)
    : reply(502, false, "error", "Signup could not be saved. Try again later.");
}
