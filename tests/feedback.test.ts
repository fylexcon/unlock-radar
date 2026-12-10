import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createRateLimiter, DEFAULT_FROM, feedbackEnabled, handleFeedback, handleSubscribe, subscribeEnabled,
} from "../lib/feedback";

const feedbackEnv = { RESEND_API_KEY: "re_test", FEEDBACK_TO_EMAIL: "team@example.com" };
const subscribeEnv = { RESEND_API_KEY: "re_test", RESEND_AUDIENCE_ID: "aud-1234-5678" };
const json = "application/json";

function mockResend(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{"id":"x"}', { status });
  };
  return { calls, fetchImpl };
}

function call(handler: typeof handleFeedback, env: Record<string, string | undefined>, body: unknown, extra: Record<string, unknown> = {}) {
  const mock = mockResend();
  const run = handler({
    rawBody: typeof body === "string" ? body : JSON.stringify(body),
    contentType: json, clientKey: "1.2.3.4", allow: () => true, env, fetchImpl: mock.fetchImpl, ...extra,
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
  assert.equal((await call(handleFeedback, feedbackEnv, { rating: 4, message: "hi there" }, { contentType: "text/plain" }).run).status, 415);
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

test("subscribe: valid signup adds one contact to the audience", async () => {
  const { calls, run } = call(handleSubscribe, subscribeEnv, { email: " me@example.org ", consent: true });
  const result = await run;
  assert.equal(result.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/audiences/aud-1234-5678/contacts");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { email: "me@example.org", unsubscribed: false });
});

test("upstream failures and rate limits return clear states", async () => {
  const failing = mockResend(500);
  const base = { contentType: json, clientKey: "k", allow: () => true, fetchImpl: failing.fetchImpl };
  assert.equal((await handleFeedback({ ...base, rawBody: JSON.stringify({ rating: 3, message: "hello" }), env: feedbackEnv })).status, 502);
  assert.equal((await handleSubscribe({ ...base, rawBody: JSON.stringify({ email: "a@b.co", consent: true }), env: subscribeEnv })).status, 502);

  const limited = await call(handleSubscribe, subscribeEnv, { email: "a@b.co", consent: true }, { allow: () => false }).run;
  assert.equal(limited.status, 429);
  assert.equal(limited.body.state, "rate_limited");

  const allow = createRateLimiter(2, 60_000);
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 1), true);
  assert.equal(allow("a", 2), false);
  assert.equal(allow("b", 2), true);
  assert.equal(allow("a", 60_001), true);
});
