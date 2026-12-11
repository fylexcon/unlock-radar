import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FROM, feedbackEnabled, formResponse, handleFeedback, handleSubscribe, subscribeEnabled,
} from "../lib/feedback";

const feedbackEnv = { RESEND_API_KEY: "re_test", FEEDBACK_TO_EMAIL: "team@example.com" };
const subscribeEnv = { RESEND_API_KEY: "re_test", RESEND_AUDIENCE_ID: "aud-1234-5678" };
const json = "application/json";
const host = "https://radar.example";

function mockResend(status = 200, headers?: HeadersInit) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{"id":"x"}', { status, headers });
  };
  return { calls, fetchImpl };
}

function post(body: BodyInit, headers: HeadersInit = { Origin: host, "Content-Type": json }, url = host) {
  const init: RequestInit & { duplex: "half" } = { method: "POST", body, headers, duplex: "half" };
  return new Request(url, init);
}

function call(handler: typeof handleFeedback, env: Record<string, string | undefined>, body: unknown,
  extra: Partial<Parameters<typeof handleFeedback>[0]> = {}) {
  const mock = mockResend();
  const run = handler({
    request: post(typeof body === "string" ? body : JSON.stringify(body)),
    reserve: async () => 0, env, fetchImpl: mock.fetchImpl, ...extra,
  });
  return { calls: mock.calls, run };
}

test("feedback: missing env returns a friendly unavailable state without calling Resend", async () => {
  for (const env of [{}, { RESEND_API_KEY: "re_test" }, { FEEDBACK_TO_EMAIL: "team@example.com" }, { RESEND_API_KEY: "re", FEEDBACK_TO_EMAIL: "not-an-email" }]) {
    const { calls, run } = call(handleFeedback, env, { rating: 5, message: "Great" });
    const result = await run;
    assert.equal(result.status, 503);
    assert.equal(result.body.state, "unavailable");
    assert.equal(calls.length, 0);
    assert.equal(feedbackEnabled(env), false);
  }
  assert.equal(feedbackEnabled(feedbackEnv), true);
});

test("feedback: validation rejects bad ratings, messages, emails and pages", async () => {
  for (const body of [
    { rating: 0, message: "hello" }, { rating: 6, message: "hello" }, { rating: 2.5, message: "hello" },
    { rating: "5", message: "hello" }, { rating: 4, message: "  " }, { rating: 4 },
    { rating: 4, message: "x".repeat(2001) }, { rating: 4, message: "hello", email: "nope" },
    { rating: 4, message: "hello", email: "a@b.com\nBcc: x@y.com" },
    { rating: 4, message: "hello", page: "https://evil.example" }, [], "not json",
  ]) {
    const { calls, run } = call(handleFeedback, feedbackEnv, body);
    const result = await run;
    assert.ok([400, 413].includes(result.status), JSON.stringify(body).slice(0, 60));
    assert.equal(calls.length, 0);
  }
});

test("feedback: honeypot looks successful but never calls Resend", async () => {
  const { calls, run } = call(handleFeedback, feedbackEnv, { rating: 5, message: "Buy now", website: "http://spam.example" });
  const result = await run;
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 0);
});

test("feedback: valid message sends one plain-text email with the default sender", async () => {
  const { calls, run } = call(handleFeedback, feedbackEnv, { rating: 4, message: "Nice <b>radar</b>", email: "me@example.org", page: "/app?mode=live" });
  const result = await run;
  assert.equal(result.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer re_test");
  const payload = JSON.parse(String(calls[0].init.body));
  assert.equal(payload.from, DEFAULT_FROM);
  assert.deepEqual(payload.to, ["team@example.com"]);
  assert.equal(payload.reply_to, "me@example.org");
  assert.equal(payload.html, undefined, "no HTML body");
  assert.match(payload.subject, /★★★★☆/);
  assert.ok(!payload.text.includes("1.2.3.4"), "no client address in the email");

  const custom = call(handleFeedback, { ...feedbackEnv, FEEDBACK_FROM_EMAIL: "Radar <radar@example.com>" }, { rating: 3, message: "ok then" });
  await custom.run;
  assert.equal(JSON.parse(String(custom.calls[0].init.body)).from, "Radar <radar@example.com>");
  assert.equal(JSON.parse(String(custom.calls[0].init.body)).reply_to, undefined);
});

test("subscribe: missing env returns unavailable without calling Resend", async () => {
  for (const env of [{}, { RESEND_API_KEY: "re_test" }, { RESEND_AUDIENCE_ID: "aud-1234-5678" }, { RESEND_API_KEY: "re", RESEND_AUDIENCE_ID: "../x" }]) {
    const { calls, run } = call(handleSubscribe, env, { email: "me@example.org", consent: true });
    assert.equal((await run).status, 503);
    assert.equal(calls.length, 0);
    assert.equal(subscribeEnabled(env), false);
  }
  assert.equal(subscribeEnabled(subscribeEnv), true);
});

test("subscribe: requires a valid email and explicit consent", async () => {
  for (const body of [{ email: "nope", consent: true }, { email: "me@example.org" }, { email: "me@example.org", consent: "yes" }, { consent: true }]) {
    const { calls, run } = call(handleSubscribe, subscribeEnv, body);
    assert.equal((await run).status, 400, JSON.stringify(body));
    assert.equal(calls.length, 0);
  }
  const trap = call(handleSubscribe, subscribeEnv, { email: "bot@example.org", consent: true, website: "x" });
  assert.equal((await trap.run).status, 200);
  assert.equal(trap.calls.length, 0);
});

test("subscribe: valid signup adds a pending contact without sending email", async () => {
  const { calls, run } = call(handleSubscribe, subscribeEnv, { email: " me@example.org ", consent: true });
  const result = await run;
  assert.equal(result.status, 201);
  assert.equal(result.body.state, "pending");
  assert.match(result.body.message, /No confirmation email was sent/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/audiences/aud-1234-5678/contacts");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { email: "me@example.org", unsubscribed: true });
});

test("subscribe: a provider conflict does not report a saved contact", async () => {
  const conflict = mockResend(409);
  const { run } = call(handleSubscribe, subscribeEnv, { email: "me@example.org", consent: true },
    { fetchImpl: conflict.fetchImpl });
  assert.equal((await run).status, 502);
  assert.equal(conflict.calls.length, 1);
  assert.equal(conflict.calls[0].init.method, "POST");
});

test("upstream failures and rate limits return clear states and Retry-After", async () => {
  const failing = mockResend(500);
  const feedback = { rating: 3, message: "hello" };
  const signup = { email: "a@b.co", consent: true };
  assert.equal((await call(handleFeedback, feedbackEnv, feedback, { fetchImpl: failing.fetchImpl }).run).status, 502);
  assert.equal((await call(handleSubscribe, subscribeEnv, signup, { fetchImpl: failing.fetchImpl }).run).status, 502);
  const reserved = call(handleSubscribe, subscribeEnv, signup, { reserve: async () => 42 });
  const limited = await reserved.run;
  assert.equal(limited.body.state, "rate_limited");
  assert.equal(formResponse(limited).headers.get("retry-after"), "42");
  assert.equal(reserved.calls.length, 0);

  const throttled = mockResend(429, { "Retry-After": "75" });
  const response = formResponse(await call(handleFeedback, feedbackEnv, feedback,
    { fetchImpl: throttled.fetchImpl }).run);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "75");
});

test("a limiter outage fails closed before any contact or email request", async () => {
  const reserve = async () => { throw new Error("unavailable"); };
  const feedback = call(handleFeedback, feedbackEnv, { rating: 3, message: "hello" }, { reserve });
  const signup = call(handleSubscribe, subscribeEnv, { email: "a@b.co", consent: true }, { reserve });
  assert.equal((await feedback.run).status, 503);
  assert.equal((await signup.run).status, 503);
  assert.equal(feedback.calls.length + signup.calls.length, 0);
});

test("origin and media type checks precede any reservation or mail call", async () => {
  const body = JSON.stringify({ website: "trap" });
  let reservations = 0;
  const reserve = async () => { reservations++; return 0; };
  for (const [headers, status] of [
    [{ "Content-Type": json }, 403],
    [{ Origin: "https://elsewhere.example", "Content-Type": json }, 403],
    [{ Origin: "http://radar.example", "Content-Type": json }, 403],
    [{ Origin: host, "Content-Type": "application/jsonp" }, 415],
    [{ Origin: host, "Content-Type": "text/plain" }, 415],
    [{ Origin: host, "Content-Type": "application/json; charset=UTF-8" }, 200],
  ] as const) {
    const result = call(handleFeedback, feedbackEnv, body, { request: post(body, headers), reserve });
    assert.equal((await result.run).status, status);
    assert.equal(result.calls.length, 0);
  }
  assert.equal(reservations, 0);
});

test("Vercel requests resolve the browser origin using the ingress scheme and host", async () => {
  const body = JSON.stringify({ website: "trap" });
  const request = post(body, {
    Origin: host, "Content-Type": json, Host: "radar.example", "X-Forwarded-Proto": "https",
  }, "http://localhost:3000");
  assert.equal((await call(handleFeedback, { ...feedbackEnv, VERCEL: "1" }, body, { request }).run).status, 200);
});

test("streaming byte limit accepts exactly 8 KiB and cancels at the first oversized chunk", async () => {
  const base = '{"website":"trap","padding":"';
  const atLimit = new TextEncoder().encode(base + "€".repeat(2000) +
    "x".repeat(8192 - base.length - 6000 - 2) + '"}');
  assert.equal(atLimit.length, 8192);
  let canceled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(atLimit.subarray(0, 31)); // split a multibyte character between chunks
      controller.enqueue(atLimit.subarray(31));
      controller.enqueue(new Uint8Array([32]));
    },
    cancel() { canceled = true; },
  });
  const exact = call(handleFeedback, feedbackEnv, null, { request: post(atLimit) });
  const oversized = call(handleSubscribe, subscribeEnv, null, { request: post(stream) });
  assert.equal((await exact.run).status, 200);
  assert.equal((await oversized.run).status, 413);
  assert.equal(canceled, true);
  assert.equal(exact.calls.length + oversized.calls.length, 0);
});
