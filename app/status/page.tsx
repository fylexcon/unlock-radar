import type { Metadata } from "next";
import { healthySnapshot } from "../../lib/cadence";
import { getLive } from "../../lib/feed";
import { formatAge, formatUtcTimestamp } from "../format";
import { SiteFooter, SiteNav } from "../site";
import type { SourceHealth } from "../../lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Status | Unlock Radar",
  description: "Freshness of the Unlock Radar feed and health of its data sources.",
};

const LABEL: Record<SourceHealth["status"], string> = { ok: "Operational", partial: "Partial", error: "Error", skipped: "Not needed this run" };

export default async function StatusPage() {
  const feed = await getLive();
  const now = new Date().toISOString();
  const run = feed.run;
  const live = healthySnapshot(feed);
  const partial = feed.mode === "live" && !live;
  const sources: [string, string, SourceHealth | undefined][] = [
    ["Solana RPC (Helius)", "Schedules and transaction receipts", run?.solana],
    ["CoinGecko Pro on-chain API", "Price, DEX reserves and 24-hour volume", run?.coingecko],
  ];
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page wrap">
        <p className="eyebrow"><span className={"dot " + (live ? "dot-emerald" : "dot-amber")} /> Status</p>
        <h1>{live ? "Feed is current." : partial ? "Feed coverage is partial." : "Feed is showing a cached snapshot."}</h1>
        <p className="doc-lead">
          Snapshot time: <strong><time dateTime={feed.checkedAt}>{formatUtcTimestamp(feed.checkedAt)}</time></strong> ({formatAge(feed.checkedAt, now)}).
          {live ? " The snapshot is at most three hours old." : partial ? " Some checks are incomplete. See the source details below." : " The latest check failed, the snapshot expired or storage is unavailable. Figures may be out of date."}
        </p>
        <div className="status-grid">
          {sources.map(([name, purpose, health]) => (
            <article key={name} className="status-card">
              <h2>{name}</h2>
              <p>{purpose}</p>
              <p className="status-line"><span className={"dot " + (health?.status === "ok" ? "dot-emerald" : health ? "dot-amber" : "")} />{run?.runNumber === 0 ? "Recorded fallback" : health ? LABEL[health.status] : "No data in this snapshot"}</p>
              {health?.lastOkAt && <small>Last observation: {formatUtcTimestamp(health.lastOkAt)}</small>}
            </article>
          ))}
          <article className="status-card">
            <h2>Scheduled worker</h2>
            <p>Scheduled checks at :07, :27 and :47 UTC target one healthy refresh each hour. GitHub can delay or skip runs.</p>
            <a className="text-link" href="https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml">Check run history ↗</a>
            <p className="status-line">{run?.runNumber ? `Run #${run.runNumber} · ${run.newUpdates} new, ${run.suppressedDuplicates} duplicates suppressed` : "No run summary in this snapshot"}</p>
            {run && <small>{run.schedulesLoaded}/{run.watchlistTotal} schedules decoded · {run.upcomingPriced} upcoming priced</small>}
          </article>
        </div>
        <p><a className="button button-small" href="/app?mode=live">Open the live radar →</a></p>
      </main>
      <SiteFooter />
    </div>
  );
}
