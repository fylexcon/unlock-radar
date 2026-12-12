import type { Metadata } from "next";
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
  const live = feed.mode === "live";
  const sources: [string, string, SourceHealth | undefined][] = [
    ["Solana RPC (Helius)", "Schedules and transaction receipts", run?.solana],
    ["CoinGecko Pro on-chain API", "Price, DEX reserves and 24-hour volume", run?.coingecko],
  ];
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page wrap">
        <p className="eyebrow"><span className={"dot " + (live ? "dot-emerald" : "dot-amber")} /> Status</p>
        <h1>{live ? "Feed is current." : "Feed is showing a cached snapshot."}</h1>
        <p className="doc-lead">
          Last successful check: <strong><time dateTime={feed.checkedAt}>{formatUtcTimestamp(feed.checkedAt)}</time></strong> ({formatAge(feed.checkedAt, now)}).
          {live ? " The snapshot is less than three hours old." : " The snapshot is older than three hours, or the stored feed could not be read, so figures may be out of date."}
        </p>
        <div className="status-grid">
          {sources.map(([name, purpose, health]) => (
            <article key={name} className="status-card">
              <h2>{name}</h2>
              <p>{purpose}</p>
              <p className="status-line"><span className={"dot " + (health?.status === "ok" ? "dot-emerald" : health ? "dot-amber" : "")} />{health ? LABEL[health.status] : "No data in this snapshot"}</p>
              {health?.lastOkAt && <small>Last OK: {formatUtcTimestamp(health.lastOkAt)}</small>}
            </article>
          ))}
          <article className="status-card">
            <h2>Scheduled worker</h2>
            <p>Three scheduled checks target one refresh per hour. GitHub can delay or skip runs.</p>
            <a className="text-link" href="https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml">Check run history ↗</a>
            <p className="status-line">{run ? `Run #${run.runNumber} · ${run.newUpdates} new, ${run.suppressedDuplicates} duplicates suppressed` : "No run summary in this snapshot"}</p>
            {run && <small>{run.schedulesLoaded}/{run.watchlistTotal} schedules decoded · {run.upcomingPriced} upcoming priced</small>}
          </article>
        </div>
        <p><a className="button button-small" href="/app?mode=live">Open the live radar →</a></p>
      </main>
      <SiteFooter />
    </div>
  );
}
