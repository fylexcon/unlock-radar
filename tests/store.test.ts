import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveFeedRequest, storedFeed } from "../lib/store";
import type { Feed } from "../lib/types";

const RAW_FEED_URL = "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/feed.json";
const CONTENTS_API_URL =
  "https://api.github.com/repos/fylexcon/longtail-agents/contents/feed.json?ref=radar-feed";

async function withFeedEnv(
  env: {
    RADAR_FEED_URL?: string;
    RADAR_FEED_AUTH_TOKEN?: string;
  },
  fn: () => Promise<void>,
) {
  const saved = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    RADAR_FEED_URL: process.env.RADAR_FEED_URL,
    RADAR_FEED_AUTH_TOKEN: process.env.RADAR_FEED_AUTH_TOKEN,
  };

  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (env.RADAR_FEED_URL === undefined) delete process.env.RADAR_FEED_URL;
    else process.env.RADAR_FEED_URL = env.RADAR_FEED_URL;
    if (env.RADAR_FEED_AUTH_TOKEN === undefined) delete process.env.RADAR_FEED_AUTH_TOKEN;
    else process.env.RADAR_FEED_AUTH_TOKEN = env.RADAR_FEED_AUTH_TOKEN;
    await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("resolveFeedRequest uses GitHub Contents API with Bearer auth when token is present", () => {
  const req = resolveFeedRequest(RAW_FEED_URL, "  test-pat-123  ");
  assert.equal(req.url, CONTENTS_API_URL);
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

test("resolveFeedRequest accepts valid api.github.com Contents API URL with and without PAT", () => {
  const withToken = resolveFeedRequest(CONTENTS_API_URL, "pat-secret");
  assert.equal(withToken.url, CONTENTS_API_URL);
  assert.deepEqual(withToken.headers, {
    Authorization: "Bearer pat-secret",
    Accept: "application/vnd.github.raw+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "unlock-radar",
  });

  const withoutToken = resolveFeedRequest(CONTENTS_API_URL);
  assert.equal(withoutToken.url, CONTENTS_API_URL);
  assert.deepEqual(withoutToken.headers, {
    Accept: "application/vnd.github.raw+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "unlock-radar",
  });
});

test("resolveFeedRequest rejects non-HTTPS URLs", () => {
  assert.throws(
    () =>
      resolveFeedRequest(
        "http://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/feed.json",
        "pat-secret",
      ),
    /https/i,
  );
  assert.throws(
    () => resolveFeedRequest("file:///etc/passwd"),
    /https/i,
  );
});

test("resolveFeedRequest rejects disallowed hosts", () => {
  assert.throws(
    () => resolveFeedRequest("https://evil.example/feed.json", "pat-secret"),
    /not allowed/i,
  );
  assert.throws(
    () => resolveFeedRequest("https://github.com/fylexcon/longtail-agents/blob/main/feed.json"),
    /not allowed/i,
  );
});

test("resolveFeedRequest rejects embedded credentials and explicit ports", () => {
  assert.throws(
    () =>
      resolveFeedRequest(
        "https://user:pass@raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/feed.json",
      ),
    /credentials/i,
  );
  assert.throws(
    () =>
      resolveFeedRequest(
        "https://user@api.github.com/repos/fylexcon/longtail-agents/contents/feed.json",
      ),
    /credentials/i,
  );
  assert.throws(
    () =>
      resolveFeedRequest(
        "https://raw.githubusercontent.com:8443/fylexcon/longtail-agents/radar-feed/feed.json",
      ),
    /port/i,
  );
  assert.throws(
    () =>
      resolveFeedRequest(
        "https://api.github.com:8443/repos/fylexcon/longtail-agents/contents/feed.json",
      ),
    /port/i,
  );
});

test("resolveFeedRequest rejects non-Contents api.github.com endpoints", () => {
  assert.throws(
    () => resolveFeedRequest("https://api.github.com/user", "pat-secret"),
    /contents/i,
  );
  assert.throws(
    () => resolveFeedRequest("https://api.github.com/repos/a/b/issues", "pat-secret"),
    /contents/i,
  );
  assert.throws(
    () => resolveFeedRequest("https://api.github.com/repos/a/b/contents/", "pat-secret"),
    /contents/i,
  );
});

test("resolveFeedRequest rejects query strings or hashes on raw.githubusercontent.com", () => {
  assert.throws(
    () => resolveFeedRequest(`${RAW_FEED_URL}?token=abc`),
    /query|fragment/i,
  );
  assert.throws(
    () => resolveFeedRequest(`${RAW_FEED_URL}#section`),
    /query|fragment/i,
  );
});

test("resolveFeedRequest rejects path traversal segments including percent-encoded forms", () => {
  const badUrls = [
    "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/../secret.json",
    "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/./feed.json",
    "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/%2e%2e/secret.json",
    "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/%2e/feed.json",
    "https://raw.githubusercontent.com/fylexcon/longtail-agents/radar-feed/%2E%2E/secret.json",
    "https://api.github.com/repos/fylexcon/longtail-agents/contents/../../issues",
    "https://api.github.com/repos/fylexcon/longtail-agents/contents/%2e%2e/issues",
  ];

  for (const url of badUrls) {
    assert.throws(() => resolveFeedRequest(url, "pat-secret"), /traversal/i, `Expected rejection for ${url}`);
  }
});

test("storedFeed works with private token and without token while enforcing redirect: manual", async () => {
  const sampleFeed: Feed = {
    mode: "live",
    checkedAt: "2026-12-10T09:00:00.000Z",
    events: [],
  };

  await withFeedEnv(
    { RADAR_FEED_URL: RAW_FEED_URL, RADAR_FEED_AUTH_TOKEN: "test-pat" },
    async () => {
      const calls: { url: string; init?: RequestInit }[] = [];
      const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return Response.json(sampleFeed);
      }) as typeof fetch;

      const privateResult = await storedFeed(mockFetch);
      assert.equal(privateResult?.checkedAt, sampleFeed.checkedAt);
      assert.equal(calls[0]?.url, CONTENTS_API_URL);
      assert.equal(calls[0]?.init?.redirect, "manual");
      const firstHeaders = calls[0]?.init?.headers as Record<string, string> | undefined;
      assert.equal(firstHeaders?.Authorization, "Bearer test-pat");
      assert.equal(firstHeaders?.Accept, "application/vnd.github.raw+json");

      delete process.env.RADAR_FEED_AUTH_TOKEN;
      const publicResult = await storedFeed(mockFetch);
      assert.equal(publicResult?.checkedAt, sampleFeed.checkedAt);
      assert.equal(calls[1]?.url, RAW_FEED_URL);
      assert.equal(calls[1]?.init?.redirect, "manual");
      assert.equal(calls[1]?.init?.headers, undefined);
    },
  );
});

test("storedFeed rejects 302 redirect responses and sends redirect: manual", async () => {
  await withFeedEnv(
    { RADAR_FEED_URL: RAW_FEED_URL, RADAR_FEED_AUTH_TOKEN: "test-pat" },
    async () => {
      let seenInit: RequestInit | undefined;
      const mockFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
        seenInit = init;
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/leak" },
        });
      }) as typeof fetch;

      await assert.rejects(
        () => storedFeed(mockFetch),
        /Public feed rejected redirect \(HTTP 302\)\./,
      );
      assert.equal(seenInit?.redirect, "manual");
    },
  );
});
