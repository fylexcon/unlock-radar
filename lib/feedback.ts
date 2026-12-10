import { createHash } from "node:crypto";

export const LIMITS = {
  messageMin: 3,
  messageMax: 2000,
  emailMax: 254,
  bodyMax: 6000,
  windowMs: 10 * 60 * 1000,
  perWindow: 5,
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
export type ApiResult = { status: number; body: { ok: boolean; state: string; message: string } };
type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
type RequestParts = {
  rawBody: string;
  contentType: string | null;
  clientKey: string;
  allow: (clientKey: string) => boolean;
  env?: MailEnv;
  fetchImpl?: FetchLike;
};

const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const AUDIENCE = /^[A-Za-z0-9-]{8,64}$/;
const PAGE = /^\/[A-Za-z0-9/_?=&.-]{0,200}$/;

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

/** In-memory, per-instance limiter. Keys are salted hashes; raw addresses are never kept. */
export function createRateLimiter(limit: number = LIMITS.perWindow, windowMs: number = LIMITS.windowMs) {
  const hits = new Map<string, number[]>();
  const salt = Math.random().toString(36).slice(2);
  return function allow(clientKey: string, now = Date.now()): boolean {
    const key = createHash("sha256").update(salt + clientKey).digest("hex").slice(0, 32);
    const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
    if (hits.size > 5000) hits.clear();
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

const reply = (status: number, ok: boolean, state: string, message: string): ApiResult =>
  ({ status, body: { ok, state, message } });

/** Shared request checks. Returns parsed JSON, or an early reply. */
function readJson(parts: RequestParts): { data?: Record<string, unknown>; early?: ApiResult } {
  if (!parts.contentType?.toLowerCase().startsWith("application/json")) {
    return { early: reply(415, false, "invalid", "Send the form as JSON.") };
  }
  if (parts.rawBody.length > LIMITS.bodyMax) return { early: reply(413, false, "invalid", "The message is too long.") };
  let json: unknown;
  try {
    json = JSON.parse(parts.rawBody);
  } catch {
    return { early: reply(400, false, "invalid", "Send a JSON object.") };
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return { early: reply(400, false, "invalid", "Send a JSON object.") };
  }
  const data = json as Record<string, unknown>;
  // Honeypot: answer like a success so bots learn nothing, but never call Resend.
  if (typeof data.website === "string" && data.website.trim() !== "") {
    return { early: reply(200, true, "sent", "Thanks.") };
  }
  return { data };
}

async function callResend(fetchImpl: FetchLike, apiKey: string, path: string, payload: unknown): Promise<boolean> {
  try {
    const response = await fetchImpl(RESEND_API + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "User-Agent": "unlock-radar" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    return response.ok;
  } catch {
    return false;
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
  const config = feedbackConfig(parts.env ?? process.env);
  if (!config) return reply(503, false, "unavailable", "Feedback opens soon.");
  const { data, early } = readJson(parts);
  if (early) return early;
  const parsed = parseFeedback(data!);
  if (!parsed.value) return reply(400, false, "invalid", parsed.error ?? "Invalid feedback.");
  if (!parts.allow(parts.clientKey)) return reply(429, false, "rate_limited", "Too many messages. Try again in a few minutes.");
  const sent = await callResend(parts.fetchImpl ?? fetch, config.apiKey, "/emails", feedbackEmail(parsed.value, config));
  return sent
    ? reply(201, true, "sent", "Thanks for the feedback.")
    : reply(502, false, "error", "Feedback could not be delivered. Try again later.");
}

export async function handleSubscribe(parts: RequestParts): Promise<ApiResult> {
  const config = subscribeConfig(parts.env ?? process.env);
  if (!config) return reply(503, false, "unavailable", "Alerts open soon.");
  const { data, early } = readJson(parts);
  if (early) return early;
  const email = typeof data!.email === "string" ? data!.email.trim() : "";
  if (!isEmail(email)) return reply(400, false, "invalid", "Enter a valid email address.");
  if (data!.consent !== true) return reply(400, false, "invalid", "Tick the box to agree to receive emails.");
  if (!parts.allow(parts.clientKey)) return reply(429, false, "rate_limited", "Too many requests. Try again in a few minutes.");
  const added = await callResend(parts.fetchImpl ?? fetch, config.apiKey,
    `/audiences/${encodeURIComponent(config.audienceId)}/contacts`, { email, unsubscribed: false });
  return added
    ? reply(201, true, "subscribed", "You're on the list. Every email has an unsubscribe link.")
    : reply(502, false, "error", "Signup could not be saved. Try again later.");
}
