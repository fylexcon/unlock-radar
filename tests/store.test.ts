import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveFeedRequest, storedFeed } from "../lib/store";
import type { Feed } from "../lib/types";

const RAW_FEED_URL = "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/feed.json";

test("resolveFeedRequest uses GitHub Contents API with Bearer auth when token is present", () => {
  const req = resolveFeedRequest(RAW_FEED_URL, "  test-pat-123  ");
  assert.equal(
    req.url,
    "https://api.github.com/repos/fylexcon/longtail-agents/contents/feed.json?ref=radar-feed",
  );
  assert.deepEqual(req.headers, {
    Authorization: "Bearer test-pat-123",
    Accept: "application/vnd.github.raw+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "unlock-radar",
  });
});

test("resolveFeedRequest uses public raw URL without auth header when token is absent", () => {
  const req = resolveFeedRequest(RAW_FEED_URL);
  assert.equal(req.url, RAW_FEED_URL);
  assert.equal(req.headers, undefined);
});

test("storedFeed works with private token and without token while restoring env", async () => {
  const saved = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    RADAR_FEED_URL: process.env.RADAR_FEED_URL,
    RADAR_FEED_AUTH_TOKEN: process.env.RADAR_FEED_AUTH_TOKEN,
  };

  const sampleFeed: Feed = {
    mode: "live",
    checkedAt: "2026-12-10T09:00:00.000Z",
    events: [],
  };

  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.RADAR_FEED_URL = RAW_FEED_URL;
    process.env.RADAR_FEED_AUTH_TOKEN = "test-pat";

    const calls: { url: string; headers?: Record<string, string> }[] = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        headers: init?.headers as Record<string, string> | undefined,
      });
      return Response.json(sampleFeed);
    }) as typeof fetch;

    const privateResult = await storedFeed(mockFetch);
    assert.equal(privateResult?.checkedAt, sampleFeed.checkedAt);
    assert.equal(
      calls[0]?.url,
      "https://api.github.com/repos/fylexcon/longtail-agents/contents/feed.json?ref=radar-feed",
    );
    assert.equal(calls[0]?.headers?.Authorization, "Bearer test-pat");
    assert.equal(calls[0]?.headers?.Accept, "application/vnd.github.raw+json");

    delete process.env.RADAR_FEED_AUTH_TOKEN;
    const publicResult = await storedFeed(mockFetch);
    assert.equal(publicResult?.checkedAt, sampleFeed.checkedAt);
    assert.equal(calls[1]?.url, RAW_FEED_URL);
    assert.equal(calls[1]?.headers, undefined);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
