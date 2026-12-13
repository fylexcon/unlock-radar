import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import type { Feed, RadarEvent } from "../lib/types";
import { assessMarket, DOGE, eventFromSchedule, NEET } from "../lib/watchlist";

// Crawls every internal link from the production build. Run `npm run build` first.
const root = path.resolve(__dirname, "..");
const built = existsSync(path.join(root, ".next", "BUILD_ID"));
const PORT = 3000 + Math.floor(Math.random() * 2000) + 1000;
const BASE = `http://127.0.0.1:${PORT}`;

const REDIRECTS: Record<string, string> = {
  "/?mode=live": "/app?mode=live",
  "/?mode=replay": "/app?mode=replay",
};
const SEEDS = ["/", "/app", "/app?mode=live", "/app?mode=replay", "/methodology", "/status", "/ledger", "/changelog",
  "/feed.xml", "/robots.txt", "/sitemap.xml", "/icon.svg", "/opengraph-image", "/brand/coingecko.svg"];

async function waitForServer(server: ChildProcess) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("next start exited early");
    try {
      const response = await fetch(BASE + "/robots.txt");
      if (response.ok) return;
    } catch { /* not ready */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("next start did not become ready");
}

function internalLinks(html: string): string[] {
  const links = new Set<string>();
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1].replace(/&amp;/g, "&");
    if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/_next/")) continue;
    links.add(href.split("#")[0] || "/");
  }
  return [...links];
}

function rankedFixture(): Feed {
  const checkedAt = new Date().toISOString();
  const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
  const verified = { scheduleSource: "solana_rpc", scheduleState: "verified", scheduleVerifiedAt: checkedAt } as const;
  const quote = { at: checkedAt, priceUsd: 1, reserveUsd: 1200, volumeUsd: 3400 };
  const events: RadarEvent[] = Array.from({ length: 15 }, (_, index) => ({
    ...eventFromSchedule({ escrow: "escrow-" + index, mint: "mint-a", symbol: "ALPHA", amount: "100", scheduledAt }),
    ...verified, rank: 1, marketState: "fresh", market: assessMarket("100", quote),
  }));
  events[0].omitted = { count: 5, estimatedUsd: 250, earliestAt: scheduledAt };
  events.push({
    ...eventFromSchedule({ ...DOGE, scheduledAt, amount: "1200" }), ...verified,
    rank: 2, marketState: "fresh", market: assessMarket("1200", { ...quote, reserveUsd: 10_000 }),
  }, { ...eventFromSchedule(NEET), ...verified });
  const source = { status: "ok", lastCheckedAt: checkedAt } as const;
  return {
    mode: "live", checkedAt, events,
    run: {
      runNumber: 1, checkedAt, newUpdates: 0, suppressedDuplicates: 0, watchlistTotal: 17, schedulesLoaded: 17,
      upcomingPriced: 16, solana: source, coingecko: source,
      ranking: { complete: true, candidates: 21, priced: 21, pricedTokens: 2, ranked: 2,
        rankedEscrows: 16, omittedEscrows: 5, marketCalls: 1 },
    },
  };
}

test("every internal link and route answers 200 or its intended redirect", { skip: built ? false : "run `npm run build` first" }, async (t) => {
  // Exercise the production storage reader without touching a developer's local feed.
  let fixture: Feed | undefined;
  const store = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(fixture ? [{ payload: fixture }] : []));
  });
  store.listen(0, "127.0.0.1");
  await once(store, "listening");
  t.after(() => { store.close(); });
  const address = store.address();
  assert.ok(address && typeof address === "object");
  const env = { ...process.env, PORT: String(PORT), RESEND_API_KEY: "", FEEDBACK_TO_EMAIL: "", RESEND_AUDIENCE_ID: "",
    SUPABASE_URL: `http://127.0.0.1:${address.port}`, SUPABASE_SERVICE_ROLE_KEY: "fixture" };
  const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT), "-H", "127.0.0.1"], { cwd: root, env, stdio: "ignore" });
  try {
    await waitForServer(server);
    const seen = new Set<string>();
    const queue = [...SEEDS, ...Object.keys(REDIRECTS)];
    const anchors = new Map<string, Set<string>>();
    while (queue.length) {
      const route = queue.shift()!;
      if (seen.has(route)) continue;
      seen.add(route);
      const response = await fetch(BASE + route, { redirect: "manual" });
      if (REDIRECTS[route]) {
        assert.ok([307, 308].includes(response.status), `${route} should redirect, got ${response.status}`);
        assert.equal(new URL(response.headers.get("location")!, BASE).pathname + new URL(response.headers.get("location")!, BASE).search, REDIRECTS[route]);
        continue;
      }
      assert.equal(response.status, 200, `${route} returned ${response.status}`);
      if (route === "/feed.xml") {
        assert.match(response.headers.get("content-type") ?? "", /^application\/rss\+xml/);
        const xml = await response.text();
        assert.match(xml, /^<\?xml.*\n<rss version="2.0"/);
        assert.ok(xml.includes("Powered by CoinGecko"));
        assert.ok(xml.trimEnd().endsWith("</rss>"));
        continue;
      }
      if (!(response.headers.get("content-type") ?? "").includes("text/html")) continue;
      const html = await response.text();
      if (route === "/app" || route.startsWith("/app?")) {
        const replay = route === "/app?mode=replay";
        const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
        assert.ok(!markup.includes("Loading the latest feed"));
        assert.ok(markup.includes("Watched Escrows") && markup.includes("Verified receipts"));
        assert.ok(markup.includes(`class="event-symbol">${replay ? "NEET" : "doge-head-coin"}`));
        const title = replay ? "NEET relock replay" : "Live Solana unlock monitor";
        assert.ok(markup.includes(`<title>${title}`));
        assert.ok(markup.includes(`property="og:title" content="${title}`));
        assert.match(markup, /property="og:image" content="[^"]*\/opengraph-image/);
        assert.match(markup, /name="twitter:image" content="[^"]*\/opengraph-image/);
        assert.ok(markup.includes(`/app?mode=${replay ? "replay" : "live"}"`));
        assert.ok(markup.includes(replay ? "78.05% of the claim" : "CoinGecko liquidity warnings"));
      }
      if (route === "/ledger") {
        assert.ok(html.includes("What happened after each warning"));
        assert.ok(html.includes("Powered by <strong>CoinGecko</strong>"));
        assert.ok(html.includes('href="/feed.xml"') && html.includes('href="/status"'));
        assert.ok(html.includes("Historical example"));
      }
      anchors.set(route, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
      for (const link of internalLinks(html)) if (!seen.has(link)) queue.push(link);
      // Hash links on the home page must point at real sections.
      for (const match of html.matchAll(/href="\/#([^"]+)"/g)) {
        const home = await (await fetch(BASE + "/")).text();
        assert.ok(home.includes(`id="${match[1]}"`), `missing #${match[1]} on /`);
      }
    }
    assert.ok(seen.size >= SEEDS.length, `crawled ${seen.size} routes`);

    const missing = await fetch(BASE + "/definitely-not-a-page");
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /off the radar/);

    const headers = { Origin: BASE, "Content-Type": "application/json" };
    const feedback = await fetch(BASE + "/api/feedback", { method: "POST", headers, body: JSON.stringify({ rating: 5, message: "hello" }) });
    assert.equal(feedback.status, 503);
    assert.equal((await fetch(BASE + "/api/feedback")).status, 200);
    const subscribe = await fetch(BASE + "/api/subscribe", { method: "POST", headers, body: JSON.stringify({ email: "a@b.co", consent: true }) });
    assert.equal(subscribe.status, 503);
    const app = await (await fetch(BASE + "/app?mode=live")).text();
    assert.match(app, /Feedback opens soon/);

    const home = await (await fetch(BASE + "/")).text();
    const watched = app.match(/Watched Escrows<\/span><span class="kpi-value mono">(\d+)</)?.[1];
    assert.ok(watched && home.includes(`Watched escrows</dt><dd>${watched}</dd>`));
    assert.match(home, /<link rel="alternate"[^>]*application\/rss\+xml/);
    assert.ok(home.includes('href="/feed.xml"') && app.includes('href="/feed.xml"'));
    assert.match(home, /Feedback opens soon/);
    assert.match(home, /Email alerts open soon/);
    assert.match(home, /property="og:image"/);
    assert.match(home, /Not financial advice/);

    await t.test("/app?mode=live server-renders grouped ranks, liquidity and thin pools", async () => {
      fixture = rankedFixture();
      const response = await fetch(BASE + "/app?mode=live");
      assert.equal(response.status, 200);
      const markup = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!-- -->/g, "");
      assert.ok(markup.includes('id="ranking-title"'));
      assert.ok(markup.includes("2 ranked tokens (16 escrows)"));
      const rows = markup.match(/<details class="ranked-cliff">[\s\S]*?<\/summary>/g) ?? [];
      assert.equal(rows.length, 2);
      assert.match(rows[0], /ALPHA/);
      assert.match(rows[0], /15 escrows shown · \+5 more escrows omitted/);
      assert.match(rows[0], /\$1,750/);
      assert.match(rows[0], /Reserves \$1,200 · 24h vol \$3,400/);
      assert.match(rows[0], /Thin pool/);
      assert.match(rows[0], /Warning/);
      assert.match(rows[1], /doge-head-coin/);
      assert.doesNotMatch(rows[1], /Thin pool/);
      // Expanded grouped cliff shows combined summary and individual releases.
      assert.match(markup, /15 releases at the same time · \$1,500 combined/);
      assert.match(markup, /Individual releases \(15\)/);
      assert.ok(markup.includes("escrow-0") && markup.includes("escrow-14"));
    });
  } finally {
    server.kill();
  }
});
