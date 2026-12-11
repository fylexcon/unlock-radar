import assert from "node:assert/strict";
import { test } from "node:test";
import { clientAddress } from "../app/api/request-key";
import { createFormRateLimiter } from "../lib/form-rate-limit";

const kv = { KV_REST_API_URL: "https://test.upstash.io", KV_REST_API_TOKEN: "example-token" };

test("Redis reserves both feedback budgets in one project-scoped command", async () => {
  const requests: { url: string; init: RequestInit; command: unknown[] }[] = [];
  const reserve = createFormRateLimiter({
    env: { ...kv, VERCEL_ENV: "production", VERCEL_PROJECT_ID: "prj-radar" },
    fetchImpl: async (url, init) => {
      requests.push({ url, init, command: JSON.parse(String(init.body)) });
      return Response.json({ result: 55 });
    },
  });
  assert.equal(await reserve("feedback", "192.0.2.10"), 55);
  assert.equal(await reserve("subscribe", "192.0.2.10"), 55);
  assert.equal(requests.length, 2);
  const [feedback, signup] = requests;
  assert.equal(feedback.url, kv.KV_REST_API_URL);
  assert.equal(feedback.init.redirect, "error");
  assert.equal(new Headers(feedback.init.headers).get("Authorization"), "Bearer example-token");
  assert.equal(feedback.command[0], "EVAL");
  assert.equal(feedback.command[2], 2);
  assert.match(String(feedback.command[3]), /^\{unlock-radar:forms:prj-radar:production\}:feedback:[a-f0-9]{64}$/);
  assert.equal(feedback.command[4], "{unlock-radar:forms:prj-radar:production}:feedback:daily");
  assert.deepEqual(feedback.command.slice(6), [5, 600_000, 50, 86_400_000]);
  assert.equal(signup.command[2], 1);
  assert.match(String(signup.command[3]), /^\{unlock-radar:forms:prj-radar:production\}:subscribe:[a-f0-9]{64}$/);
  assert.deepEqual(signup.command.slice(5), [5, 600_000]);
});

test("Upstash aliases work and a configured outage never falls back to memory", async () => {
  const env = {
    UPSTASH_REDIS_REST_URL: "https://test.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "example-token",
  };
  const reserve = createFormRateLimiter({
    env,
    fetchImpl: async (url) => {
      assert.equal(url, env.UPSTASH_REDIS_REST_URL);
      return Response.json({ error: "unavailable" }, { status: 503 });
    },
  });
  await assert.rejects(reserve("feedback", null), /unavailable/);
  const malformed = createFormRateLimiter({ env: kv, fetchImpl: async () => Response.json({ result: "0" }) });
  await assert.rejects(malformed("subscribe", null), /Invalid rate limiter response/);
  for (const badEnv of [{ KV_REST_API_TOKEN: "only-token" }, { ...kv, KV_REST_API_URL: "http://test.upstash.io" },
    { ...kv, KV_REST_API_URL: "https://test.upstash.io/elsewhere" }, { VERCEL_ENV: "production" },
    { VERCEL_ENV: "preview" }, { VERCEL_TARGET_ENV: "preview" }]) {
    const deny = createFormRateLimiter({ env: badEnv, fetchImpl: async () => assert.fail("unexpected Redis request") });
    await assert.rejects(deny("feedback", null), /unavailable/);
  }
});

test("local budgets enforce per-client limits and the feedback cap without blocking signup", async () => {
  let now = 0;
  const reserve = createFormRateLimiter({ env: {}, now: () => now });
  for (let i = 0; i < 5; i++) assert.equal(await reserve("feedback", "192.0.2.1"), 0);
  now = 599_001;
  assert.equal(await reserve("feedback", "192.0.2.1"), 1);
  assert.equal(await reserve("subscribe", "192.0.2.1"), 0);
  now = 600_000;
  assert.equal(await reserve("feedback", "192.0.2.1"), 0);
  for (let i = 2; i < 46; i++) assert.equal(await reserve("feedback", `192.0.2.${i}`), 0);
  assert.equal(await reserve("feedback", "192.0.2.46"), 85_800);
  assert.equal(await reserve("subscribe", "192.0.2.46"), 0);
  now = 86_400_000;
  assert.equal(await reserve("feedback", "192.0.2.46"), 0);
});

test("only Vercel's platform client header is used and IPv6 addresses are normalized", () => {
  const request = new Request("https://radar.example", { headers: {
    "x-forwarded-for": "203.0.113.20", "x-vercel-forwarded-for": "2001:0db8:0000::1",
  } });
  assert.equal(clientAddress(request, {}), null);
  assert.equal(clientAddress(request, { VERCEL: "1" }), "2001:db8::1");
  const noPlatformHeader = new Request("https://radar.example", { headers: { "x-forwarded-for": "203.0.113.20" } });
  assert.equal(clientAddress(noPlatformHeader, { VERCEL: "1" }), null);
});
